// Puntos de fidelidad (2 dic 2026, pedido de Rigoberto). Aparte de la tarjeta de sellos, que vive en otro sistema.
// El dueño decide cada cuántos pesos se gana 1 punto y cuánto vale un punto. La caja anota el cliente de la cuenta por su
// teléfono; al pagar toda la cuenta gana puntos, y puede canjear puntos como descuento de la cuenta.
import { formatCop } from './format';
import { closeZeroInTx, loadCheckout, lockSessionForCash } from './cash';
import { query, transaction } from './db';
import { normalizePhone } from './reservations';
import { AppError, audit, isUuid, requirePermission, type Actor } from './store';

export type LoyaltySettings = { every: number; value: number };

/** Cada cuántos pesos se gana 1 punto (0 = apagado) y cuántos pesos vale un punto (0 = no se canjean). */
export async function loyaltySettings(businessId: string): Promise<LoyaltySettings> {
  const r = (await query<{ every: number; value: number }>(`SELECT points_every AS every, point_value AS value FROM businesses WHERE id = $1`, [businessId]))[0];
  return { every: r?.every ?? 0, value: r?.value ?? 0 };
}

export async function saveLoyaltySettings(actor: Actor, input: { every: number; value: number }) {
  requirePermission(actor, 'locations.manage');
  for (const [v, label] of [
    [input.every, 'Pesos por punto'],
    [input.value, 'Valor de un punto'],
  ] as const) {
    if (!Number.isInteger(v) || v < 0 || v > 10_000_000) throw new AppError('INVALID', `${label}: escribe un valor en pesos.`);
  }
  await transaction(async (db) => {
    await db.query(`UPDATE businesses SET points_every = $2, point_value = $3 WHERE id = $1`, [actor.businessId, input.every, input.value]);
    await audit(db, actor, {
      action: 'business.points',
      entity: 'business',
      entityId: actor.businessId,
      summary: input.every
        ? `Puntos de fidelidad: 1 punto por cada ${formatCop(input.every)}${input.value ? `; un punto vale ${formatCop(input.value)}` : ''}`
        : 'Apagó los puntos de fidelidad',
    });
  });
}

const POINTS_SQL = (col: string) => `COALESCE((SELECT sum(le.points) FROM loyalty_entries le WHERE le.customer_id = ${col} AND le.voided_at IS NULL), 0)::int`;

/** Puntos de cada cliente del negocio (para la lista de Clientes). */
export async function pointsByCustomer(actor: Actor): Promise<Map<string, number>> {
  requirePermission(actor, 'customers.view');
  const rows = await query<{ id: string; points: number }>(
    `SELECT customer_id AS id, sum(points)::int AS points FROM loyalty_entries WHERE business_id = $1 AND voided_at IS NULL GROUP BY customer_id`,
    [actor.businessId],
  );
  return new Map(rows.map((r) => [r.id, r.points]));
}

export type SessionLoyalty = {
  settings: LoyaltySettings;
  customer: { id: string; name: string; phone: string; points: number } | null;
  /** Puntos que ganó con esta cuenta (ya cerrada) o que ganaría si paga lo que falta. */
  earned: number;
  redeemed: number;
};

/** El cliente anotado en una cuenta, sus puntos y lo ganado o canjeado en ella. */
export async function sessionLoyalty(actor: Actor, sessionId: string): Promise<SessionLoyalty | null> {
  requirePermission(actor, 'cash.operate');
  if (!isUuid(sessionId)) return null;
  const settings = await loyaltySettings(actor.businessId);
  const row = (
    await query<{ id: string | null; name: string | null; phone: string | null; points: number | null; earned: number; redeemed: number }>(
      `SELECT c.id, c.name, c.phone, ${POINTS_SQL('c.id')} AS points,
              COALESCE((SELECT sum(points) FROM loyalty_entries WHERE session_id = ts.id AND kind = 'earn' AND voided_at IS NULL), 0)::int AS earned,
              COALESCE((SELECT -sum(le.points) FROM loyalty_entries le JOIN session_discounts d ON d.id = le.discount_id
                         WHERE d.session_id = ts.id AND le.voided_at IS NULL), 0)::int AS redeemed
         FROM table_sessions ts LEFT JOIN customers c ON c.id = ts.customer_id
        WHERE ts.id = $1 AND ts.business_id = $2 AND ts.location_id = $3`,
      [sessionId, actor.businessId, actor.locationId],
    )
  )[0];
  if (!row) return null;
  return {
    settings,
    customer: row.id ? { id: row.id, name: row.name!, phone: row.phone!, points: row.points ?? 0 } : null,
    earned: row.earned,
    redeemed: row.redeemed,
  };
}

/**
 * Anota el cliente de una cuenta abierta por su teléfono. Si no existe, se crea con el nombre (hace falta). Sin teléfono,
 * se quita el cliente (si no ha canjeado puntos en esta cuenta).
 */
