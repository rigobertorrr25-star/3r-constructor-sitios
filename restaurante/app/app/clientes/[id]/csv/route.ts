import { requireStaff } from '@/lib/auth';
import { customerStatement } from '@/lib/customers';
import { csvDateTime, csvResponse, toCsv } from '@/lib/csv';
import { tr } from '@/lib/i18n';
import { getLang } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';

const PAY_LABEL: Record<string, string> = { cash: 'Efectivo', card: 'Datáfono', transfer: 'Transferencia', nequi: 'Nequi', breb: 'Bre-B' };

/** Extracto de un cliente para Excel: cargos, abonos y saldo (2 dic 2026). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff('customers.view');
  const lang = await getLang();
  const { id } = await params;
  const data = await customerStatement(staff, id);
  if (!data) return new Response('No encontrado', { status: 404 });
  const body = toCsv(
    ['Fecha', 'Concepto', 'Medio', 'Referencia', 'Cargo', 'Abono', 'Saldo', 'Registró', 'Anulado'],
    data.lines.map((l) => [
      csvDateTime(l.createdAt, staff.timezone),
      l.kind === 'charge' ? `${tr(lang, 'Venta a crédito')} ${l.note ?? ''}`.trim() : tr(lang, 'Abono'),
      l.method ? tr(lang, PAY_LABEL[l.method] ?? l.method) : '',
      l.reference,
      l.kind === 'charge' ? l.amount : '',
      l.kind === 'payment' ? l.amount : '',
      l.balance,
      l.createdBy,
      l.voided ? l.voidReason ?? tr(lang, 'Sí') : '',
    ]),
    lang,
  );
  return csvResponse(`${lang === 'en' ? 'statement' : 'extracto'}-${data.customer.name}.csv`, body);
}
