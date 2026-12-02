// Clientes del negocio y su crédito («fiado», 2 dic 2026, pedido de Rigoberto). Cada cliente puede tener un cupo; una
// cuenta se cobra «a crédito» a su nombre (un pago con method = 'credit') y queda debiendo; después abona en efectivo,
// datáfono, transferencia, Nequi o Bre-B. El saldo es la suma de su libro (`credit_entries`). Nada se borra.
import { formatCop } from './format';
import { pooled, query, transaction, type Db } from './db';
import { can } from './permissions';
import { normalizePhone } from './reservations';
import { AppError, audit, isUuid, requirePermission, type Actor } from './store';

const money = (n: number) => formatCop(n);
/** Medios con que un cliente abona a su deuda (todos menos «crédito»). */
export const CREDIT_PAY_METHODS = ['cash', 'card', 'transfer', 'nequi', 'breb'] as const;
export type CreditPayMethod = (typeof CREDIT_PAY_METHODS)[number];
const PAY_LABEL: Record<CreditPayMethod, string> = { cash: 'efectivo', card: 'datáfono', transfer: 'transferencia', nequi: 'Nequi', breb: 'Bre-B' };

function cleanText(value: string | null | undefined, label: string, min: number, max: number) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (text.length < min || text.length > max) throw new AppError('INVALID', `${label}: entre ${min} y ${max} caracteres.`);
  return text;
}

function pesos(value: number, label: string, { allowZero = false } = {}) {
  if (!Number.isInteger(value) || value < (allowZero ? 0 : 1) || value > 1_000_000_000) throw new AppError('INVALID', `${label}: escribe un valor en pesos.`);
  return value;
}

/** Lo que debe el cliente: cargos − abonos vigentes. SQL para usar dentro de una consulta sobre `customers c`. */
const BALANCE_SQL = `COALESCE((SELECT sum(CASE WHEN e.kind = 'charge' THEN e.amount ELSE -e.amount END) FROM credit_entries e
  WHERE e.customer_id = c.id AND e.voided_at IS NULL), 0)`;

export type Customer = {
  id: string;
  name: string;
  phone: string;
  document: string | null;
  notes: string | null;
  creditLimit: number;
  balance: number;
  available: number;
  lastMove: Date | null;
};

type CustomerRow = Omit<Customer, 'creditLimit' | 'balance' | 'available'> & { creditLimit: string; balance: string };
const toCustomer = (r: CustomerRow): Customer => {
  const creditLimit = Number(r.creditLimit);
  const balance = Number(r.balance);
  return { ...r, creditLimit, balance, available: Math.max(0, creditLimit - balance) };
};

const CUSTOMER_SELECT = `SELECT c.id, c.name, c.phone, c.document, c.notes, c.credit_limit AS "creditLimit", ${BALANCE_SQL} AS balance,
       (SELECT max(e.created_at) FROM credit_entries e WHERE e.customer_id = c.id) AS "lastMove"
  FROM customers c`;

