// Conexión a la base propia de Restaurant Control (no es la de la tienda 3R ni la de la asistencia).
import { createHash } from 'node:crypto';
import { Pool, type PoolClient } from 'pg';

const SCHEMA = `
-- Un negocio (restaurante, bar…) con una o varias sedes. Todo lo demás cuelga de aquí.
CREATE TABLE IF NOT EXISTS businesses (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       VARCHAR(120) NOT NULL,
  -- Va en el enlace de ingreso del equipo: /n/{slug}.
  slug       VARCHAR(80) NOT NULL UNIQUE,
  timezone   VARCHAR(60) NOT NULL DEFAULT 'America/Bogota',
  is_active  BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS locations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name        VARCHAR(80) NOT NULL,
  address     VARCHAR(160),
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, name)
);

-- El equipo entra con su código y su PIN (scrypt con sal; nunca el PIN tal cual).
-- location_id vacío = trabaja en todas las sedes. No se borra nadie: se desactiva.
CREATE TABLE IF NOT EXISTS staff (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  location_id  UUID REFERENCES locations(id) ON DELETE SET NULL,
  code         VARCHAR(12) NOT NULL,
  name         VARCHAR(120) NOT NULL,
  role         VARCHAR(20) NOT NULL,
  pin_hash     VARCHAR(200) NOT NULL,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  failed_pins  INT NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  -- Sube al cambiar PIN, rol, sede o al desactivar: las sesiones abiertas con el número viejo dejan de valer.
  session_epoch INT NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, code)
);

-- Mesas del plano de cada sede. Posición y tamaño en unidades de un lienzo de 1000 × 640.
CREATE TABLE IF NOT EXISTS dining_tables (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  zone        VARCHAR(40) NOT NULL DEFAULT 'Salón',
  number      VARCHAR(12) NOT NULL,
  capacity    INT NOT NULL,
  shape       VARCHAR(10) NOT NULL DEFAULT 'square',
  x           INT NOT NULL DEFAULT 20,
  y           INT NOT NULL DEFAULT 20,
  w           INT NOT NULL DEFAULT 110,
  h           INT NOT NULL DEFAULT 110,
  -- Bloqueada: no se puede abrir (mesa dañada, evento privado…).
  is_blocked  BOOLEAN NOT NULL DEFAULT FALSE,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (location_id, number)
);

-- Cada vez que se ocupa una mesa. El cronómetro sale de opened_at. No se borran.
CREATE TABLE IF NOT EXISTS table_sessions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  table_id    UUID NOT NULL REFERENCES dining_tables(id) ON DELETE CASCADE,
  status      VARCHAR(10) NOT NULL DEFAULT 'open',
  guests      INT NOT NULL,
  notes       VARCHAR(300),
  opened_by   UUID NOT NULL REFERENCES staff(id),
  opened_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  bill_at     TIMESTAMPTZ,
  closed_by   UUID REFERENCES staff(id),
  closed_at   TIMESTAMPTZ
);
-- Una sola sesión abierta por mesa, aunque dos meseros toquen "Abrir" al mismo tiempo.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_open_session_per_table ON table_sessions (table_id) WHERE status <> 'closed';
CREATE INDEX IF NOT EXISTS idx_sessions_location_opened ON table_sessions (location_id, opened_at);

-- ───────── módulo 02: carta y pedidos ─────────

-- Carta del negocio (la misma en todas sus sedes). station: a qué pantalla va (kitchen = cocina, bar = barra).
CREATE TABLE IF NOT EXISTS menu_categories (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name        VARCHAR(60) NOT NULL,
  station     VARCHAR(10) NOT NULL DEFAULT 'kitchen',
  sort        INT NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, name)
);

-- Precio en pesos enteros. No se borran: se desactivan (los pedidos viejos los nombran).
CREATE TABLE IF NOT EXISTS menu_products (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  category_id  UUID NOT NULL REFERENCES menu_categories(id) ON DELETE CASCADE,
  name         VARCHAR(80) NOT NULL,
  description  VARCHAR(200),
  price        BIGINT NOT NULL CHECK (price >= 0),
  station      VARCHAR(10) NOT NULL DEFAULT 'kitchen',
  -- Agotado por hoy: sigue en la carta pero no se puede pedir.
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  sort         INT NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_products_business ON menu_products (business_id, category_id);

-- Cada "Enviar" del mesero: una ronda de la cuenta de una mesa. client_key evita que un doble toque
-- (o un reintento sin internet) mande el mismo pedido dos veces.
CREATE TABLE IF NOT EXISTS order_rounds (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  session_id  UUID NOT NULL REFERENCES table_sessions(id) ON DELETE CASCADE,
  number      INT NOT NULL,
  client_key  UUID NOT NULL,
  sent_by     UUID NOT NULL REFERENCES staff(id),
  sent_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (session_id, number),
  UNIQUE (business_id, client_key)
);

-- Comanda de una ronda para una estación (cocina o barra). La pantalla de cada estación la avanza:
-- sent (enviada) → preparing → ready → delivered.
CREATE TABLE IF NOT EXISTS station_tickets (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  location_id  UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  round_id     UUID NOT NULL REFERENCES order_rounds(id) ON DELETE CASCADE,
  station      VARCHAR(10) NOT NULL,
  status       VARCHAR(12) NOT NULL DEFAULT 'sent',
  started_at   TIMESTAMPTZ,
  ready_at     TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  UNIQUE (round_id, station)
);
CREATE INDEX IF NOT EXISTS idx_tickets_location_status ON station_tickets (location_id, station, status);

-- Lo pedido. Nombre y precio se copian del producto al pedir: si la carta cambia, la cuenta no.
-- Anular no borra: marca voided_at con quién y por qué.
CREATE TABLE IF NOT EXISTS order_items (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  session_id  UUID NOT NULL REFERENCES table_sessions(id) ON DELETE CASCADE,
  round_id    UUID NOT NULL REFERENCES order_rounds(id) ON DELETE CASCADE,
  ticket_id   UUID NOT NULL REFERENCES station_tickets(id) ON DELETE CASCADE,
  product_id  UUID NOT NULL REFERENCES menu_products(id),
  name        VARCHAR(80) NOT NULL,
  unit_price  BIGINT NOT NULL,
  quantity    INT NOT NULL CHECK (quantity > 0),
  notes       VARCHAR(140),
  voided_at   TIMESTAMPTZ,
  voided_by   UUID REFERENCES staff(id),
  void_reason VARCHAR(300)
);
CREATE INDEX IF NOT EXISTS idx_items_session ON order_items (session_id);

-- Barras del plano: solo se dibujan (no se abren como mesas). El dueño las pone donde están en el local,
-- con sus sillas altas del lado de los clientes (seat_side: bottom, top, left o right).
CREATE TABLE IF NOT EXISTS floor_fixtures (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  zone        VARCHAR(40) NOT NULL DEFAULT 'Salón',
  kind        VARCHAR(12) NOT NULL DEFAULT 'bar' CHECK (kind IN ('bar')),
  label       VARCHAR(30) NOT NULL DEFAULT 'Barra',
  seats       INT NOT NULL DEFAULT 6 CHECK (seats BETWEEN 0 AND 30),
  seat_side   VARCHAR(6) NOT NULL DEFAULT 'bottom' CHECK (seat_side IN ('bottom', 'top', 'left', 'right')),
  x           INT NOT NULL DEFAULT 20,
  y           INT NOT NULL DEFAULT 20,
  w           INT NOT NULL DEFAULT 420,
  h           INT NOT NULL DEFAULT 80,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_floor_fixtures_location ON floor_fixtures (location_id);

-- ───────── módulo 04: caja y pagos ─────────

-- Descuento máximo (en %) que un cajero puede dar sin el administrador.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS cashier_discount_limit INT NOT NULL DEFAULT 10;
-- Propina sugerida (en %). En Colombia es voluntaria: el cliente decide.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS suggested_tip INT NOT NULL DEFAULT 10;
-- Forma de trabajo: «cada mesero cobra sus mesas» (sin cajero) y «solo bar» (sin cocina). Las prende el dueño en Sedes.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS waiters_collect BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS bar_only BOOLEAN NOT NULL DEFAULT FALSE;
-- Cocina y barra marcan sus comandas en pantalla (Preparando / Listo). En Azul Caribe no (31 oct 2026): las comandas le
-- llegan a la cajera y ella avisa; sin marcar, el radar las veía como demoradas. Apagado, no se mide su tiempo.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS track_prep BOOLEAN NOT NULL DEFAULT TRUE;
-- Direcciones del wifi del local (6 nov 2026): si hay alguna, el equipo (menos dueño y administrador) solo entra desde ellas.
ALTER TABLE locations ADD COLUMN IF NOT EXISTS allowed_ips TEXT[] NOT NULL DEFAULT '{}';
-- Solo efectivo (6 nov 2026, Azul Caribe): al cobrar no se ofrece datáfono ni transferencia.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS cash_only BOOLEAN NOT NULL DEFAULT FALSE;
-- Caja sin base (8 nov 2026, Rigoberto para Azul Caribe: «elimíname la base»): la caja abre en $0 y la base no se muestra.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS no_base BOOLEAN NOT NULL DEFAULT FALSE;
-- La propina va incluida en lo que paga el cliente (9 nov 2026, Azul Caribe: «en 370.400 ya están las propinas, no lo sumes»):
-- el cobro no suma la propina; la venta es lo cobrado menos la propina. Cada pago guarda cómo se cobró.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS tips_included BOOLEAN NOT NULL DEFAULT FALSE;
-- Cobro en dólares (8 nov 2026, pedido de Rigoberto: «agrega la opción de montar dólares, al cambio a 3000»).
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS usd_rate INT NOT NULL DEFAULT 3000;

-- Turno de caja de una sede: se abre con una base en efectivo y se cierra contando la plata.
CREATE TABLE IF NOT EXISTS cash_shifts (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id    UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  location_id    UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  opened_by      UUID NOT NULL REFERENCES staff(id),
  opened_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  opening_amount BIGINT NOT NULL CHECK (opening_amount >= 0),
  closed_by      UUID REFERENCES staff(id),
  closed_at      TIMESTAMPTZ,
  expected_cash  BIGINT,
  counted_cash   BIGINT,
  notes          VARCHAR(300)
);
-- Cuenta propia de cada mesero (bares sin cajero: cada mesero cobra sus mesas y al final entrega su cierre).
-- staff_id NULL = la caja de la sede; con staff_id = la cuenta de ese mesero. El administrador verifica cada cierre.
ALTER TABLE cash_shifts ADD COLUMN IF NOT EXISTS staff_id UUID REFERENCES staff(id);
ALTER TABLE cash_shifts ADD COLUMN IF NOT EXISTS verified_by UUID REFERENCES staff(id);
ALTER TABLE cash_shifts ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE cash_shifts ADD COLUMN IF NOT EXISTS verify_note VARCHAR(300);
-- Una sola caja abierta por sede, y una sola cuenta abierta por mesero en cada sede.
DROP INDEX IF EXISTS uniq_open_shift_per_location;
CREATE UNIQUE INDEX IF NOT EXISTS uniq_open_location_shift ON cash_shifts (location_id) WHERE closed_at IS NULL AND staff_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uniq_open_waiter_shift ON cash_shifts (location_id, staff_id) WHERE closed_at IS NULL AND staff_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_shifts_staff ON cash_shifts (business_id, staff_id, opened_at);

-- Entradas y salidas de efectivo que no son ventas (cambio que trae el dueño, pago a un proveedor…). No se borran.
CREATE TABLE IF NOT EXISTS cash_movements (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  shift_id    UUID NOT NULL REFERENCES cash_shifts(id) ON DELETE CASCADE,
  kind        VARCHAR(4) NOT NULL,
  amount      BIGINT NOT NULL CHECK (amount > 0),
  reason      VARCHAR(200) NOT NULL,
  created_by  UUID NOT NULL REFERENCES staff(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Descuentos de una cuenta. Se anulan, no se borran.
CREATE TABLE IF NOT EXISTS session_discounts (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  session_id  UUID NOT NULL REFERENCES table_sessions(id) ON DELETE CASCADE,
  amount      BIGINT NOT NULL CHECK (amount > 0),
  percent     INT,
  reason      VARCHAR(200) NOT NULL,
  applied_by  UUID NOT NULL REFERENCES staff(id),
  applied_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  voided_at   TIMESTAMPTZ,
  voided_by   UUID REFERENCES staff(id)
);

-- Pagos (una cuenta se puede pagar en varias partes y con varios medios). amount es lo que abona a la cuenta;
-- tip la propina; received y change solo en efectivo. Reversar no borra: marca reversed_at con motivo.
CREATE TABLE IF NOT EXISTS payments (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id   UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  location_id   UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  session_id    UUID NOT NULL REFERENCES table_sessions(id) ON DELETE CASCADE,
  shift_id      UUID NOT NULL REFERENCES cash_shifts(id) ON DELETE CASCADE,
  method        VARCHAR(10) NOT NULL,
  amount        BIGINT NOT NULL CHECK (amount > 0),
  tip           BIGINT NOT NULL DEFAULT 0 CHECK (tip >= 0),
  received      BIGINT,
  change_given  BIGINT,
  reference     VARCHAR(60),
  client_key    UUID NOT NULL,
  created_by    UUID NOT NULL REFERENCES staff(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  reversed_at   TIMESTAMPTZ,
  reversed_by   UUID REFERENCES staff(id),
  reverse_reason VARCHAR(300),
  UNIQUE (business_id, client_key)
);
CREATE INDEX IF NOT EXISTS idx_payments_session ON payments (session_id);
CREATE INDEX IF NOT EXISTS idx_payments_shift ON payments (shift_id);
-- (Movido aquí el 2 dic 2026: en una base nueva estas tablas todavía no existían más arriba.)
ALTER TABLE payments ADD COLUMN IF NOT EXISTS tip_included BOOLEAN NOT NULL DEFAULT FALSE;
-- Un pago en efectivo que el cliente hizo con dólares: cuántos dólares entregó y a qué cambio. Las vueltas salen en pesos.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS usd_received INT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS usd_rate INT;
-- Dólares al cerrar la caja (8 nov 2026): los que debían estar (los recibidos en el turno) y los que se contaron.
ALTER TABLE cash_shifts ADD COLUMN IF NOT EXISTS expected_usd INT;
ALTER TABLE cash_shifts ADD COLUMN IF NOT EXISTS counted_usd INT;
-- Contar la caja con la propina adentro (9 nov 2026, pedido de Azul Caribe por Rigoberto: «la propina debe descontarse del
-- total de la venta para que al momento del arqueo todo cuadre»). Las cajas viejas quedan con la cuenta de antes (propina ya
-- entregada); la caja abierta y las nuevas cuentan todo junto y después se descuenta la propina.
ALTER TABLE cash_shifts ADD COLUMN IF NOT EXISTS tips_in_drawer BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE cash_shifts SET tips_in_drawer = TRUE WHERE closed_at IS NULL AND staff_id IS NULL AND NOT tips_in_drawer;
-- Corrección de un cierre ya hecho (4 nov 2026): quién, cuándo y por qué. Lo que decía antes queda en la auditoría.
ALTER TABLE cash_shifts ADD COLUMN IF NOT EXISTS corrected_by UUID REFERENCES staff(id);
-- Una entrada o salida de efectivo eliminada al corregir un cierre (6 nov 2026): no cuenta, pero no se borra.
ALTER TABLE cash_movements ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ;
ALTER TABLE cash_shifts ADD COLUMN IF NOT EXISTS corrected_at TIMESTAMPTZ;
ALTER TABLE cash_shifts ADD COLUMN IF NOT EXISTS correction_reason VARCHAR(300);

-- ───────── módulos 05 y 06: inventario, recetas y botellas ─────────

-- Insumos del negocio. unit: g, ml o und. unit_cost: pesos por unidad (promedio ponderado de las compras).
-- bottle_size: si es una botella (licor), cuántos ml trae; el conteo se hace en botellas.
CREATE TABLE IF NOT EXISTS inventory_items (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name        VARCHAR(80) NOT NULL,
  unit        VARCHAR(4) NOT NULL,
  unit_cost   NUMERIC(14, 4) NOT NULL DEFAULT 0,
  min_stock   NUMERIC(14, 3) NOT NULL DEFAULT 0,
  bottle_size NUMERIC(10, 2),
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, name)
);

-- Receta de un producto de la carta: cuánto de cada insumo gasta una unidad vendida.
CREATE TABLE IF NOT EXISTS recipe_lines (
  product_id UUID NOT NULL REFERENCES menu_products(id) ON DELETE CASCADE,
  item_id    UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  quantity   NUMERIC(14, 3) NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (product_id, item_id)
);

-- Área del insumo: barra o cocina (pedido de Rigoberto, 23 oct 2026), para que cada una cuente lo suyo. Al crear la
-- columna, lo que solo usan productos de barra queda en barra y lo demás en cocina.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'inventory_items' AND column_name = 'area') THEN
    ALTER TABLE inventory_items ADD COLUMN area VARCHAR(10) NOT NULL DEFAULT 'kitchen' CHECK (area IN ('kitchen', 'bar'));
    UPDATE inventory_items i SET area = 'bar'
     WHERE EXISTS (SELECT 1 FROM recipe_lines r JOIN menu_products p ON p.id = r.product_id WHERE r.item_id = i.id AND p.station = 'bar')
       AND NOT EXISTS (SELECT 1 FROM recipe_lines r JOIN menu_products p ON p.id = r.product_id WHERE r.item_id = i.id AND p.station = 'kitchen');
  END IF;
END $$;

-- Libro de movimientos por sede (la existencia es la suma). kind: purchase, sale, void (devuelto por anulación),
-- waste (merma), count (ajuste por conteo físico), adjust. quantity con signo. No se cambia ni se borra.
CREATE TABLE IF NOT EXISTS inventory_movements (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  item_id     UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  kind        VARCHAR(10) NOT NULL,
  quantity    NUMERIC(14, 3) NOT NULL,
  unit_cost   NUMERIC(14, 4) NOT NULL DEFAULT 0,
  reason      VARCHAR(200),
  order_item_id UUID,
  -- En un conteo: lo que debía haber y lo que se contó.
  expected    NUMERIC(14, 3),
  counted     NUMERIC(14, 3),
  created_by  UUID REFERENCES staff(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_inv_moves_stock ON inventory_movements (location_id, item_id);
CREATE INDEX IF NOT EXISTS idx_inv_moves_created ON inventory_movements (location_id, created_at DESC);

CREATE OR REPLACE FUNCTION inventory_movements_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'inventory_movements no se puede cambiar ni borrar';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS inventory_movements_no_change ON inventory_movements;
CREATE TRIGGER inventory_movements_no_change BEFORE UPDATE OR DELETE ON inventory_movements
  FOR EACH ROW EXECUTE FUNCTION inventory_movements_append_only();

-- ───────── módulo 07: gastos y finanzas ─────────

-- Gastos del negocio por sede (arriendo, nómina, servicios, proveedores…). Si se pagó con la plata de la caja,
-- cash_movement_id apunta a la salida de caja que se creó junto. Se anulan con motivo, no se borran.
CREATE TABLE IF NOT EXISTS expenses (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id      UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  location_id      UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  category         VARCHAR(20) NOT NULL,
  description      VARCHAR(200) NOT NULL,
  supplier         VARCHAR(120),
  amount           BIGINT NOT NULL CHECK (amount > 0),
  spent_on         DATE NOT NULL,
  paid_from_cash   BOOLEAN NOT NULL DEFAULT FALSE,
  cash_movement_id UUID REFERENCES cash_movements(id),
  created_by       UUID NOT NULL REFERENCES staff(id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  voided_at        TIMESTAMPTZ,
  voided_by        UUID REFERENCES staff(id),
  void_reason      VARCHAR(200)
);
CREATE INDEX IF NOT EXISTS idx_expenses_location_date ON expenses (location_id, spent_on);
-- Cada factura de compra es de insumos (lo que entra a la bodega: comida, bebida, licor, desechables) o un gasto
-- (arriendo, servicios, mantenimiento…), pedido de Rigoberto 23 oct 2026. Al crear la columna, lo que ya estaba como
-- «Proveedores» queda como insumos.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'expenses' AND column_name = 'kind') THEN
    ALTER TABLE expenses ADD COLUMN kind VARCHAR(10) NOT NULL DEFAULT 'expense' CHECK (kind IN ('expense', 'supplies'));
    UPDATE expenses SET kind = 'supplies' WHERE category = 'suppliers';
  END IF;
END $$;

-- Formulario diario de Rigoberto (28 oct 2026): cada factura lleva su número, de dónde salió la plata (caja, caja
-- fuerte, sobre de la cocina, sobre del bar u otro) y si todavía no se paga, su fecha de vencimiento (paid_from vacío =
-- por pagar). Al crear la columna, lo que ya estaba queda pagado: de la caja si salió de ella, si no «otro».
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS invoice_number VARCHAR(40);
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS due_on DATE;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'expenses' AND column_name = 'paid_from') THEN
    ALTER TABLE expenses ADD COLUMN paid_from VARCHAR(10) CHECK (paid_from IN ('cash', 'safe', 'kitchen', 'bar', 'other'));
    UPDATE expenses SET paid_from = CASE WHEN paid_from_cash THEN 'cash' ELSE 'other' END, paid_at = created_at;
  END IF;
END $$;

-- Pérdidas del día que no son del inventario (se rompió un vaso, se dañó un plato): descripción y valor estimado.
-- Nada se borra: se anulan.
CREATE TABLE IF NOT EXISTS losses (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  description VARCHAR(200) NOT NULL,
  amount      BIGINT NOT NULL CHECK (amount >= 0),
  created_by  UUID NOT NULL REFERENCES staff(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  voided_at   TIMESTAMPTZ,
  voided_by   UUID REFERENCES staff(id)
);
CREATE INDEX IF NOT EXISTS idx_losses_location ON losses (location_id, created_at);

-- ───────── módulo 11: clientes, reservas y menú QR ─────────

-- Datos públicos del negocio para su carta y sus reservas en línea.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS public_phone VARCHAR(30);
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS reservations_enabled BOOLEAN NOT NULL DEFAULT TRUE;

-- Clientes del negocio (se reconocen por teléfono). Los usan las reservas y, más adelante, las facturas.
CREATE TABLE IF NOT EXISTS customers (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name        VARCHAR(120) NOT NULL,
  phone       VARCHAR(20) NOT NULL,
  email       VARCHAR(160),
  document    VARCHAR(20),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, phone)
);

-- Reservas. status: requested (pedida por el cliente en línea, falta confirmar), confirmed, arrived, no_show, cancelled.
CREATE TABLE IF NOT EXISTS reservations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  table_id    UUID REFERENCES dining_tables(id) ON DELETE SET NULL,
  starts_at   TIMESTAMPTZ NOT NULL,
  guests      INT NOT NULL CHECK (guests > 0),
  notes       VARCHAR(300),
  deposit     BIGINT NOT NULL DEFAULT 0,
  status      VARCHAR(10) NOT NULL DEFAULT 'confirmed',
  source      VARCHAR(10) NOT NULL DEFAULT 'staff',
  session_id  UUID REFERENCES table_sessions(id) ON DELETE SET NULL,
  created_by  UUID REFERENCES staff(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_reservations_location_start ON reservations (location_id, starts_at);

-- ───────── módulo 12: resumen diario con IA ─────────

-- Un resumen por negocio, alcance (sede o todas) y día. Se guarda para no pedirlo a la IA cada vez que se abre.
CREATE TABLE IF NOT EXISTS daily_briefs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  scope       VARCHAR(40) NOT NULL,
  day         DATE NOT NULL,
  text        TEXT NOT NULL,
  source      VARCHAR(40) NOT NULL,
  created_by  UUID REFERENCES staff(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, scope, day)
);
-- Un resumen por idioma (es / en): quien ve el sistema en inglés lo recibe escrito en inglés.
ALTER TABLE daily_briefs ADD COLUMN IF NOT EXISTS lang VARCHAR(2) NOT NULL DEFAULT 'es';
ALTER TABLE daily_briefs DROP CONSTRAINT IF EXISTS daily_briefs_business_id_scope_day_key;
CREATE UNIQUE INDEX IF NOT EXISTS daily_briefs_one_per_lang ON daily_briefs (business_id, scope, day, lang);

-- ───────── módulo 13: servicios y citas (barberías, peluquerías, spas) ─────────

-- Servicios con precio, duración y comisión del profesional (en %).
CREATE TABLE IF NOT EXISTS services (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name        VARCHAR(80) NOT NULL,
  price       BIGINT NOT NULL CHECK (price >= 0),
  duration    INT NOT NULL CHECK (duration BETWEEN 5 AND 600),
  commission  INT NOT NULL DEFAULT 0 CHECK (commission BETWEEN 0 AND 100),
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, name)
);

-- Citas. Precio y comisión se copian del servicio al agendar. status: scheduled, done, paid, no_show, cancelled.
CREATE TABLE IF NOT EXISTS appointments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  service_id  UUID NOT NULL REFERENCES services(id),
  staff_id    UUID NOT NULL REFERENCES staff(id),
  starts_at   TIMESTAMPTZ NOT NULL,
  ends_at     TIMESTAMPTZ NOT NULL,
  price       BIGINT NOT NULL,
  commission  INT NOT NULL,
  status      VARCHAR(10) NOT NULL DEFAULT 'scheduled',
  notes       VARCHAR(300),
  created_by  UUID REFERENCES staff(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_appointments_staff_start ON appointments (staff_id, starts_at);
CREATE INDEX IF NOT EXISTS idx_appointments_location_start ON appointments (location_id, starts_at);

-- Un pago es de una cuenta de mesa o de una cita (no de las dos).
ALTER TABLE payments ALTER COLUMN session_id DROP NOT NULL;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS appointment_id UUID REFERENCES appointments(id) ON DELETE CASCADE;
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_one_target;
ALTER TABLE payments ADD CONSTRAINT payments_one_target CHECK ((session_id IS NULL) <> (appointment_id IS NULL));

-- ───────── módulo 10: factura electrónica (lista para conectar un proveedor) ─────────

-- Datos fiscales del negocio. tax_kind: inc (impuesto al consumo 8 %, restaurantes y bares), iva (19 %) o none.
-- Los precios de la carta incluyen el impuesto.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS legal_name VARCHAR(160);
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS tax_id VARCHAR(20);
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS tax_kind VARCHAR(4) NOT NULL DEFAULT 'inc';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS invoice_resolution VARCHAR(200);
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS invoice_provider VARCHAR(20) NOT NULL DEFAULT 'none';

-- Una factura por venta cobrada (cuenta de mesa o cita). Mientras no haya proveedor conectado queda "pendiente" y se
-- exporta para el contador. Los valores no se cambian después de creada; los datos del cliente sí, mientras esté pendiente.
CREATE TABLE IF NOT EXISTS invoices (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id    UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  location_id    UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  sequence       INT NOT NULL,
  session_id     UUID REFERENCES table_sessions(id) ON DELETE CASCADE,
  appointment_id UUID REFERENCES appointments(id) ON DELETE CASCADE,
  doc_type       VARCHAR(10) NOT NULL DEFAULT 'CC',
  doc_number     VARCHAR(20) NOT NULL DEFAULT '222222222222',
  customer_name  VARCHAR(160) NOT NULL DEFAULT 'Consumidor final',
  customer_email VARCHAR(160),
  total          BIGINT NOT NULL,
  tax_kind       VARCHAR(4) NOT NULL,
  tax_rate       INT NOT NULL,
  base           BIGINT NOT NULL,
  tax            BIGINT NOT NULL,
  tip            BIGINT NOT NULL DEFAULT 0,
  status         VARCHAR(10) NOT NULL DEFAULT 'pending',
  provider       VARCHAR(20),
  number         VARCHAR(40),
  cufe           VARCHAR(120),
  error          VARCHAR(300),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at        TIMESTAMPTZ,
  UNIQUE (business_id, sequence),
  CHECK ((session_id IS NULL) <> (appointment_id IS NULL))
);
-- Una factura vigente por venta (las anuladas por un reverso quedan de rastro).
CREATE UNIQUE INDEX IF NOT EXISTS uniq_invoice_session ON invoices (session_id) WHERE session_id IS NOT NULL AND status <> 'void';
CREATE UNIQUE INDEX IF NOT EXISTS uniq_invoice_appointment ON invoices (appointment_id) WHERE appointment_id IS NOT NULL AND status <> 'void';

-- Rastro de todo lo importante: quién hizo qué, cuándo y por qué.
CREATE TABLE IF NOT EXISTS audit_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  location_id UUID,
  actor_id    UUID,
  actor_name  VARCHAR(120),
  action      VARCHAR(40) NOT NULL,
  entity      VARCHAR(40) NOT NULL,
  entity_id   UUID,
  summary     VARCHAR(300) NOT NULL,
  reason      VARCHAR(300),
  data        JSONB,
  ip          VARCHAR(64),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_business_created ON audit_events (business_id, created_at DESC);

-- La auditoría no se cambia ni se borra desde la app. Solo se permite al borrar un negocio entero
-- (pruebas o baja definitiva), que activa app.purge dentro de su propia transacción.
CREATE OR REPLACE FUNCTION audit_events_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_events no se puede cambiar ni borrar';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS audit_events_no_change ON audit_events;
CREATE TRIGGER audit_events_no_change BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION audit_events_append_only();

-- Fondo propio de cada restaurante: foto que sube el dueño; se ve en el ingreso y detrás de la app.
CREATE TABLE IF NOT EXISTS business_backgrounds (
  business_id UUID PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  mime VARCHAR(20) NOT NULL,
  image BYTEA NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- La misma foto va también de piso en el plano de mesas (Mesas y Plano); el dueño puede volver al piso de madera de 3R.
ALTER TABLE business_backgrounds ADD COLUMN IF NOT EXISTS on_floor BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE business_backgrounds ALTER COLUMN on_floor SET DEFAULT TRUE;

-- Carta en inglés (opcional): si el restaurante escribe el nombre en inglés, la carta QR y quien use el sistema en
-- inglés lo ven así. Las comandas impresas siguen con el nombre en español.
ALTER TABLE menu_categories ADD COLUMN IF NOT EXISTS name_en VARCHAR(60);
ALTER TABLE menu_products ADD COLUMN IF NOT EXISTS name_en VARCHAR(80);
ALTER TABLE menu_products ADD COLUMN IF NOT EXISTS description_en VARCHAR(200);
-- Opciones para armar un plato (PROMO ALMUERZO, 23 oct 2026): [{name, choose, options[]}]. Lo escogido viaja en la nota
-- de la línea del pedido, que por eso ahora es más larga.
ALTER TABLE menu_products ADD COLUMN IF NOT EXISTS option_groups JSONB;
ALTER TABLE order_items ALTER COLUMN notes TYPE VARCHAR(300);
-- Observaciones del día al cerrar la caja (se cayó un vaso, se devolvió un plato…): más espacio (28 oct 2026).
ALTER TABLE cash_shifts ALTER COLUMN notes TYPE VARCHAR(1500);
-- Al cerrar, el efectivo se reparte: sobre para la cocina, sobre para el bar y caja fuerte; lo demás queda en la caja.
ALTER TABLE cash_shifts ADD COLUMN IF NOT EXISTS envelope_kitchen BIGINT NOT NULL DEFAULT 0;
ALTER TABLE cash_shifts ADD COLUMN IF NOT EXISTS envelope_bar BIGINT NOT NULL DEFAULT 0;
ALTER TABLE cash_shifts ADD COLUMN IF NOT EXISTS safe_amount BIGINT NOT NULL DEFAULT 0;
-- Arqueo al cerrar: cuántos billetes y monedas de cada uno (llaves «b50000», «c500»…); el contado es su suma.
ALTER TABLE cash_shifts ADD COLUMN IF NOT EXISTS cash_count JSONB;

-- Foto de cada producto de la carta (la sube quien edita la carta); se ve en la carta QR y al tomar pedidos.
CREATE TABLE IF NOT EXISTS product_photos (
  product_id  UUID PRIMARY KEY REFERENCES menu_products(id) ON DELETE CASCADE,
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  mime        VARCHAR(20) NOT NULL,
  image       BYTEA NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Foto de la factura de compra de un gasto (la toma la cajera en Facturas; la IA llena el gasto con lo que lee).
CREATE TABLE IF NOT EXISTS expense_photos (
  expense_id  UUID PRIMARY KEY REFERENCES expenses(id) ON DELETE CASCADE,
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  mime        VARCHAR(20) NOT NULL,
  image       BYTEA NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Impresión de comandas: impresoras térmicas de red de cada sede y lo que se les manda. Un programa de 3R en un
-- computador del local pide los trabajos con el código de la sede y los manda a cada impresora (puerto 9100).
CREATE TABLE IF NOT EXISTS printers (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id    UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  location_id    UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  name           VARCHAR(60) NOT NULL,
  host           VARCHAR(100) NOT NULL,
  port           INT NOT NULL DEFAULT 9100 CHECK (port BETWEEN 1 AND 65535),
  width          INT NOT NULL DEFAULT 48 CHECK (width IN (32, 42, 48)),
  prints_kitchen BOOLEAN NOT NULL DEFAULT FALSE,
  prints_bar     BOOLEAN NOT NULL DEFAULT FALSE,
  prints_cashier BOOLEAN NOT NULL DEFAULT FALSE,
  copies         INT NOT NULL DEFAULT 1 CHECK (copies BETWEEN 1 AND 3),
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS printers_location ON printers (location_id);
-- Copia de cada pedido (pedido de Rigoberto, 22 oct 2026): la impresora recibe en un solo papel todo lo que manda cada
-- mesero, y las anulaciones. Al crear la columna, las impresoras de caja que ya existían quedan con la copia prendida.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'printers' AND column_name = 'prints_orders') THEN
    ALTER TABLE printers ADD COLUMN prints_orders BOOLEAN NOT NULL DEFAULT FALSE;
    UPDATE printers SET prints_orders = prints_cashier;
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS print_jobs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  printer_id  UUID NOT NULL REFERENCES printers(id) ON DELETE CASCADE,
  kind        VARCHAR(12) NOT NULL CHECK (kind IN ('comanda', 'anulacion', 'precuenta', 'cierre', 'ventas', 'dia', 'prueba')),
  title       VARCHAR(160) NOT NULL,
  data        BYTEA NOT NULL,
  preview     TEXT NOT NULL,
  status      VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'printing', 'done', 'failed')),
  attempts    INT NOT NULL DEFAULT 0,
  error       VARCHAR(300),
  created_by  UUID REFERENCES staff(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  claimed_at  TIMESTAMPTZ,
  printed_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS print_jobs_queue ON print_jobs (location_id, status, created_at);
-- «Ventas por categoría» sale con el cierre de caja (28 oct 2026).
ALTER TABLE print_jobs DROP CONSTRAINT IF EXISTS print_jobs_kind_check;
ALTER TABLE print_jobs ADD CONSTRAINT print_jobs_kind_check CHECK (kind IN ('comanda', 'anulacion', 'precuenta', 'cierre', 'ventas', 'dia', 'prueba'));
ALTER TABLE locations ADD COLUMN IF NOT EXISTS print_token_hash VARCHAR(64);
ALTER TABLE locations ADD COLUMN IF NOT EXISTS print_agent_seen_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS uniq_print_token ON locations (print_token_hash) WHERE print_token_hash IS NOT NULL;

-- ───────── crédito a clientes («fiado», 2 dic 2026, pedido de Rigoberto) ─────────

-- Cupo de crédito de cada cliente (0 = no tiene crédito). Lo pone el dueño o el administrador.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS credit_limit BIGINT NOT NULL DEFAULT 0 CHECK (credit_limit >= 0);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS notes VARCHAR(200);
-- Un cobro «a crédito» (method = 'credit') queda a nombre del cliente que se lleva la deuda.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES customers(id);
-- Libro de la cuenta de cada cliente: charge = lo que quedó debiendo (una cuenta cobrada a crédito), payment = un abono.
-- El saldo es la suma. Nada se borra: un abono equivocado o un cobro reversado se anula con motivo.
CREATE TABLE IF NOT EXISTS credit_entries (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id      UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  location_id      UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  customer_id      UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  kind             VARCHAR(8) NOT NULL CHECK (kind IN ('charge', 'payment')),
  amount           BIGINT NOT NULL CHECK (amount > 0),
  method           VARCHAR(10),
  reference        VARCHAR(60),
  payment_id       UUID REFERENCES payments(id) ON DELETE CASCADE,
  cash_movement_id UUID REFERENCES cash_movements(id) ON DELETE SET NULL,
  note             VARCHAR(200),
  created_by       UUID NOT NULL REFERENCES staff(id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  voided_at        TIMESTAMPTZ,
  voided_by        UUID REFERENCES staff(id),
  void_reason      VARCHAR(300)
);
CREATE INDEX IF NOT EXISTS idx_credit_entries_customer ON credit_entries (customer_id, created_at);
CREATE INDEX IF NOT EXISTS idx_credit_entries_business ON credit_entries (business_id, created_at);

-- ───────── combos (2 dic 2026, pedido de Rigoberto) ─────────

-- Un combo es un producto de la carta que agrupa otros (hamburguesa + papas + gaseosa). Al pedirlo, se parte en sus
-- productos: cada uno va a su estación y descuenta su receta, con el precio del combo repartido entre ellos.
CREATE TABLE IF NOT EXISTS combo_items (
  combo_id   UUID NOT NULL REFERENCES menu_products(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES menu_products(id) ON DELETE CASCADE,
  quantity   INT NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  position   INT NOT NULL DEFAULT 0,
  PRIMARY KEY (combo_id, product_id),
  CHECK (combo_id <> product_id)
);
CREATE INDEX IF NOT EXISTS idx_combo_items_product ON combo_items (product_id);
-- Una línea que salió de un combo: de qué combo y cuántas unidades del producto lleva cada combo (2 papas por combo).
-- La receta se descuenta por quantity × units_per.
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS combo_id UUID REFERENCES menu_products(id);
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS units_per INT NOT NULL DEFAULT 1 CHECK (units_per >= 1);

-- ───────── lotes y vencimiento (2 dic 2026, pedido de Rigoberto) ─────────

-- Una compra puede traer su lote y su fecha de vencimiento. Lo que queda de cada lote se calcula con la existencia:
-- se gasta primero lo que entró primero, así ventas, mermas y conteos lo ajustan sin tocar el lote.
ALTER TABLE inventory_movements ADD COLUMN IF NOT EXISTS lot_code VARCHAR(40);
ALTER TABLE inventory_movements ADD COLUMN IF NOT EXISTS expires_on DATE;
CREATE INDEX IF NOT EXISTS idx_inv_moves_expiry ON inventory_movements (location_id, expires_on) WHERE expires_on IS NOT NULL;
-- Una merma «Vencido» que dio de baja un lote: cuál (la compra). Lo dado de baja ya no cuenta como parte de ese lote.
ALTER TABLE inventory_movements ADD COLUMN IF NOT EXISTS lot_of UUID;

-- ───────── puntos de fidelidad (2 dic 2026, pedido de Rigoberto) ─────────

-- Aparte de la tarjeta de sellos (que vive en otro sistema). points_every: cada cuántos pesos de compra se gana 1 punto
-- (0 = apagado); point_value: cuántos pesos vale un punto al canjearlo (0 = no se canjean).
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS points_every INT NOT NULL DEFAULT 0 CHECK (points_every >= 0);
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS point_value INT NOT NULL DEFAULT 0 CHECK (point_value >= 0);
-- El cliente de una cuenta (para sus puntos): lo anota la caja al cobrar.
ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES customers(id) ON DELETE SET NULL;
-- Libro de puntos: earn (ganó al pagar una cuenta), redeem (canjeó: es un descuento de la cuenta). Se anulan, no se borran.
CREATE TABLE IF NOT EXISTS loyalty_entries (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  location_id UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  kind        VARCHAR(8) NOT NULL CHECK (kind IN ('earn', 'redeem')),
  points      INT NOT NULL CHECK (points <> 0),
  session_id  UUID REFERENCES table_sessions(id) ON DELETE CASCADE,
  discount_id UUID REFERENCES session_discounts(id) ON DELETE CASCADE,
  note        VARCHAR(200),
  created_by  UUID NOT NULL REFERENCES staff(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  voided_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_loyalty_customer ON loyalty_entries (customer_id, created_at);
CREATE INDEX IF NOT EXISTS idx_loyalty_session ON loyalty_entries (session_id);
`;

