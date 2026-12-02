import Link from 'next/link';
import { requireStaff } from '@/lib/auth';
import { EXPENSE_LABEL, getStatement, listExpenses, todayIn } from '@/lib/finance';
import { formatCop } from '@/lib/format';
import { PERIODS, customRange, periodRange, shortDate } from '@/lib/periods';
import { DateRangeForm } from '@/components/date-range';
import { listLocations } from '@/lib/store';
import { ExpenseForm, ExpenseRow } from '@/components/finance-forms';
import { SalesByDay } from '@/components/sales-chart';
import { Alert, PageTitle, card, quietButton } from '@/components/ui';
import { getLang } from '@/lib/i18n/server';
import { makeT, tr } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

const METHOD: Record<string, string> = { cash: 'Efectivo', card: 'Datáfono', transfer: 'Transferencia', nequi: 'Nequi', breb: 'Bre-B' };

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ periodo?: string; desde?: string; hasta?: string; sede?: string }> }) {
  const staff = await requireStaff('finance.view');
  const sp = await searchParams;
  const lang = await getLang();
  const t = makeT(lang);
  const today = todayIn(staff.timezone);
  const picked = customRange(sp.desde, sp.hasta);
  const custom = Boolean(picked);
  const period = custom ? 'rango' : (sp.periodo ?? 'mes');
  const range = picked ?? periodRange(period, today);
  const isOwner = staff.role === 'owner';
  const locations = isOwner && staff.locationCount > 1 ? await listLocations(staff.businessId) : [];
  const sede = isOwner ? (sp.sede ?? (staff.locationCount > 1 ? 'all' : staff.locationId)) : staff.locationId;

  let error: string | null = null;
  let st: Awaited<ReturnType<typeof getStatement>> | null = null;
  let expenses: Awaited<ReturnType<typeof listExpenses>> = [];
  try {
    [st, expenses] = await Promise.all([getStatement(staff, { ...range, locationId: sede }, staff.timezone), listExpenses(staff, { ...range, locationId: sede })]);
  } catch (e) {
    error = e instanceof Error ? tr(lang, e.message) : t('No se pudo calcular.');
  }

  const qs = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ ...(sede && isOwner ? { sede } : {}), ...patch });
    return `/app/finanzas?${p.toString()}`;
  };

  return (
    <div className="space-y-6">
      <PageTitle title={t('Finanzas')} text={t('Lo que entró, lo que costó y lo que quedó. Las ventas no incluyen propinas (son del equipo).')} />

      <div className="flex flex-wrap items-center gap-1.5">
        {PERIODS.map((p) => (
          <Link
            key={p.key}
            href={qs({ periodo: p.key })}
            className={`rounded-full px-4 py-1.5 text-[14px] ${period === p.key ? 'bg-primary text-primary-foreground' : 'border border-white/[0.1] text-muted-foreground hover:text-foreground'}`}
          >
            {t(p.label)}
          </Link>
        ))}
        <DateRangeForm action="/app/finanzas" from={range.from} to={range.to} keep={isOwner && sede ? { sede } : {}} active={custom} t={t} />
      </div>
      {locations.length ? (
        <div className="flex flex-wrap gap-1.5">
          {[{ id: 'all', name: t('Todas las sedes') }, ...locations].map((l) => (
            <Link
              key={l.id}
              href={`/app/finanzas?${new URLSearchParams({ ...(custom ? { desde: range.from, hasta: range.to } : { periodo: period }), sede: l.id })}`}
              className={`rounded-full px-3.5 py-1 text-[13.5px] ${sede === l.id ? 'bg-white/[0.1] text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
            >
              {l.name}
            </Link>
          ))}
        </div>
      ) : null}

      {error ? <Alert>{error}</Alert> : null}

      {/* Descargas para Excel del periodo que se está viendo (2 dic 2026, pedido de Rigoberto). */}
      {!error ? (
        <div className="flex flex-wrap items-center gap-1.5 text-[14px]">
          <span className="text-muted-foreground">{t('Descargar para Excel:')}</span>
          {(
            [
              ['ventas', 'Ventas'],
              ['productos', 'Ventas por producto'],
              ['cajas', 'Cajas'],
              ['gastos', 'Gastos'],
            ] as const
          ).map(([tipo, label]) => (
            <a
              key={tipo}
              href={`/app/finanzas/csv?${new URLSearchParams({ tipo, desde: range.from, hasta: range.to, ...(isOwner && sede ? { sede } : {}) })}`}
              className={quietButton}
            >
              {t(label)}
            </a>
          ))}
        </div>
      ) : null}

      {st ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile label={t('Ventas')} value={formatCop(st.sales)} hint={t('{tables} mesas · {guests} personas', { tables: st.tables, guests: st.guests })} />
            <Tile
              label={t('Utilidad operativa')}
              value={formatCop(st.operatingProfit)}
              tone={st.operatingProfit < 0 ? 'bad' : 'good'}
              hint={st.sales ? t('{pct} % de las ventas', { pct: Math.round((st.operatingProfit / st.sales) * 100) }) : undefined}
            />
            <Tile label={t('Ticket promedio por mesa')} value={formatCop(st.averageTicket)} hint={st.guests ? t('{amount} por persona', { amount: formatCop(Math.round(st.sales / st.guests)) }) : undefined} />
            <Tile label={t('Propinas del equipo')} value={formatCop(st.tips)} />
          </div>

          <div className="grid gap-5 lg:grid-cols-[1.1fr_1fr]">
            <section className={card}>
              <h2 className="font-display text-[18px] font-bold">{t('Estado de resultados')}</h2>
              <p className="text-[13px] text-muted-foreground">
                {range.from === range.to ? shortDate(range.from, lang) : t('{from} a {to}', { from: shortDate(range.from, lang), to: shortDate(range.to, lang) })}
              </p>
              <dl className="mt-4 space-y-1.5 text-[14.5px]">
                <Line label={t('Ventas (cobrado)')} value={st.sales} strong />
                <Line label={t('Costo de lo vendido (recetas)')} value={-st.costOfSales} />
                <Line label={t('Utilidad bruta')} value={st.grossProfit} strong border />
                <Line label={t('Mermas')} value={-st.waste} />
                <Line label={t('Faltantes en conteos')} value={-st.inventoryShortage} />
                {st.inventorySurplus ? <Line label={t('Sobrantes en conteos')} value={st.inventorySurplus} /> : null}
                {st.expenses.map((e) => (
                  <Line key={e.category} label={t('Gasto: {category}', { category: t(EXPENSE_LABEL[e.category]) })} value={-e.amount} />
                ))}
                <Line label={t('Utilidad operativa')} value={st.operatingProfit} strong border />
              </dl>
              <p className="mt-4 text-[12.5px] text-muted-foreground">
                {t('Para informar: descuentos dados {discounts} · anulado en cuentas cerradas {voids}. El costo solo cuenta productos con receta.', {
                  discounts: formatCop(st.discounts),
                  voids: formatCop(st.voids),
                })}
              </p>
            </section>
            <section className={`${card} space-y-5`}>
              <div>
                <h2 className="font-display text-[18px] font-bold">{t('Ventas por día')}</h2>
                <SalesByDay days={st.byDay} from={range.from} to={range.to} lang={lang} />
              </div>
              <div>
                <h2 className="font-display text-[16px] font-bold">{t('Cómo pagaron')}</h2>
                <ul className="mt-2 space-y-1 text-[14px]">
                  {st.byMethod.length === 0 ? <li className="text-muted-foreground">{t('Sin pagos.')}</li> : null}
                  {st.byMethod.map((m) => (
                    <li key={m.method} className="flex justify-between">
                      <span className="text-muted-foreground">{METHOD[m.method] ? t(METHOD[m.method]) : m.method}</span>
                      {formatCop(m.amount)}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h2 className="font-display text-[16px] font-bold">{t('Lo más vendido')}</h2>
                <ol className="mt-2 space-y-1 text-[14px]">
                  {st.topProducts.length === 0 ? <li className="text-muted-foreground">{t('Sin ventas.')}</li> : null}
                  {st.topProducts.map((p, i) => (
                    <li key={p.name} className="flex justify-between gap-3">
                      <span>
                        {i + 1}. {p.name}
                      </span>
                      <span className="text-muted-foreground">
                        {p.quantity} · {formatCop(p.total)}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            </section>
          </div>
        </>
      ) : null}

      <section className={card}>
        <h2 className="font-display text-[18px] font-bold">{t('Registrar un gasto')}</h2>
        <p className="mt-1 text-[14px] text-muted-foreground">{t('Queda en la sede {location}. Si lo pagas con la plata de la caja, sale de la caja abierta.', { location: staff.locationName })}</p>
        <div className="mt-4">
          <ExpenseForm today={today} />
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-[19px] font-bold">{t('Gastos del periodo')}</h2>
        {expenses.length === 0 ? (
          <p className="text-[14px] text-muted-foreground">{t('No hay gastos en este periodo.')}</p>
        ) : (
          <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-[22px] border border-white/[0.08] bg-card">
            {expenses.map((e) => (
              <ExpenseRow key={e.id} expense={{ ...e, categoryLabel: t(EXPENSE_LABEL[e.category]) }} showLocation={isOwner && sede === 'all'} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Tile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className={`rounded-[22px] border bg-card p-4 ${tone === 'bad' ? 'border-destructive/50' : tone === 'good' ? 'border-success/40' : 'border-white/[0.08]'}`}>
      <p className="text-[13px] text-muted-foreground">{label}</p>
      <p className="mt-1 font-display text-[22px] font-bold">{value}</p>
      {hint ? <p className="mt-0.5 text-[12.5px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function Line({ label, value, strong, border }: { label: string; value: number; strong?: boolean; border?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${border ? 'border-t border-white/[0.08] pt-1.5' : ''} ${strong ? 'font-semibold' : ''}`}>
      <dt className={strong ? '' : 'text-muted-foreground'}>{label}</dt>
      <dd className={value < 0 && strong ? 'text-[#ffb4b5]' : ''}>{formatCop(value)}</dd>
    </div>
  );
}