/** Clientes del negocio. `filter`: texto que busca en nombre, teléfono o documento; `withCredit`: solo con cupo o deuda. */
export async function listCustomers(actor: Actor, opts: { filter?: string; withCredit?: boolean } = {}): Promise<Customer[]> {
  requirePermission(actor, 'customers.view');
  const filter = String(opts.filter ?? '').trim().slice(0, 60);
  const like = `%${filter.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const digits = filter.replace(/\D/g, '');
  const rows = await query<CustomerRow>(
    `SELECT * FROM (${CUSTOMER_SELECT} WHERE c.business_id = $1
        AND ($2 = '' OR c.name ILIKE $3 OR c.document ILIKE $3 OR ($4 <> '' AND c.phone LIKE '%' || $4 || '%'))) x
      WHERE NOT $5 OR "creditLimit" > 0 OR balance <> 0
      ORDER BY balance DESC, name LIMIT 300`,
    [actor.businessId, filter, like, digits, Boolean(opts.withCredit)],
  );
  return rows.map(toCustomer);
}

export async function getCustomer(actor: Actor, customerId: string, db: Db = pooled()): Promise<Customer | null> {
  requirePermission(actor, 'customers.view');
  if (!isUuid(customerId)) return null;
  const row = (await db.query<CustomerRow>(`${CUSTOMER_SELECT} WHERE c.id = $1 AND c.business_id = $2`, [customerId, actor.businessId])).rows[0];
  return row ? toCustomer(row) : null;
}

/** Lo que el negocio tiene por cobrar a sus clientes (la cartera). */
export async function receivables(actor: Actor): Promise<{ total: number; customers: number }> {
  requirePermission(actor, 'customers.view');
  const row = (
    await query<{ total: string; customers: number }>(
      `SELECT COALESCE(sum(b), 0) AS total, count(*) FILTER (WHERE b > 0)::int AS customers
         FROM (SELECT ${BALANCE_SQL} AS b FROM customers c WHERE c.business_id = $1) x WHERE b > 0`,
      [actor.businessId],
    )
  )[0];
  return { total: Number(row.total), customers: row.customers };
}

/**
 * Crea o cambia un cliente. El cupo de crédito solo lo pone o cambia el dueño o el administrador (`credit.manage`);
 * la cajera puede crear clientes sin cupo. Dos clientes no pueden tener el mismo teléfono.
 */
export async function saveCustomer(
  actor: Actor,
  input: { id?: string | null; name: string; phone: string; document?: string | null; notes?: string | null; creditLimit?: number | null },
) {
  requirePermission(actor, 'customers.view');
  const name = cleanText(input.name, 'Nombre', 2, 120);
  const phone = normalizePhone(input.phone ?? '');
  const document = input.document?.trim() ? cleanText(input.document, 'Documento', 3, 20) : null;
  const notes = input.notes?.trim() ? cleanText(input.notes, 'Nota', 2, 200) : null;
  const wantsLimit = input.creditLimit !== null && input.creditLimit !== undefined && !Number.isNaN(input.creditLimit);
  const limit = wantsLimit ? pesos(input.creditLimit!, 'Cupo de crédito', { allowZero: true }) : null;
  return transaction(async (db) => {
    const clash = (await db.query<{ id: string; name: string }>(`SELECT id, name FROM customers WHERE business_id = $1 AND phone = $2`, [actor.businessId, phone])).rows[0];
    if (input.id) {
      if (!isUuid(input.id)) throw new AppError('NOT_FOUND', 'No encontramos ese cliente.');
      const before = (
        await db.query<{ name: string; creditLimit: string }>(`SELECT name, credit_limit AS "creditLimit" FROM customers WHERE id = $1 AND business_id = $2 FOR UPDATE`, [input.id, actor.businessId])
      ).rows[0];
      if (!before) throw new AppError('NOT_FOUND', 'No encontramos ese cliente.');
      if (clash && clash.id !== input.id) throw new AppError('CONFLICT', `Ese teléfono ya es de ${clash.name}.`);
      const changesLimit = limit !== null && limit !== Number(before.creditLimit);
      if (changesLimit && !can(actor.role, 'credit.manage')) throw new AppError('FORBIDDEN', 'El cupo de crédito lo cambia el dueño o el administrador.');
      await db.query(`UPDATE customers SET name = $3, phone = $4, document = $5, notes = $6, credit_limit = COALESCE($7, credit_limit) WHERE id = $1 AND business_id = $2`, [
        input.id,
        actor.businessId,
        name,
        phone,
        document,
        notes,
        changesLimit ? limit : null,
      ]);
      await audit(db, actor, {
        action: 'customer.update',
        entity: 'customer',
        entityId: input.id,
        summary: `Cambió el cliente ${name}${changesLimit ? `: cupo de ${money(Number(before.creditLimit))} a ${money(limit!)}` : ''}`,
      });
      return input.id;
    }
    if (clash) throw new AppError('CONFLICT', `Ese teléfono ya es de ${clash.name}.`);
    if (limit && !can(actor.role, 'credit.manage')) throw new AppError('FORBIDDEN', 'El cupo de crédito lo cambia el dueño o el administrador.');
    const id = (
      await db.query<{ id: string }>(
        `INSERT INTO customers (business_id, name, phone, document, notes, credit_limit) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [actor.businessId, name, phone, document, notes, limit ?? 0],
      )
    ).rows[0].id;
    await audit(db, actor, { action: 'customer.create', entity: 'customer', entityId: id, summary: `Creó el cliente ${name}${limit ? ` con cupo de ${money(limit)}` : ''}` });
    return id;
  });
}

/** Clientes a quienes se les puede cobrar a crédito ahora (tienen cupo), con lo que les queda disponible. */
export async function creditCustomers(actor: Actor): Promise<{ id: string; name: string; phone: string; available: number; balance: number }[]> {
  if (!can(actor.role, 'cash.operate')) return [];
  const rows = await query<CustomerRow>(`SELECT * FROM (${CUSTOMER_SELECT} WHERE c.business_id = $1 AND c.credit_limit > 0) x ORDER BY name`, [actor.businessId]);
  return rows.map(toCustomer).map((c) => ({ id: c.id, name: c.name, phone: c.phone, available: c.available, balance: c.balance }));
}

