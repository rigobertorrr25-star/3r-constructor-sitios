// Conexión a la base de datos propia de la asistencia (no es la de la tienda 3R).
import { Pool, type PoolClient } from 'pg';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS businesses (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name         VARCHAR(120) NOT NULL,
  -- Va en el enlace que abre el QR: /marcar/{slug}.
  slug         VARCHAR(80) NOT NULL UNIQUE,
  -- Secreto de la tablet de la entrada: va en su enlace y firma los códigos que cambian cada 30 s.
  kiosk_secret VARCHAR(64) NOT NULL,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS employees (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name        VARCHAR(120) NOT NULL,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- HMAC del PIN con el id del negocio: el PIN nunca se guarda tal cual. Vacío = el empleado todavía no lo creó
-- (lo crea él mismo al escanear). Puede repetirse entre empleados: al marcar, cada uno toca primero su nombre.
ALTER TABLE employees ADD COLUMN IF NOT EXISTS pin_hash VARCHAR(64);
ALTER TABLE employees ALTER COLUMN pin_hash DROP NOT NULL;
ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_business_id_pin_hash_key;
-- PIN equivocados seguidos; a los 5 el empleado queda bloqueado 15 minutos.
ALTER TABLE employees ADD COLUMN IF NOT EXISTS failed_pins INT NOT NULL DEFAULT 0;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
-- Avatar dibujado: sale del id del empleado y de este número (sube con "Otro avatar" en el panel).
ALTER TABLE employees ADD COLUMN IF NOT EXISTS avatar_variant INT NOT NULL DEFAULT 0;
-- Hombre ('m') o mujer ('f') para el dibujo; vacío = se adivina por el nombre.
ALTER TABLE employees ADD COLUMN IF NOT EXISTS avatar_gender CHAR(1);

-- Turnos del negocio, en hora de Colombia: [{"start":"08:00","end":"15:00"}, …]. El turno de cada jornada
-- se deduce de la hora de llegada (y de salida, si la hay); no se asigna por empleado.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS shifts JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Una jornada: entrada y, cuando marca otra vez, salida.
CREATE TABLE IF NOT EXISTS records (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  clock_in    TIMESTAMPTZ NOT NULL,
  clock_out   TIMESTAMPTZ,
  -- Cuándo se corrigió a mano (si pasó).
  edited_at   TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_records_business_clock_in ON records (business_id, clock_in);
CREATE INDEX IF NOT EXISTS idx_records_employee_clock_in ON records (employee_id, clock_in);

-- Jefes: ven el reporte de su negocio (solo lectura). La clave va con scrypt y sal.
CREATE TABLE IF NOT EXISTS managers (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id   UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name          VARCHAR(120) NOT NULL,
  password_hash VARCHAR(200) NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Rastro de las correcciones a mano, por si hay un reclamo.
CREATE TABLE IF NOT EXISTS record_changes (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id  UUID NOT NULL,
  action     VARCHAR(20) NOT NULL,
  before     JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ───────── Modo gimnasio (2 dic 2026) ─────────
-- Se activa por negocio; apagado (lo normal) no cambia nada de la asistencia de empleados.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS gym_mode BOOLEAN NOT NULL DEFAULT FALSE;
-- Un jefe con este permiso maneja el gimnasio de su negocio (socios, pagos, rutinas); sin él, solo ve el reporte.
ALTER TABLE managers ADD COLUMN IF NOT EXISTS can_gym BOOLEAN NOT NULL DEFAULT FALSE;

-- Socios (clientes del gimnasio), aparte de los empleados.
CREATE TABLE IF NOT EXISTS gym_members (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id    UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name           VARCHAR(120) NOT NULL,
  phone          VARCHAR(30),
  document       VARCHAR(30),
  birth_date     DATE,
  -- muscle | fat | strength | endurance | health | other
  goal           VARCHAR(20),
  notes          VARCHAR(1000),
  -- Foto opcional, ya achicada en el navegador (JPEG en data URL, máx. ~200 KB).
  photo          TEXT,
  -- Código numérico para entrar en recepción (4 a 8 cifras, único en el negocio).
  access_code    VARCHAR(8) NOT NULL,
  -- Enlace secreto de su página en el celular: /socio/{portal_token}.
  portal_token   VARCHAR(64) NOT NULL UNIQUE,
  avatar_variant INT NOT NULL DEFAULT 0,
  avatar_gender  CHAR(1),
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, access_code)
);

-- Planes del gimnasio: mensual (30 días), trimestral (90), por días (ticketera: N entradas en X días)…
CREATE TABLE IF NOT EXISTS gym_plans (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id   UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name          VARCHAR(80) NOT NULL,
  duration_days INT NOT NULL,
  price_cop     INT NOT NULL,
  -- Entradas incluidas; vacío = ilimitadas.
  visits        INT,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Cada membresía vendida: copia nombre, precio y entradas del plan (si el plan cambia después, esta no cambia).
CREATE TABLE IF NOT EXISTS gym_memberships (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  member_id   UUID NOT NULL REFERENCES gym_members(id) ON DELETE CASCADE,
  plan_id     UUID REFERENCES gym_plans(id) ON DELETE SET NULL,
  plan_name   VARCHAR(80) NOT NULL,
  price_cop   INT NOT NULL,
  visits      INT,
  starts_on   DATE NOT NULL,
  ends_on     DATE NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_gym_memberships_member ON gym_memberships (member_id, ends_on);

-- Pagos de membresía.
CREATE TABLE IF NOT EXISTS gym_payments (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id   UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  member_id     UUID NOT NULL REFERENCES gym_members(id) ON DELETE CASCADE,
  membership_id UUID REFERENCES gym_memberships(id) ON DELETE SET NULL,
  amount_cop    INT NOT NULL,
  -- cash | nequi | transfer | card
  method        VARCHAR(20) NOT NULL,
  paid_on       DATE NOT NULL,
  note          VARCHAR(200),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_gym_payments_business ON gym_payments (business_id, paid_on);

-- Entradas de socios en recepción. También quedan los intentos con la membresía vencida (allowed = false).
CREATE TABLE IF NOT EXISTS gym_checkins (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id   UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  member_id     UUID NOT NULL REFERENCES gym_members(id) ON DELETE CASCADE,
  membership_id UUID REFERENCES gym_memberships(id) ON DELETE SET NULL,
  at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  allowed       BOOLEAN NOT NULL,
  -- ok | expiring | expired | pending | none
  status        VARCHAR(12) NOT NULL,
  -- reception (teclado de la tablet) | phone (QR en su celular)
  source        VARCHAR(12) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gym_checkins_business_at ON gym_checkins (business_id, at);
CREATE INDEX IF NOT EXISTS idx_gym_checkins_member_at ON gym_checkins (member_id, at);

-- Rutinas que arma el entrenador: [{"name":"Sentadilla","sets":4,"reps":"10-12","rest":90,"notes":""}, …]
CREATE TABLE IF NOT EXISTS gym_routines (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name        VARCHAR(80) NOT NULL,
  notes       VARCHAR(500),
  exercises   JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Qué rutina le toca a cada socio cada día de la semana (1 = lunes … 7 = domingo).
CREATE TABLE IF NOT EXISTS gym_member_routines (
  member_id  UUID NOT NULL REFERENCES gym_members(id) ON DELETE CASCADE,
  weekday    SMALLINT NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  routine_id UUID NOT NULL REFERENCES gym_routines(id) ON DELETE CASCADE,
  PRIMARY KEY (member_id, weekday)
);
`;

// En desarrollo, Next recarga los módulos: el pool se guarda en globalThis para no abrir conexiones de más.
const store = globalThis as unknown as { asistenciaPool?: Pool; asistenciaSchema?: Promise<void> };

function pool(): Pool {
  if (!store.asistenciaPool) {
    if (!process.env.DATABASE_URL) throw new Error('Falta DATABASE_URL');
    store.asistenciaPool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
  }
  return store.asistenciaPool;
}

/** Crea las tablas si no existen. Corre una vez por proceso. */
function ensureSchema(): Promise<void> {
  store.asistenciaSchema ??= pool()
    .query(SCHEMA)
    .then(() => undefined)
    .catch((error) => {
      store.asistenciaSchema = undefined;
      throw error;
    });
  return store.asistenciaSchema;
}

export async function query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  await ensureSchema();
  return (await pool().query(sql, params)).rows as T[];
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
  await store.asistenciaPool?.end();
  store.asistenciaPool = undefined;
  store.asistenciaSchema = undefined;
}
