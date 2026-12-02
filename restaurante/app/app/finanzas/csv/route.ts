import { requireStaff } from '@/lib/auth';
import { csvResponse } from '@/lib/csv';
import { EXPORTS, financeCsv, type ExportKind } from '@/lib/exports';
import { tr } from '@/lib/i18n';
import { getLang } from '@/lib/i18n/server';
import { AppError } from '@/lib/store';

export const dynamic = 'force-dynamic';

const NAMES: Record<ExportKind, [string, string]> = { ventas: ['ventas', 'sales'], productos: ['ventas-por-producto', 'sales-by-product'], cajas: ['cajas', 'cash-shifts'], gastos: ['gastos', 'expenses'] };

/** Finanzas → descargas para Excel del periodo: ventas, ventas por producto, cajas y gastos (2 dic 2026). */
export async function GET(request: Request) {
  const staff = await requireStaff('finance.view');
  const lang = await getLang();
  const url = new URL(request.url);
  const kind = url.searchParams.get('tipo') ?? '';
  const from = url.searchParams.get('desde') ?? '';
  const to = url.searchParams.get('hasta') ?? '';
  if (!(EXPORTS as readonly string[]).includes(kind)) return new Response(tr(lang, 'Escoge qué descargar.'), { status: 400 });
  try {
    const body = await financeCsv(staff, kind, { from, to, locationId: url.searchParams.get('sede') }, staff.timezone, lang);
    const name = NAMES[kind as ExportKind][lang === 'en' ? 1 : 0];
    return csvResponse(`${name}-${staff.businessSlug}-${from}${from === to ? '' : `-${to}`}.csv`, body);
  } catch (error) {
    if (error instanceof AppError) return new Response(tr(lang, error.message), { status: 400 });
    throw error;
  }
}