export async function setSessionCustomer(actor: Actor, sessionId: string, input: { phone: string; name?: string | null }) {
  requirePermission(actor, 'cash.operate');
  return transaction(async (db) => {
    const session = await lockSessionForCash(db, actor, sessionId);
    if (session.status === 'closed') throw new AppError('CONFLICT', 'Esa mesa ya se cerró.');
    if (!input.phone.trim()) {
      const used = await db.query(
        `SELECT 1 FROM loyalty_entries le JOIN session_discounts d ON d.id = le.discount_id WHERE d.session_id = $1 AND le.voided_at IS NULL`,
        [sessionId],
      );
      if (used.rowCount) throw new AppError('CONFLICT', 'Ya canjeó puntos en esta cuenta: quita primero ese descuento.');
      await db.query(`UPDATE table_sessions SET customer_id = NULL WHERE id = $1`, [sessionId]);
      return null;
    }
    const phone = normalizePhone(input.phone);
    let customer = (await db.query<{ id: string; name: string }>(`SELECT id, name FROM customers WHERE business_id = $1 AND phone = $2`, [actor.businessId, phone])).rows[0];
    if (!customer) {
      const name = String(input.name ?? '').replace(/\s+/g, ' ').trim();
      if (name.length < 2 || name.length > 120) throw new AppError('INVALID', 'Cliente nuevo: escribe su nombre.');
      customer = (await db.query<{ id: string; name: string }>(`INSERT INTO customers (business_id, name, phone) VALUES ($1, $2, $3) RETURNING id, name`, [actor.businessId, name, phone])).rows[0];
      await audit(db, actor, { action: 'customer.create', entity: 'customer', entityId: customer.id, summary: `Creó el cliente ${name}` });
    }
    const prev = (await db.query<{ c: string | null }>(`SELECT customer_id AS c FROM table_sessions WHERE id = $1`, [sessionId])).rows[0].c;
    if (prev && prev !== customer.id) {
      const used = await db.query(
        `SELECT 1 FROM loyalty_entries le JOIN session_discounts d ON d.id = le.discount_id WHERE d.session_id = $1 AND le.voided_at IS NULL`,
        [sessionId],
      );
      if (used.rowCount) throw new AppError('CONFLICT', 'Ya canjeó puntos en esta cuenta: quita primero ese descuento.');
    }
    await db.query(`UPDATE table_sessions SET customer_id = $2 WHERE id = $1`, [sessionId, customer.id]);
    return customer;
  });
}

/**
 * Canjea puntos del cliente de la cuenta: se vuelven un descuento por puntos × valor del punto (no cuenta en el límite
 * de descuentos del radar). Si deja la cuenta en $0, la mesa se cierra. Quitar ese descuento devuelve los puntos.
 */
export async function redeemPoints(actor: Actor, sessionId: string, points: number) {
  requirePermission(actor, 'cash.operate');
  if (!Number.isInteger(points) || points < 1 || points > 10_000_000) throw new AppError('INVALID', 'Puntos: escribe cuántos canjea.');
  const settings = await loyaltySettings(actor.businessId);
  if (!settings.value) throw new AppError('CONFLICT', 'Este negocio no tiene canje de puntos.');
  return transaction(async (db) => {
    const session = await lockSessionForCash(db, actor, sessionId);
    if (session.status === 'closed') throw new AppError('CONFLICT', 'Esa mesa ya se cerró.');
    const c = (
      await db.query<{ id: string; name: string }>(
        `SELECT c.id, c.name FROM table_sessions ts JOIN customers c ON c.id = ts.customer_id WHERE ts.id = $1 FOR UPDATE OF c`,
        [sessionId],
      )
    ).rows[0];
    if (!c) throw new AppError('CONFLICT', 'Primero anota el cliente de la cuenta.');
    const balance = (await db.query<{ p: number }>(`SELECT ${POINTS_SQL('$1::uuid')} AS p`, [c.id])).rows[0].p;
    if (points > balance) throw new AppError('INVALID', `${c.name} tiene ${balance} puntos.`);
    const checkout = (await loadCheckout(db, actor, sessionId))!;
    const amount = points * settings.value;
    if (amount > checkout.balance) {
      throw new AppError('INVALID', `Con ${points} puntos son ${formatCop(amount)} y la cuenta debe ${formatCop(checkout.balance)}: canjea máximo ${Math.floor(checkout.balance / settings.value)}.`);
    }
    const reason = `Puntos de fidelidad: ${points} de ${c.name}`.slice(0, 200);
    const discountId = (
      await db.query<{ id: string }>(`INSERT INTO session_discounts (business_id, session_id, amount, reason, applied_by) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [
        actor.businessId,
        sessionId,
        amount,
        reason,
        actor.id,
      ])
    ).rows[0].id;
    await db.query(
      `INSERT INTO loyalty_entries (business_id, location_id, customer_id, kind, points, session_id, discount_id, note, created_by) VALUES ($1, $2, $3, 'redeem', $4, $5, $6, $7, $8)`,
      [actor.businessId, actor.locationId, c.id, -points, sessionId, discountId, `Mesa ${session.number}`, actor.id],
    );
    await audit(db, actor, {
      action: 'loyalty.redeem',
      entity: 'session_discount',
      entityId: discountId,
      summary: `${c.name} canjeó ${points} puntos por ${formatCop(amount)} en la mesa ${session.number}`,
    });
    if (amount === checkout.balance) await closeZeroInTx(db, actor, sessionId, session.number);
    return { discountId, amount };
  });
}

export type PointsLine = { id: string; kind: 'earn' | 'redeem'; points: number; note: string | null; createdBy: string; createdAt: Date; voided: boolean; balance: number };

/** Historial de puntos de un cliente con el saldo que iba quedando. */
export async function customerPoints(actor: Actor, customerId: string): Promise<{ points: number; lines: PointsLine[] }> {
  requirePermission(actor, 'customers.view');
  if (!isUuid(customerId)) return { points: 0, lines: [] };
  const rows = await query<Omit<PointsLine, 'balance'>>(
    `SELECT le.id, le.kind, le.points, le.note, s.name AS "createdBy", le.created_at AS "createdAt", (le.voided_at IS NOT NULL) AS voided
       FROM loyalty_entries le JOIN staff s ON s.id = le.created_by
      WHERE le.customer_id = $1 AND le.business_id = $2 ORDER BY le.created_at, le.id`,
    [customerId, actor.businessId],
  );
  let balance = 0;
  const lines = rows.map((r) => {
    if (!r.voided) balance += r.points;
    return { ...r, balance };
  });
  return { points: balance, lines };
}
