import { requireStaff } from '@/lib/auth';
import { csvResponse } from '@/lib/csv';
import { inventoryCsv } from '@/lib/exports';
import { todayIn } from '@/lib/finance';
import { getLang } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';

/** Inventario → «Descargar inventario (Excel)»: lo que hay ahora en la sede (2 dic 2026). */
export async function GET() {
  const staff = await requireStaff('inventory.view');
  const lang = await getLang();
  const body = await inventoryCsv(staff, lang);
  return csvResponse(`${lang === 'en' ? 'inventory' : 'inventario'}-${staff.businessSlug}-${todayIn(staff.timezone)}.csv`, body);
}
