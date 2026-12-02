// Descargas para Excel de un periodo (2 dic 2026, pedido de Rigoberto): ventas (cada cobro), ventas por producto,
// cajas (cada turno) y gastos, desde Finanzas; y el inventario, desde Inventario. Mismo alcance que Finanzas: el dueño
// una sede o todas; el administrador, la suya.
import { netAmountSql } from './drawer-sql';
import { csvDateTime, toCsv, type CsvValue } from './csv';
import { query } from './db';
import { EXPENSE_KIND_LABEL, EXPENSE_LABEL, PAID_FROM_LABEL, listExpenses } from './finance';
import { tr, type Lang } from './i18n';
import { AREA_LABEL, listItems } from './inventory';
import { can } from './permissions';
import { AppError, isUuid, requirePermission, type Actor } from './store';

export const EXPORTS = ['ventas', 'productos', 'cajas', 'gastos'] as const;
export type ExportKind = (typeof EXPORTS)[number];

const METHOD_LABEL: Record<string, string> = { cash: 'Efectivo', card: 'Datáfono', transfer: 'Transferencia', nequi: 'Nequi', breb: 'Bre-B', credit: 'Crédito' };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function scopeOf(actor: Actor, locationId: string | null | undefined) {
  if (actor.role !== 'owner') return actor.locationId;
  if (locationId === 'all' || locationId === null) return null;
  return locationId && isUuid(locationId) ? locationId : actor.locationId;
}

function checkRange(from: string, to: string) {
  if (!DATE.test(from) || !DATE.test(to) || from > to) throw new AppError('INVALID', 'Fechas no válidas.');
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > 400) throw new AppError('INVALID', 'Elige un periodo de máximo un año.');
}

type Range = { from: string; to: string; locationId?: string | null };

/** Cada cobro del periodo (sin los reversados): una fila por pago. */
async function salesCsv(actor: Actor, range: Range, timeZone: string, lang: Lang) {
  const rows = await query<{
    createdAt: Date; location: string; target: string | null; method: string; sale: string; tip: string; reference: string | null; customer: string | null; createdBy: string;
  }>(
    `SELECT p.created_at AS "createdAt", l.name AS location,
            COALESCE('Mesa ' || t.number, 'Cita: ' || sv.name) AS target, p.method, ${netAmountSql('p.')} AS sale, p.tip,
            p.reference, cu.name AS customer, s.name AS "createdBy"
       FROM payments p JOIN locations l ON l.id = p.location_id JOIN staff s ON s.id = p.created_by
       LEFT JOIN table_sessions ts ON ts.id = p.session_id LEFT JOIN dining_tables t ON t.id = ts.table_id
       LEFT JOIN appointments a ON a.id = p.appointment_id LEFT JOIN services sv ON sv.id = a.service_id
       LEFT JOIN customers cu ON cu.id = p.customer_id
      WHERE p.business_id = $1 AND p.reversed_at IS NULL
        AND p.created_at >= ($2::date)::timestamp AT TIME ZONE $4 AND p.created_at < ($3::date + 1)::timestamp AT TIME ZONE $4
        AND ($5::uuid IS NULL OR p.location_id = $5)
      ORDER BY p.created_at`,
    [actor.businessId, range.from, range.to, timeZone, scopeOf(actor, range.locationId)],
  );
  return toCsv(
    ['Fecha', 'Sede', 'Mesa o cita', 'Medio', 'Venta', 'Propina', 'Total cobrado', 'Cliente (crédito)', 'Referencia', 'Cobró'],
    rows.map((r): CsvValue[] => [
      csvDateTime(r.createdAt, timeZone),
      r.location,
      r.target,
      tr(lang, METHOD_LABEL[r.method] ?? r.method),
      Number(r.sale),
      Number(r.tip),
      Number(r.sale) + Number(r.tip),
      r.customer,
      r.reference,
      r.createdBy,
    ]),
    lang,
  );
}

/** Lo vendido por producto en las cuentas cerradas del periodo (sin lo anulado, antes de descuentos). */
async function productsCsv(actor: Actor, range: Range, timeZone: string, lang: Lang) {
  const rows = await query<{ category: string | null; name: string; quantity: string; total: string }>(
    `SELECT c.name AS category, i.name, sum(i.quantity) AS quantity, sum(i.quantity * i.unit_price) AS total
       FROM order_items i JOIN table_sessions ts ON ts.id = i.session_id
       LEFT JOIN menu_products mp ON mp.id = i.product_id LEFT JOIN menu_categories c ON c.id = mp.category_id
      WHERE ts.business_id = $1 AND ts.status = 'closed' AND i.voided_at IS NULL
        AND ts.closed_at >= ($2::date)::timestamp AT TIME ZONE $4 AND ts.closed_at < ($3::date + 1)::timestamp AT TIME ZONE $4
        AND ($5::uuid IS NULL OR ts.location_id = $5)
      GROUP BY c.name, i.name ORDER BY c.name NULLS LAST, sum(i.quantity * i.unit_price) DESC`,
    [actor.businessId, range.from, range.to, timeZone, scopeOf(actor, range.locationId)],
  );
  return toCsv(
    ['Categoría', 'Producto', 'Cantidad', 'Total'],
    rows.map((r): CsvValue[] => [r.category, r.name, Number(r.quantity), Number(r.total)]),
    lang,
  );
}

