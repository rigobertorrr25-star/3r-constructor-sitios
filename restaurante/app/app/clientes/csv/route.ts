import { requireStaff } from '@/lib/auth';
import { listCustomers } from '@/lib/customers';
import { csvResponse, toCsv } from '@/lib/csv';
import { getLang } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';

/** La cartera para Excel: cada cliente con crédito, su cupo, lo que debe y lo que le queda (2 dic 2026). */
export async function GET() {
  const staff = await requireStaff('customers.view');
  const lang = await getLang();
  const customers = await listCustomers(staff, { withCredit: true });
  const body = toCsv(
    ['Cliente', 'Teléfono', 'Documento', 'Cupo', 'Debe', 'Disponible', 'Nota'],
    customers.map((c) => [c.name, c.phone, c.document, c.creditLimit, c.balance, c.available, c.notes]),
    lang,
  );
  return csvResponse(`${lang === 'en' ? 'receivables' : 'cartera'}-${staff.businessSlug}.csv`, body);
}