// En desarrollo, Next recarga los módulos: el pool se guarda en globalThis para no abrir conexiones de más.
const store = globalThis as unknown as { restaurantePool?: Pool; restauranteSchema?: Promise<void> };

function pool(): Pool {
  if (!store.restaurantePool) {
    if (!process.env.DATABASE_URL) throw new Error('Falta DATABASE_URL');
    store.restaurantePool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
  }
  return store.restaurantePool;
}

// Huella del esquema: si no cambió, no se vuelve a correr (cambiar tablas bloquea a quien las está usando, y en
// Vercel arrancan servidores nuevos a cada rato).
const SCHEMA_VERSION = createHash('sha256').update(SCHEMA).digest('hex').slice(0, 16);

/** Crea o actualiza las tablas solo si el esquema cambió desde la última vez. Una vez por proceso, con candado. */
function ensureSchema(): Promise<void> {
  store.restauranteSchema ??= (async () => {
    const client = await pool().connect();
    try {
      const current = async () =>
        (
          await client.query<{ version: string }>(
            `SELECT version FROM schema_meta WHERE id = 1 AND to_regclass('schema_meta') IS NOT NULL`,
          ).catch(() => ({ rows: [] as { version: string }[] }))
        ).rows[0]?.version;
      if ((await current()) === SCHEMA_VERSION) return;
      await client.query('SELECT pg_advisory_lock(727001)');
      try {
        if ((await current()) === SCHEMA_VERSION) return;
        await client.query(SCHEMA);
        await client.query(`CREATE TABLE IF NOT EXISTS schema_meta (id INT PRIMARY KEY, version VARCHAR(32) NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
        await client.query(
          `INSERT INTO schema_meta (id, version) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET version = EXCLUDED.version, updated_at = now()`,
          [SCHEMA_VERSION],
        );
      } finally {
        await client.query('SELECT pg_advisory_unlock(727001)').catch(() => undefined);
      }
    } finally {
      client.release();
    }
  })().catch((error) => {
    store.restauranteSchema = undefined;
    throw error;
  });
  return store.restauranteSchema;
}

/** Algo que puede hacer consultas: el pool o una transacción abierta. */
export type Db = Pick<PoolClient, 'query'>;

export async function query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  await ensureSchema();
  return (await pool().query(sql, params)).rows as T[];
}

/** El pool como `Db`, para funciones que sirven igual dentro o fuera de una transacción. */
export function pooled(): Db {
  return {
    query: (async (sql: string, params?: unknown[]) => {
      await ensureSchema();
      return pool().query(sql, params);
    }) as Db['query'],
  };
}

/** Varias consultas que se aplican todas o ninguna. */
export async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  await ensureSchema();
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/** Para las pruebas: cierra las conexiones. */
export async function closePool() {
  await store.restaurantePool?.end();
  store.restaurantePool = undefined;
  store.restauranteSchema = undefined;
}