/**
 * Dentro del cobro (`pay`): deja la deuda en la cuenta del cliente. Revisa que le alcance el cupo con el cliente
 * bloqueado, para que dos cajas a la vez no le pasen el cupo.
 */
export async function chargeCreditInTx(db: Db, actor: Actor, input: { customerId: string; paymentId: string; amount: number; tableNumber: string }) {
  if (!isUuid(input.customerId)) throw new AppError('INVALID', 'Escoge el cliente que queda debiendo.');
  const c = (
    await db.query<{ name: string; creditLimit: string }>(`SELECT name, credit_limit AS "creditLimit" FROM customers WHERE id = $1 AND business_id = $2 FOR UPDATE`, [
      input.customerId,
      actor.businessId,
    ])
  ).rows[0];
  if (!c) throw new AppError('INVALID', 'Escoge el cliente que queda debiendo.');
  const limit = Number(c.creditLimit);
  if (limit <= 0) throw new AppError('CONFLICT', `${c.name} no tiene cupo de crédito.`);
  const balance = Number(
    (
      await db.query<{ b: string }>(
        `SELECT COALESCE(sum(CASE WHEN kind = 'charge' THEN amount ELSE -amount END), 0) AS b FROM credit_entries WHERE customer_id = $1 AND voided_at IS NULL`,
        [input.customerId],
      )
    ).rows[0].b,
  );
  if (balance + input.amount > limit) {
    throw new AppError('CONFLICT', `A ${c.name} solo le quedan ${money(Math.max(0, limit - balance))} de cupo (debe ${money(balance)} de ${money(limit)}).`);
  }
  await db.query(
    `INSERT INTO credit_entries (business_id, location_id, customer_id, kind, amount, payment_id, note, created_by) VALUES ($1, $2, $3, 'charge', $4, $5, $6, $7)`,
    [actor.businessId, actor.locationId, input.customerId, input.amount, input.paymentId, `Mesa ${input.tableNumber}`, actor.id],
  );
  return c.name;
}

/** Al reversar un cobro a crédito, la deuda que dejó se anula (queda de rastro). */
export async function voidChargeForPaymentInTx(db: Db, actor: Actor, paymentId: string, reason: string) {
  await db.query(`UPDATE credit_entries SET voided_at = now(), voided_by = $2, void_reason = $3 WHERE payment_id = $1 AND voided_at IS NULL`, [paymentId, actor.id, reason]);
}

/**
 * Un abono del cliente a su deuda. En efectivo entra a la caja abierta como una entrada «Abono de crédito: …» (sin caja
 * abierta no se recibe en efectivo); por otro medio solo queda en su cuenta. No puede pasar de lo que debe.
 */
export async function addCreditPayment(actor: Actor, customerId: string, input: { amount: number; method: string; reference?: string | null }) {
  requirePermission(actor, 'cash.operate');
  if (!(CREDIT_PAY_METHODS as readonly string[]).includes(input.method)) throw new AppError('INVALID', 'Escoge cómo abonó.');
  const method = input.method as CreditPayMethod;
  const amount = pesos(input.amount, 'Valor del abono');
  const reference = input.reference?.trim() ? cleanText(input.reference, 'Referencia', 2, 60) : null;
  if (!isUuid(customerId)) throw new AppError('NOT_FOUND', 'No encontramos ese cliente.');
  return transaction(async (db) => {
    const c = (await db.query<{ name: string }>(`SELECT name FROM customers WHERE id = $1 AND business_id = $2 FOR UPDATE`, [customerId, actor.businessId])).rows[0];
    if (!c) throw new AppError('NOT_FOUND', 'No encontramos ese cliente.');
    const balance = Number(
      (
        await db.query<{ b: string }>(
          `SELECT COALESCE(sum(CASE WHEN kind = 'charge' THEN amount ELSE -amount END), 0) AS b FROM credit_entries WHERE customer_id = $1 AND voided_at IS NULL`,
          [customerId],
        )
      ).rows[0].b,
    );
    if (balance <= 0) throw new AppError('CONFLICT', `${c.name} no debe nada.`);
    if (amount > balance) throw new AppError('INVALID', `${c.name} debe ${money(balance)}: el abono no puede ser mayor.`);
    let movementId: string | null = null;
    if (method === 'cash') {
      const shift = (
        await db.query<{ id: string }>(
          `SELECT id FROM cash_shifts WHERE location_id = $1 AND business_id = $2 AND closed_at IS NULL AND staff_id IS NULL FOR UPDATE`,
          [actor.locationId, actor.businessId],
        )
      ).rows[0];
      if (!shift) throw new AppError('CONFLICT', 'Para recibir un abono en efectivo, abre la caja.');
      movementId = (
        await db.query<{ id: string }>(
          `INSERT INTO cash_movements (business_id, shift_id, kind, amount, reason, created_by) VALUES ($1, $2, 'in', $3, $4, $5) RETURNING id`,
          [actor.businessId, shift.id, amount, `Abono de crédito: ${c.name}`.slice(0, 200), actor.id],
        )
      ).rows[0].id;
    }
    const id = (
      await db.query<{ id: string }>(
        `INSERT INTO credit_entries (business_id, location_id, customer_id, kind, amount, method, reference, cash_movement_id, created_by)
         VALUES ($1, $2, $3, 'payment', $4, $5, $6, $7, $8) RETURNING id`,
        [actor.businessId, actor.locationId, customerId, amount, method, reference, movementId, actor.id],
      )
    ).rows[0].id;
    await audit(db, actor, {
      action: 'credit.payment',
      entity: 'customer',
      entityId: customerId,
      summary: `Recibió un abono de ${money(amount)} en ${PAY_LABEL[method]} de ${c.name} (queda debiendo ${money(balance - amount)})`,
    });
    return id;
  });
}

