import Link from 'next/link';
import { Suspense } from 'react';
import { BriefCard, BriefSkeleton } from '@/components/brief-card';
import { requireStaff } from '@/lib/auth';
import { getDashboard, isValidScope, type Level } from '@/lib/dashboard';
import { workMode } from '@/lib/cash';
import { todayIn } from '@/lib/finance';
import { formatCop } from '@/lib/format';
import { customRange, periodRange, shortDate } from '@/lib/periods';
import { DateRangeForm } from '@/components/date-range';
import { listLocations } from '@/lib/store';
import { formatQuantity, type Unit } from '@/lib/units';
import { expiringLots } from '@/lib/lots';
import { AutoRefresh } from '@/components/auto-refresh';
import { PageTitle, card } from '@/components/ui';
import { getLang } from '@/lib/i18n/server';
import { makeT, tr } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

const PERIODS = [
  { key: 'hoy', label: 'Hoy' },
  { key: 'ayer', label: 'Ayer' },
  { key: '7d', label: 'Últimos 7 días' },
  { key: 'mes', label: 'Este mes' },
];

// Estado: color + ícono + palabra (nunca solo el color).
const LEVEL: Record<Level, { label: string; icon: string; cls: string }> = {
  ok: { label: 'Normal', icon: '✓', cls: 'bg-success/15 text-success' },
  watch: { label: 'Revisar', icon: '!', cls: 'bg-warning/15 text-warning' },
  alert: { label: 'Alerta', icon: '▲', cls: 'bg-destructive/15 text-[#ffb4b5]' },
};

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ periodo?: string; sede?: string; desde?: string; hasta?: string }> }) {
  const staff = await requireStaff('finance.view');
  const sp = await searchParams;
  const lang = await getLang();
  const t = makeT(lang);
  // «Desde / Hasta» (3 nov 2026): si se escogieron las dos fechas, mandan sobre los botones de periodo.
  const picked = customRange(sp.desde, sp.hasta);
  const period = picked ? 'rango' : PERIODS.some((p) => p.key === sp.periodo) ? sp.periodo! : 'hoy';
  const today = todayIn(staff.timezone);
  const range = picked ?? periodRange(period, today);
  const isOwner = staff.role === 'owner';
  const locations = isOwner && staff.locationCount > 1 ? await listLocations(staff.businessId, { activeOnly: true }) : [];
  const sede = isOwner && isValidScope(sp.sede) ? (sp.sede ?? (staff.locationCount > 1 ? 'all' : staff.locationId)) : staff.locationId;
  const [d, mode, expiring] = await Promise.all([getDashboard(staff, { ...range, locationId: sede }, staff.timezone), workMode(staff.businessId), expiringLots(staff)]);
  const st = d.statement;
  // Solo la propina que se cobró (5 nov 2026, Rigoberto: «solo pongamos lo que se cobró», no el % calculado).
  const tips = st.tips;
  // Días del periodo, para el promedio de propina por día.
  const days = Math.round((Date.parse(range.to) - Date.parse(range.from)) / 86_400_000) + 1;
  const scoreLevel: Level = d.score >= 85 ? 'ok' : d.score >= 60 ? 'watch' : 'alert';
  const link = (patch: Record<string, string>) =>
    `/app/tablero?${new URLSearchParams({ ...('periodo' in patch ? {} : picked ? { desde: range.from, hasta: range.to } : { periodo: period }), ...(isOwner && sede ? { sede } : {}), ...patch })}`;
  const rangeLabel = picked ? (range.from === range.to ? shortDate(range.from, lang) : t('{from} a {to}', { from: shortDate(range.from, lang), to: shortDate(range.to, lang) })) : null;
  const dateLabel = new Date(`${today}T12:00:00Z`).toLocaleDateString(lang === 'en' ? 'en-US' : 'es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

  return (
    <div className="space-y-6">
      <AutoRefresh everyMs={60_000} />
      <PageTitle
        title={t('Control total')}
        text={`${rangeLabel ?? `${dateLabel.charAt(0).toUpperCase()}${dateLabel.slice(1)}`} · ${sede === 'all' ? t('Todas las sedes') : (locations.find((l) => l.id === sede)?.name ?? staff.locationName)}`}
      />
      <div className="flex flex-wrap gap-1.5">
        {PERIODS.map((p) => (
          <Link key={p.key} href={link({ periodo: p.key })} className={`rounded-full px-4 py-1.5 text-[14px] ${period === p.key ? 'bg-primary text-primary-foreground' : 'border border-white/[0.1] text-muted-foreground hover:text-foreground'}`}>
            {t(p.label)}
          </Link>
        ))}
        {locations.length
          ? [{ id: 'all', name: t('Todas las sedes') }, ...locations].map((l) => (
              <Link key={l.id} href={link({ sede: l.id })} className={`rounded-full px-3.5 py-1.5 text-[13.5px] ${sede === l.id ? 'bg-white/[0.1] text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
                {l.name}
              </Link>
            ))
          : null}
      </div>
      <DateRangeForm action="/app/tablero" from={range.from} to={range.to} keep={isOwner && sede ? { sede } : {}} active={Boolean(picked)} t={t} />

      {range.from === range.to ? (
        <Suspense fallback={<BriefSkeleton lang={lang} />}>
          <BriefCard staff={staff} day={range.from} scope={sede} lang={lang} />
        </Suspense>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Kpi label={t('Ventas')} value={formatCop(st.sales)} hint={t('{n} mesas cobradas · ticket {amount}', { n: st.tables, amount: formatCop(st.averageTicket) })} accent="#5ee0a0" />
        <Kpi
          label={t('Propinas')}
          value={formatCop(tips)}
          hint={[
            t('Cobrada'),
            days > 1 ? t('{amount} por día', { amount: formatCop(Math.round(tips / days)) }) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
          accent="#ffc861"
        />
        <Kpi
          label={t('Gastos')}
          value={formatCop(st.expensesTotal)}
          hint={st.sales ? t('{pct} % de las ventas', { pct: Math.round((st.expensesTotal / st.sales) * 100) }) : t('Facturas y gastos anotados')}
          accent="#ff8a65"
        />
        <Kpi
          label={t('Costo de productos')}
          value={formatCop(st.costOfSales)}
          hint={st.sales ? t('{pct} % de las ventas', { pct: Math.round((st.costOfSales / st.sales) * 100) }) : t('Según las recetas')}
          accent="#ff86db"
        />
        <Kpi label={t('Utilidad operativa')} value={formatCop(st.operatingProfit)} hint={t('Después de mermas, faltantes y gastos')} accent="#8a9bff" />
        <Kpi
          label={t('Caja esperada')}
          value={d.expectedCash === null ? t('Cerrada') : formatCop(d.expectedCash)}
          hint={
            d.openTables === 1
              ? t('1 mesa abierta · {amount} por cobrar', { amount: formatCop(d.openTablesValue) })
              : t('{n} mesas abiertas · {amount} por cobrar', { n: d.openTables, amount: formatCop(d.openTablesValue) })
          }
          accent="#d6b0ff"
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.25fr_1fr]">
        <section className={card}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-[19px] font-bold">{t('Radar de fugas')}</h2>
            <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[14px] font-semibold ${LEVEL[scoreLevel].cls}`}>
              <span aria-hidden="true">{LEVEL[scoreLevel].icon}</span> {t('Índice {score}/100', { score: d.score })}
            </span>
          </div>
          <p className="mt-1 text-[13px] text-muted-foreground">{t('Empieza en 100 y baja con cada señal de posible pérdida de plata o de mercancía.')}</p>
          <ul className="mt-4 divide-y divide-white/[0.06]">
            {d.signals.map((s) => {
              const lv = LEVEL[s.level];
              const body = (
                <div className={`flex items-start justify-between gap-3 rounded-xl px-2 py-2.5 ${s.level === 'alert' ? 'bg-destructive/[0.06]' : ''}`}>
                  <span className="min-w-0">
                    <span className="block text-[14.5px] font-medium">{tr(lang, s.title)}</span>
                    <span className="block text-[12.5px] text-muted-foreground">{tr(lang, s.detail)}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-[14px] font-semibold">{tr(lang, s.value)}</span>
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${lv.cls}`}>
                      <span aria-hidden="true">{lv.icon}</span> {t(lv.label)}
                    </span>
                  </span>
                </div>
              );
              return (
                <li key={s.key}>
                  {s.link ? (
                    <Link href={s.link} className="block transition hover:bg-white/[0.02]">
                      {body}
                    </Link>
                  ) : (
                    body
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <div className="space-y-5">
          <section className={card}>
            <h2 className="font-display text-[18px] font-bold">{t('Lo más vendido')}</h2>
            <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              {d.topByStation.map((top) => (
                <div key={top.station}>
                  <h3 className="text-[12.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{t(top.station === 'kitchen' ? 'Cocina' : 'Barra')}</h3>
                  {top.items.length === 0 ? <p className="mt-1 text-[14px] text-muted-foreground">{t('Nada todavía.')}</p> : null}
                  <ol className="mt-1.5 space-y-1 text-[14px]">
                    {top.items.map((i, n) => (
                      <li key={i.name} className="flex justify-between gap-3">
                        <span>
                          {n + 1}. {i.name}
                        </span>
                        <span className="font-semibold">{i.quantity}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
          </section>
          {/* Sin tiempos cuando cocina y barra no marcan sus comandas (Sedes → Forma de trabajo). */}
          {d.prep.length ? (
            <section className={card}>
              <h2 className="font-display text-[18px] font-bold">{t('Tiempos de preparación')}</h2>
              <ul className="mt-3 space-y-1.5 text-[14px]">
                {d.prep.map((p) => (
                  <li key={p.station} className="flex justify-between">
                    <span className="text-muted-foreground">{t(p.station === 'kitchen' ? 'Cocina' : 'Barra')}</span>
                    <span>{p.avgMinutes === null ? '—' : t('{min} min promedio · {n} comandas', { min: p.avgMinutes, n: p.tickets })}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {expiring.length ? (
            // Lotes que se vencen pronto en la sede (2 dic 2026).
            <section className={`${card} border-warning/40`}>
              <h2 className="font-display text-[18px] font-bold">{t('Se vence pronto')}</h2>
              <ul className="mt-3 space-y-1 text-[14px]">
                {expiring.slice(0, 8).map((l) => (
                  <li key={l.id} className="flex justify-between gap-3">
                    <span>{l.itemName}</span>
                    <span className={l.daysLeft < 0 ? 'text-[#ffb4b5]' : 'text-warning'}>
                      {l.daysLeft < 0 ? t('vencido') : l.daysLeft === 0 ? t('hoy') : l.daysLeft === 1 ? t('mañana') : t('en {n} días', { n: l.daysLeft })} · {tr(lang, formatQuantity(l.remaining, l.unit, l.bottleSize))}
                    </span>
                  </li>
                ))}
              </ul>
              <Link href="/app/inventario" className="mt-2 inline-block text-[13.5px] text-primary hover:underline">
                {t('Ver en Inventario')}
              </Link>
            </section>
          ) : null}
          {d.lowStock.length ? (
            <section className={`${card} border-warning/40`}>
              <h2 className="font-display text-[18px] font-bold">{t('Por comprar')}</h2>
              <ul className="mt-3 space-y-1 text-[14px]">
                {d.lowStock.map((l) => (
                  <li key={l.name} className="flex justify-between gap-3">
                    <span>{l.name}</span>
                    <span className="text-warning">
                      {t('{stock} de {min}', { stock: formatQuantity(l.stock, l.unit as Unit), min: formatQuantity(l.minStock, l.unit as Unit) })}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Kpi({ label, value, hint, accent, className = '' }: { label: string; value: string; hint?: string; accent: string; className?: string }) {
  return (
    <div className={`rounded-[22px] border border-white/[0.08] bg-card p-4 ${className}`} style={{ boxShadow: `inset 3px 0 0 ${accent}` }}>
      <p className="text-[13px] text-muted-foreground">{label}</p>
      <p className="mt-1 whitespace-nowrap font-display text-[19px] font-bold sm:text-[23px]">{value}</p>
      {hint ? <p className="mt-0.5 text-[12.5px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
