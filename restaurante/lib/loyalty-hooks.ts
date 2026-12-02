// Puntos de fidelidad dentro del cobro (2 dic 2026): lo que la caja llama al cerrar una cuenta, al reversar un pago o al
// quitar un descuento. Aparte de lib/loyalty.ts para que la caja no dependa del resto de los puntos.
import type { Db } from './db';
import type { Actor } from './store';

/** Al pagar toda la cuenta: si tiene cliente y el negocio da puntos, gana 1 punto por cada `points_every` pesos. */
export async function earnPointsOnCloseInTx(db: Db, actor: Actor, sessionId: string, total: number) {
  const row = (
    await db.query<{ customerId: string | null; every: number; number: string }>(
      `SELECT ts.customer_id AS "customerId", b.points_every AS every, t.number
         FROM table_sessions ts JOIN businesses b ON b.id = ts.business_id JOIN dining_tables t ON t.id = ts.table_id WHERE ts.id = $1`,
      [sessionId],
    )
  ).rows[0];
  if (!row?.customerId || !row.every) return 0;
  const points = Math.floor(total / row.every);
  if (points <= 0) return 0;
  await db.query(
    `INSERT INTO loyalty_entries (business_id, location_id, customer_id, kind, points, session_id, note, created_by) VALUES ($1, $2, $3, 'earn', $4, $5, $6, $7)`,
    [actor.businessId, actor.locationId, row.customerId, points, sessionId, `Mesa ${row.number}`, actor.id],
  );
  return points;
}

/** Al reversar el pago que cerró la cuenta: los puntos que ganó con ella se anulan. */
export async function voidEarnedPointsInTx(db: Db, sessionId: string) {
  await db.query(`UPDATE loyalty_entries SET voided_at = now() WHERE session_id = $1 AND kind = 'earn' AND voided_at IS NULL`, [sessionId]);
}

/** Al quitar el descuento de un canje: los puntos vuelven al cliente. */
export async function voidRedeemInTx(db: Db, discountId: string) {
  await db.query(`UPDATE loyalty_entries SET voided_at = now() WHERE discount_id = $1 AND voided_at IS NULL`, [discountId]);
}