/**
 * Anula un abono mal anotado (dueño o administrador, con motivo). Si fue en efectivo, su entrada a la caja también se
 * anula; si esa caja ya se cerró, se corrige desde el cuadre del turno.
 */
export async function voidCreditPayment(actor: Actor, entryId: string, reason: string) {
  requirePermission(actor, 'cash.correct');
  const why = cleanText(reason, 'Motivo', 3, 300);
  if (!isUuid(entryId)) throw new AppError('NOT_FOUND', 'No encontramos ese abono.');
  await transaction(async (db) => {
    const e = (
      await db.query<{ customerId: string; amount: string; movementId: string | null; shiftClosed: boolean | null; name: string }>(
        `SELECT e.customer_id AS "customerId", e.amount, e.cash_movement_id AS "movementId", (sh.closed_at IS NOT NULL) AS "shiftClosed", c.name
           FROM credit_entries e JOIN customers c ON c.id = e.customer_id
           LEFT JOIN cash_movements m ON m.id = e.cash_movement_id LEFT JOIN cash_shifts sh ON sh.id = m.shift_id
          WHERE e.id = $1 AND e.business_id = $2 AND e.kind = 'payment' AND e.voided_at IS NULL FOR UPDATE OF e`,
        [entryId, actor.businessId],
      )
    ).rows[0];
    if (!e) throw new AppError('NOT_FOUND', 'No encontramos ese abono.');
    if (e.movementId && e.shiftClosed) throw new AppError('CONFLICT', 'Ese abono entró a una caja ya cerrada: corrígelo en el cuadre de ese turno.');
    if (e.movementId) await db.query(`UPDATE cash_movements SET voided_at = now() WHERE id = $1`, [e.movementId]);
    await db.query(`UPDATE credit_entries SET voided_at = now(), voided_by = $2, void_reason = $3 WHERE id = $1`, [entryId, actor.id, why]);
    await audit(db, actor, { action: 'credit.payment.void', entity: 'customer', entityId: e.customerId, summary: `Anuló un abono de ${money(Number(e.amount))} de ${e.name}`, reason: why });
  });
}

export type StatementLine = {
  id: string;
  kind: 'charge' | 'payment';
  amount: number;
  method: string | null;
  reference: string | null;
  note: string | null;
  createdBy: string;
  createdAt: Date;
  voided: boolean;
  voidReason: string | null;
  /** Saldo después de este movimiento (los anulados no cambian el saldo). */
  balance: number;
};

/** Extracto del cliente: cada venta a crédito y cada abono con el saldo que iba quedando, del más viejo al más nuevo. */
export async function customerStatement(actor: Actor, customerId: string): Promise<{ customer: Customer; lines: StatementLine[] } | null> {
  const customer = await getCustomer(actor, customerId);
  if (!customer) return null;
  const rows = await query<Omit<StatementLine, 'amount' | 'balance'> & { amount: string }>(
    `SELECT e.id, e.kind, e.amount, e.method, e.reference, e.note, s.name AS "createdBy", e.created_at AS "createdAt",
            (e.voided_at IS NOT NULL) AS voided, e.void_reason AS "voidReason"
       FROM credit_entries e JOIN staff s ON s.id = e.created_by
      WHERE e.customer_id = $1 AND e.business_id = $2 ORDER BY e.created_at, e.id`,
    [customerId, actor.businessId],
  );
  let balance = 0;
  const lines = rows.map((r) => {
    const amount = Number(r.amount);
    if (!r.voided) balance += r.kind === 'charge' ? amount : -amount;
    return { ...r, amount, balance };
  });
  return { customer, lines };
}