/** Cada turno de caja abierto en el periodo, con lo cobrado por medio, la propina, entradas, salidas y el cuadre. */
async function shiftsCsv(actor: Actor, range: Range, timeZone: string, lang: Lang) {
  const methods = Object.keys(METHOD_LABEL);
  const rows = await query<Record<string, string | Date | null>>(
    `SELECT c.opened_at AS "openedAt", c.closed_at AS "closedAt", l.name AS location, o.name AS "openedBy", x.name AS "closedBy", w.name AS waiter,
            c.opening_amount AS opening, c.expected_cash AS expected, c.counted_cash AS counted,
            ${methods.map((m) => `COALESCE((SELECT sum(${netAmountSql()}) FROM payments p WHERE p.shift_id = c.id AND p.reversed_at IS NULL AND p.method = '${m}'), 0) AS "m_${m}"`).join(',\n            ')},
            COALESCE((SELECT sum(tip) FROM payments p WHERE p.shift_id = c.id AND p.reversed_at IS NULL), 0) AS tips,
            COALESCE((SELECT sum(amount) FROM cash_movements m WHERE m.shift_id = c.id AND m.voided_at IS NULL AND m.kind = 'in'), 0) AS "movIn",
            COALESCE((SELECT sum(amount) FROM cash_movements m WHERE m.shift_id = c.id AND m.voided_at IS NULL AND m.kind = 'out'), 0) AS "movOut"
       FROM cash_shifts c JOIN locations l ON l.id = c.location_id JOIN staff o ON o.id = c.opened_by
       LEFT JOIN staff x ON x.id = c.closed_by LEFT JOIN staff w ON w.id = c.staff_id
      WHERE c.business_id = $1
        AND c.opened_at >= ($2::date)::timestamp AT TIME ZONE $4 AND c.opened_at < ($3::date + 1)::timestamp AT TIME ZONE $4
        AND ($5::uuid IS NULL OR c.location_id = $5)
      ORDER BY c.opened_at`,
    [actor.businessId, range.from, range.to, timeZone, scopeOf(actor, range.locationId)],
  );
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return toCsv(
    [
      'Abrió',
      'Cerró',
      'Sede',
      'Caja de',
      'Quién abrió',
      'Quién cerró',
      'Base',
      ...methods.map((m) => METHOD_LABEL[m]),
      'Venta',
      'Propina',
      'Entradas',
      'Salidas',
      'Esperado',
      'Contado',
      'Diferencia',
    ],
    rows.map((r): CsvValue[] => {
      const sale = methods.reduce((s, m) => s + Number(r[`m_${m}`]), 0);
      const expected = n(r.expected);
      const counted = n(r.counted);
      return [
        csvDateTime(r.openedAt as Date, timeZone),
        r.closedAt ? csvDateTime(r.closedAt as Date, timeZone) : tr(lang, 'Sigue abierta'),
        r.location as string,
        (r.waiter as string | null) ?? tr(lang, 'Caja'),
        r.openedBy as string,
        r.closedBy as string | null,
        n(r.opening),
        ...methods.map((m) => n(r[`m_${m}`])),
        sale,
        n(r.tips),
        n(r.movIn),
        n(r.movOut),
        expected,
        counted,
        expected !== null && counted !== null ? counted - expected : null,
      ];
    }),
    lang,
  );
}

async function expensesCsv(actor: Actor, range: Range, lang: Lang) {
  const expenses = await listExpenses(actor, range);
  return toCsv(
    ['Fecha', 'Sede', 'Tipo', 'Categoría', 'Descripción', 'Proveedor', 'N.º de factura', 'Valor', 'Pagado de', 'Vence', 'Registró', 'Anulado'],
    expenses.map((e): CsvValue[] => [
      e.spentOn,
      e.locationName,
      tr(lang, EXPENSE_KIND_LABEL[e.kind]),
      tr(lang, EXPENSE_LABEL[e.category]),
      e.description,
      e.supplier,
      e.invoiceNumber,
      e.amount,
      e.paidFrom ? tr(lang, PAID_FROM_LABEL[e.paidFrom]) : tr(lang, 'Por pagar'),
      e.dueOn,
      e.createdBy,
      e.voided ? (e.voidReason ?? tr(lang, 'Sí')) : '',
    ]),
    lang,
  );
}

/** Un CSV de Finanzas para el periodo. */
export async function financeCsv(actor: Actor, kind: string, range: Range, timeZone: string, lang: Lang): Promise<string> {
  requirePermission(actor, 'finance.view');
  checkRange(range.from, range.to);
  if (kind === 'ventas') return salesCsv(actor, range, timeZone, lang);
  if (kind === 'productos') return productsCsv(actor, range, timeZone, lang);
  if (kind === 'cajas') return shiftsCsv(actor, range, timeZone, lang);
  if (kind === 'gastos') return expensesCsv(actor, range, lang);
  throw new AppError('INVALID', 'Escoge qué descargar.');
}

const UNIT_SHORT: Record<string, string> = { g: 'g', ml: 'ml', und: 'und' };

/** El inventario de la sede para Excel: existencia, mínimo y, para dueño y administrador, costo y valor. */
export async function inventoryCsv(actor: Actor, lang: Lang) {
  const items = (await listItems(actor)).filter((i) => i.isActive);
  const costs = can(actor.role, 'inventory.manage');
  return toCsv(
    ['Insumo', 'Área', 'Unidad', 'Existencia', 'Mínimo', 'Por comprar', ...(costs ? ['Costo por unidad', 'Vale lo que hay'] : [])],
    items.map((i): CsvValue[] => [
      i.name,
      tr(lang, AREA_LABEL[i.area]),
      UNIT_SHORT[i.unit] ?? i.unit,
      Math.round(i.stock * 1000) / 1000,
      Math.round(i.minStock * 1000) / 1000,
      i.stock < i.minStock ? Math.round((i.minStock - i.stock) * 1000) / 1000 : 0,
      ...(costs ? [Math.round(i.unitCost * 100) / 100, Math.round(Math.max(0, i.stock) * i.unitCost)] : []),
    ]),
    lang,
  );
}
