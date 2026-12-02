// Combos (2 dic 2026, pedido de Rigoberto): un producto de la carta que agrupa otros (hamburguesa + papas + gaseosa).
// Al pedirlo se parte en sus productos: cada uno va a su estación (cocina o barra) y descuenta su propia receta, y el
// precio del combo se reparte entre ellos según el precio de cada uno en la carta, así la cuenta suma justo el combo.
import { query, transaction, type Db } from './db';
import { AppError, audit, isUuid, requirePermission, type Actor } from './store';
import type { Station } from './stations';
export { splitComboPrice } from './combo-price';

export type ComboLine = { productId: string; name: string; price: number; station: Station; quantity: number };

/** Los productos de un combo, en su orden. */
export async function getCombo(actor: Actor, comboId: string): Promise<ComboLine[]> {
  requirePermission(actor, 'orders.take');
  if (!isUuid(comboId)) return [];
  const rows = await query<ComboLine & { price: string }>(
    `SELECT ci.product_id AS "productId", p.name, p.price, p.station, ci.quantity
       FROM combo_items ci JOIN menu_products p ON p.id = ci.product_id JOIN menu_products c ON c.id = ci.combo_id
      WHERE ci.combo_id = $1 AND c.business_id = $2 ORDER BY ci.position, p.name`,
    [comboId, actor.businessId],
  );
  return rows.map((r) => ({ ...r, price: Number(r.price) }));
}

/** Para la carta: qué productos son combos y qué llevan (nombre y cantidad). */
export async function comboSummaries(businessId: string): Promise<Map<string, { name: string; quantity: number }[]>> {
  const rows = await query<{ comboId: string; name: string; quantity: number }>(
    `SELECT ci.combo_id AS "comboId", p.name, ci.quantity
       FROM combo_items ci JOIN menu_products p ON p.id = ci.product_id
      WHERE p.business_id = $1 ORDER BY ci.position, p.name`,
    [businessId],
  );
  const map = new Map<string, { name: string; quantity: number }[]>();
  for (const r of rows) map.set(r.comboId, [...(map.get(r.comboId) ?? []), { name: r.name, quantity: r.quantity }]);
  return map;
}

/**
 * Reemplaza lo que lleva un combo. Sin líneas, el producto deja de ser combo. Un combo no puede llevar otro combo ni a
 * sí mismo, y un producto que ya va dentro de un combo no se puede volver combo.
 */
export async function saveCombo(actor: Actor, comboId: string, lines: { productId: string; quantity: number }[]) {
  requirePermission(actor, 'menu.edit');
  if (!isUuid(comboId)) throw new AppError('NOT_FOUND', 'No encontramos ese producto.');
  const clean = lines
    .filter((l) => l.productId)
    .map((l) => {
      if (!isUuid(l.productId)) throw new AppError('INVALID', 'Hay un producto que no existe.');
      if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 20) throw new AppError('INVALID', 'Cantidad en el combo: de 1 a 20.');
      return { productId: l.productId, quantity: l.quantity };
    });
  if (clean.length > 12) throw new AppError('INVALID', 'Un combo lleva máximo 12 productos.');
  if (new Set(clean.map((l) => l.productId)).size !== clean.length) throw new AppError('INVALID', 'Un producto aparece dos veces en el combo.');
  if (clean.some((l) => l.productId === comboId)) throw new AppError('INVALID', 'Un combo no puede llevarse a sí mismo.');
  if (clean.length === 1 && clean[0].quantity === 1) throw new AppError('INVALID', 'Un combo lleva al menos dos productos (o uno varias veces).');
  await transaction(async (db) => {
    const combo = (await db.query<{ name: string }>(`SELECT name FROM menu_products WHERE id = $1 AND business_id = $2 FOR UPDATE`, [comboId, actor.businessId])).rows[0];
    if (!combo) throw new AppError('NOT_FOUND', 'No encontramos ese producto.');
    if (clean.length) {
      const inside = (await db.query<{ name: string }>(`SELECT c.name FROM combo_items ci JOIN menu_products c ON c.id = ci.combo_id WHERE ci.product_id = $1 LIMIT 1`, [comboId])).rows[0];
      if (inside) throw new AppError('CONFLICT', `${combo.name} va dentro del combo ${inside.name}: no puede ser combo.`);
      const found = (
        await db.query<{ id: string; name: string; isCombo: boolean }>(
          `SELECT p.id, p.name, EXISTS (SELECT 1 FROM combo_items x WHERE x.combo_id = p.id) AS "isCombo"
             FROM menu_products p WHERE p.id = ANY($1::uuid[]) AND p.business_id = $2`,
          [clean.map((l) => l.productId), actor.businessId],
        )
      ).rows;
      if (found.length !== clean.length) throw new AppError('INVALID', 'Hay un producto que no existe.');
      const nested = found.find((p) => p.isCombo);
      if (nested) throw new AppError('INVALID', `${nested.name} ya es un combo: un combo no lleva otro combo.`);
    }
    await db.query(`DELETE FROM combo_items WHERE combo_id = $1`, [comboId]);
    for (const [i, l] of clean.entries()) {
      await db.query(`INSERT INTO combo_items (combo_id, product_id, quantity, position) VALUES ($1, $2, $3, $4)`, [comboId, l.productId, l.quantity, i]);
    }
    await audit(db, actor, {
      action: 'menu.combo',
      entity: 'menu_product',
      entityId: comboId,
      summary: clean.length ? `Armó el combo ${combo.name} (${clean.length} productos)` : `${combo.name} dejó de ser combo`,
    });
  });
}

export type ComboPart = { productId: string; name: string; station: Station; isAvailable: boolean; quantity: number; price: number };

/** Los productos de cada combo pedido (dentro de la transacción del pedido). */
export async function combosFor(db: Db, businessId: string, ids: string[]): Promise<Map<string, ComboPart[]>> {
  if (!ids.length) return new Map();
  const rows = (
    await db.query<ComboPart & { comboId: string; price: string; isActive: boolean }>(
      `SELECT ci.combo_id AS "comboId", p.id AS "productId", p.name, p.station, p.is_available AS "isAvailable", p.is_active AS "isActive", ci.quantity, p.price
         FROM combo_items ci JOIN menu_products p ON p.id = ci.product_id
        WHERE ci.combo_id = ANY($1::uuid[]) AND p.business_id = $2 ORDER BY ci.position, p.name`,
      [ids, businessId],
    )
  ).rows;
  const map = new Map<string, ComboPart[]>();
  for (const r of rows) {
    const { comboId, isActive, ...part } = r;
    // Un producto que se sacó de la carta deja de ir en el combo.
    if (!isActive) continue;
    map.set(comboId, [...(map.get(comboId) ?? []), { ...part, price: Number(r.price) }]);
  }
  return map;
}
