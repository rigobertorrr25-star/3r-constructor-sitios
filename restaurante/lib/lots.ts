// Lotes y fecha de vencimiento (2 dic 2026, pedido de Rigoberto). Una compra puede traer su lote y cuándo vence. Lo que
// queda de cada lote se calcula con la existencia de la sede: se gasta primero lo que entró primero, así que la
// existencia de hoy es de las compras más nuevas. No hace falta tocar el lote en cada venta, merma o conteo.
import { formatCop } from './format';
import { query, transaction } from './db';
import { formatQuantity, type Unit } from './units';
import { AppError, audit, isUuid, requirePermission, type Actor } from './store';

/** Días antes del vencimiento en que se avisa. */
export const EXPIRY_WARNING_DAYS = 7;

export type Lot = {
  id: string;
  itemId: string;
  itemName: string;
  unit: Unit;
  bottleSize: number | null;
  unitCost: number;
  lotCode: string | null;
  expiresOn: string;
  received: number;
  receivedAt: Date;
  /** Lo que queda de ese lote (estimado con la existencia de la sede). */
  remaining: number;
  /** Días que faltan (negativo: ya venció hace esos días). */
  daysLeft: number;
};

type LotRow = Omit<Lot, 'received' | 'remaining' | 'bottleSize' | 'unitCost'> & { received: string; remaining: string; bottleSize: string | null; unitCost: string };

/**
 * Lotes con algo adentro en la sede. Reparte la existencia de cada insumo entre sus compras, de la más nueva a la más
 * vieja: lo que no alcanza a cubrir la existencia ya se gastó.
 */
async function loadLots(actor: Pick<Actor, 'businessId' | 'locationId'>, opts: { itemId?: string; withinDays?: number } = {}): Promise<Lot[]> {
  const rows = await query<LotRow>(
    `WITH stock AS (
        SELECT item_id, sum(quantity) AS s FROM inventory_movements WHERE location_id = $1 GROUP BY item_id
     ), raw AS (
        -- Cada compra, menos lo que se dio de baja de ella como lote vencido.
        SELECT m.id, m.item_id, m.created_at, m.lot_code, m.expires_on,
               m.quantity + COALESCE((SELECT sum(w.quantity) FROM inventory_movements w WHERE w.lot_of = m.id), 0) AS quantity
          FROM inventory_movements m WHERE m.location_id = $1 AND m.kind = 'purchase' AND m.quantity > 0
     ), buys AS (
        SELECT r.*, sum(r.quantity) OVER (PARTITION BY r.item_id ORDER BY r.created_at DESC, r.id DESC) AS cum FROM raw r WHERE r.quantity > 0
     )
     SELECT b.id, b.item_id AS "itemId", i.name AS "itemName", i.unit, i.bottle_size AS "bottleSize", i.unit_cost AS "unitCost",
            b.lot_code AS "lotCode", to_char(b.expires_on, 'YYYY-MM-DD') AS "expiresOn", b.quantity AS received, b.created_at AS "receivedAt",
            GREATEST(0, LEAST(b.quantity, COALESCE(st.s, 0) - (b.cum - b.quantity))) AS remaining,
            (b.expires_on - (now() AT TIME ZONE bz.timezone)::date)::int AS "daysLeft"
       FROM buys b JOIN inventory_items i ON i.id = b.item_id JOIN businesses bz ON bz.id = i.business_id
       LEFT JOIN stock st ON st.item_id = b.item_id
      WHERE i.business_id = $2 AND i.is_active AND b.expires_on IS NOT NULL
        AND ($3::uuid IS NULL OR b.item_id = $3)
        AND ($4::int IS NULL OR b.expires_on <= (now() AT TIME ZONE bz.timezone)::date + $4::int)
        AND COALESCE(st.s, 0) - (b.cum - b.quantity) > 0
      ORDER BY b.expires_on, i.name`,
    [actor.locationId, actor.businessId, opts.itemId ?? null, opts.withinDays ?? null],
  );
  return rows.map((r) => ({
    ...r,
    received: Number(r.received),
    remaining: Math.round(Number(r.remaining) * 1000) / 1000,
    bottleSize: r.bottleSize === null ? null : Number(r.bottleSize),
    unitCost: Number(r.unitCost),
  }));
}

/** Lotes con algo adentro (todos, o los de un insumo). */
export async function listLots(actor: Actor, itemId?: string): Promise<Lot[]> {
  requirePermission(actor, 'inventory.view');
  if (itemId && !isUuid(itemId)) return [];
  return loadLots(actor, { itemId });
}

/** Lo que se vence pronto (o ya se venció) y todavía hay: para el aviso de Inventario y el Tablero. */
export async function expiringLots(actor: Pick<Actor, 'businessId' | 'locationId'>, days = EXPIRY_WARNING_DAYS): Promise<Lot[]> {
  return loadLots(actor, { withinDays: days });
}

/**
 * «Dar de baja»: lo que queda de un lote vencido sale del inventario como merma («Vencido: …»). Lo puede hacer quien
 * registra mermas (también cocina y barra).
 */
export async function discardLot(actor: Actor, lotId: string) {
  requirePermission(actor, 'inventory.waste');
  if (!isUuid(lotId)) throw new AppError('NOT_FOUND', 'No encontramos ese lote.');
  await transaction(async (db) => {
    // Se bloquea el insumo para que nadie mueva su existencia mientras tanto.
    const head = (
      await db.query<{ itemId: string }>(
        `SELECT m.item_id AS "itemId" FROM inventory_movements m JOIN inventory_items i ON i.id = m.item_id
          WHERE m.id = $1 AND m.location_id = $2 AND i.business_id = $3 AND m.expires_on IS NOT NULL`,
        [lotId, actor.locationId, actor.businessId],
      )
    ).rows[0];
    if (!head) throw new AppError('NOT_FOUND', 'No encontramos ese lote.');
    await db.query(`SELECT id FROM inventory_items WHERE id = $1 FOR UPDATE`, [head.itemId]);
    const lot = (await loadLots(actor, { itemId: head.itemId })).find((l) => l.id === lotId);
    if (!lot || lot.remaining <= 0) throw new AppError('CONFLICT', 'De ese lote ya no queda nada.');
    if (lot.daysLeft >= 0) throw new AppError('CONFLICT', 'Ese lote todavía no se ha vencido.');
    const reason = `Vencido: ${lot.lotCode ? `lote ${lot.lotCode}, ` : ''}venció ${lot.expiresOn}`;
    await db.query(
      `INSERT INTO inventory_movements (business_id, location_id, item_id, kind, quantity, unit_cost, reason, created_by, lot_of) VALUES ($1, $2, $3, 'waste', $4, $5, $6, $7, $8)`,
      [actor.businessId, actor.locationId, lot.itemId, -lot.remaining, lot.unitCost, reason, actor.id, lot.id],
    );
    await audit(db, actor, {
      action: 'inventory.waste',
      entity: 'inventory_item',
      entityId: lot.itemId,
      summary: `Merma de ${formatQuantity(lot.remaining, lot.unit, lot.bottleSize)} de ${lot.itemName} (${formatCop(Math.round(lot.remaining * lot.unitCost))})`,
      reason,
    });
  });
}
