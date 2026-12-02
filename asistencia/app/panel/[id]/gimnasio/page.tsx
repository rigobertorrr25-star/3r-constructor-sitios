import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { BarChart3, CalendarClock, ClipboardList, CreditCard, Dumbbell, DoorOpen, LayoutGrid, Search, Users, Wallet, type LucideIcon } from 'lucide-react';
import { setGymModeAction, deleteRoutineAction } from '@/app/gym-actions';
import { AutoRefresh } from '@/components/auto-refresh';
import { ConfirmButton, CopyButton, MemberForm, PlanForm, RoutineForm } from '@/components/gym-forms';
import { MemberPhoto, StatusBadge, balanceLine, methodKey, stateLine } from '@/components/gym-ui';
import { card, darkButton, glassDark, quietButton } from '@/components/ui';
import { canManageGym, requireViewer } from '@/lib/auth';
import { PAY_METHODS, canEnter, formatCop, whatsappNumber, type MembershipStatus } from '@/lib/gym';
import { getGymBusiness, listCheckIns, listMembers, listPayments, listPlans, listRoutines, type GymMemberSummary } from '@/lib/gym-store';
import { t, type Lang } from '@/lib/i18n';
import { getLang } from '@/lib/lang';
import { addDays, bogotaDay, formatClock, formatDay, formatShortDay, isDay } from '@/lib/report';

export async function generateMetadata(): Promise<Metadata> {
  const lang = await getLang();
  return { title: `${t(lang, 'gymTitle')} — ${t(lang, 'appName')}` };
}

const TABS = ['resumen', 'socios', 'planes', 'pagos', 'entradas', 'rutinas', 'recepcion'] as const;
type Tab = (typeof TABS)[number];
const ICONS: Record<Tab, LucideIcon> = {
  resumen: LayoutGrid,
  socios: Users,
  planes: ClipboardList,
  pagos: Wallet,
  entradas: DoorOpen,
  rutinas: Dumbbell,
  recepcion: CalendarClock,
};
const LABELS = {
  resumen: 'gymTabSummary',
  socios: 'gymTabMembers',
  planes: 'gymTabPlans',
  pagos: 'gymTabPayments',
  entradas: 'gymTabCheckIns',
  rutinas: 'gymTabRoutines',
  recepcion: 'gymTabReception',
} as const;

const sectionTitle = 'font-display text-[22px] font-semibold text-foreground';
const subCard = 'rounded-3xl border border-white/70 bg-white/45 p-4 sm:p-5';
const th = 'px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-wide text-muted-foreground';
const td = 'px-4 py-3 text-[14px] text-foreground';
const dateInput =
  'rounded-2xl border border-white/70 bg-white/70 px-3 py-2 text-[14px] text-foreground [color-scheme:light] focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-[var(--ring)]';

function Stat({ icon: Icon, label, value, tone = 'default', href }: { icon: LucideIcon; label: string; value: string; tone?: 'default' | 'warning' | 'danger' | 'ok'; href?: string }) {
  const color = tone === 'warning' ? 'text-warning' : tone === 'danger' ? 'text-destructive' : tone === 'ok' ? 'text-success' : 'text-foreground';
  const body = (
    <>
      <span className="flex size-9 items-center justify-center rounded-full bg-white/80 text-foreground shadow-sm">
        <Icon className="size-[18px]" aria-hidden="true" />
      </span>
      <p className={`mt-4 font-display text-[22px] leading-none font-bold whitespace-nowrap tabular-nums sm:text-[26px] ${color}`}>{value}</p>
      <p className="mt-2 text-[13px] font-medium text-foreground/75">{label}</p>
    </>
  );
  return href ? (
    <Link href={href} className={`${card} lift block !p-5`}>
      {body}
    </Link>
  ) : (
    <div className={`${card} lift !p-5`}>{body}</div>
  );
}

/** Enlace de WhatsApp con el recordatorio ya escrito. */
function reminderHref(member: GymMemberSummary, gymName: string, lang: Lang): string | null {
  const phone = whatsappNumber(member.phone);
  if (!phone) return null;
  const firstName = member.name.split(' ')[0];
  const date = member.state.until ? formatShortDay(member.state.until, lang) : '';
  const key = member.state.status === 'expired' ? 'gymWhatsappExpired' : 'gymWhatsappExpiring';
  return `https://wa.me/${phone}?text=${encodeURIComponent(t(lang, key, { name: firstName, gym: gymName, date }))}`;
}

export default async function GymPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ vista?: string; q?: string; estado?: string; desde?: string; hasta?: string; dia?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const viewer = await requireViewer();
  const business = await getGymBusiness(id);
  if (!business) notFound();
  if (!canManageGym(viewer, business.id)) redirect(viewer.role === 'manager' ? `/panel/${viewer.businessId}` : '/panel');
  const lang = await getLang();
  const isAdmin = viewer.role === 'admin';

  // Modo gimnasio apagado: solo el administrador lo puede encender.
  if (!business.gymMode) {
    if (!isAdmin) notFound();
    return (
      <section className={`${card} mx-auto max-w-2xl`}>
        <Link href={`/panel/${id}`} className="text-[13px] text-foreground/70 hover:text-foreground">
          ← {business.name}
        </Link>
        <h1 className="mt-3 font-display text-[28px] font-bold tracking-tight text-foreground">{t(lang, 'gymTitle')}</h1>
        <p className="mt-2 text-[15px] text-muted-foreground">{t(lang, 'gymOffIntro')}</p>
        <ul className="mt-4 list-disc space-y-1 pl-5 text-[14.5px] text-foreground/85">
          <li>{t(lang, 'gymFeature1')}</li>
          <li>{t(lang, 'gymFeature2')}</li>
          <li>{t(lang, 'gymFeature3')}</li>
          <li>{t(lang, 'gymFeature4')}</li>
          <li>{t(lang, 'gymFeature5')}</li>
        </ul>
        <form action={setGymModeAction} className="mt-6">
          <input type="hidden" name="businessId" value={business.id} />
          <input type="hidden" name="on" value="1" />
          <button type="submit" className={darkButton}>
            <Dumbbell className="size-4" aria-hidden="true" />
            {t(lang, 'gymTurnOn')}
          </button>
        </form>
      </section>
    );
  }

  const tab: Tab = TABS.includes(query.vista as Tab) ? (query.vista as Tab) : 'resumen';
  const base = `/panel/${id}/gimnasio`;
  const today = bogotaDay(new Date());
  const photoOf = (m: { id: string; hasPhoto: boolean; avatar: string }) => (m.hasPhoto ? `${base}/foto/${m.id}` : m.avatar);

  const members = await listMembers(business.id, today);
  const activeMembers = members.filter((m) => m.isActive);
  const count = (status: MembershipStatus) => activeMembers.filter((m) => m.state.status === status).length;
  const monthStart = `${today.slice(0, 8)}01`;

  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3100';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  const origin = `${proto}://${host}`;

  const nav = (
    <>
      {TABS.map((key) => {
        const Icon = ICONS[key];
        return (
          <Link
            key={key}
            href={`${base}?vista=${key}`}
            aria-current={tab === key ? 'page' : undefined}
            className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] transition ${
              tab === key ? 'bg-[#1aa3d9] font-medium text-white shadow-[0_8px_20px_-8px_#1aa3d9]' : 'text-white/80 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Icon className="size-[18px]" aria-hidden="true" />
            <span className="flex-1">{t(lang, LABELS[key])}</span>
            {key === 'socios' ? <span className="rounded-full bg-white/15 px-2 py-0.5 text-[11.5px] tabular-nums">{activeMembers.length}</span> : null}
          </Link>
        );
      })}
    </>
  );

  return (
    <>
      <AutoRefresh />
      <div className="grid gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className={`${glassDark} hidden h-fit flex-col gap-1 p-3 lg:sticky lg:top-4 lg:flex`}>
          <Link href={`/panel/${id}`} className="mb-1 rounded-xl px-3 py-2 text-[13px] text-white/60 transition hover:bg-white/10 hover:text-white">
            ← {t(lang, 'gymBackToStaff')}
          </Link>
          <div className="flex items-center gap-3 rounded-2xl px-3 py-2">
            <span className="flex size-9 items-center justify-center rounded-xl bg-white/15">
              <Dumbbell className="size-[18px]" aria-hidden="true" />
            </span>
            <span className="min-w-0 truncate text-[14px] font-semibold">{business.name}</span>
          </div>
          <nav aria-label={t(lang, 'gymTitle')} className="mt-2 flex flex-col gap-1">
            {nav}
          </nav>
        </aside>

        <div className="min-w-0 rounded-[32px] border border-white/40 bg-white/25 p-3 shadow-[var(--shadow-glass)] backdrop-blur-2xl sm:p-7">
          <Link href={`/panel/${id}`} className="text-[13px] text-foreground/70 transition hover:text-foreground lg:hidden">
            ← {t(lang, 'gymBackToStaff')}
          </Link>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="font-display text-[30px] leading-tight font-bold tracking-tight text-foreground sm:text-[34px]">{t(lang, 'gymTitle')}</h1>
              <p className="mt-1 text-[14px] text-foreground/70 first-letter:uppercase">
                {business.name} · {formatDay(today, lang)}
              </p>
            </div>
            <Link href={`${base}?vista=socios#nuevo`} className={darkButton}>
              <Users className="size-4" aria-hidden="true" />
              {t(lang, 'gymAddMember')}
            </Link>
          </div>

          <nav aria-label={t(lang, 'gymTitle')} className="mt-5 flex gap-1 overflow-x-auto rounded-full border border-white/60 bg-white/40 p-1 lg:hidden">
            {TABS.map((key) => (
              <Link
                key={key}
                href={`${base}?vista=${key}`}
                aria-current={tab === key ? 'page' : undefined}
                className={`shrink-0 rounded-full px-3.5 py-2 text-[13.5px] font-medium transition ${tab === key ? 'bg-[var(--ink)] text-white' : 'text-foreground/70 hover:text-foreground'}`}
              >
                {t(lang, LABELS[key])}
              </Link>
            ))}
          </nav>

          <div className="mt-5">
            {tab === 'resumen' ? <Summary /> : null}
            {tab === 'socios' ? <Members /> : null}
            {tab === 'planes' ? <Plans /> : null}
            {tab === 'pagos' ? <Payments /> : null}
            {tab === 'entradas' ? <CheckIns /> : null}
            {tab === 'rutinas' ? <Routines /> : null}
            {tab === 'recepcion' ? <Reception /> : null}
          </div>
        </div>
      </div>
    </>
  );

  // ───────── secciones ─────────

  async function Summary() {
    const [todayCheckIns, monthPayments] = await Promise.all([listCheckIns(business!.id, today, today), listPayments(business!.id, monthStart, today)]);
    const income = monthPayments.reduce((s, p) => s + p.amount, 0);
    const watch = activeMembers
      .filter((m) => m.state.status === 'expiring' || (m.state.status === 'expired' && (m.state.daysLeft ?? -99) >= -15))
      .sort((a, b) => (a.state.daysLeft ?? 0) - (b.state.daysLeft ?? 0));
    const debtors = activeMembers.filter((m) => m.balance > 0).sort((a, b) => b.balance - a.balance);
    const entered = todayCheckIns.filter((c) => c.allowed);
    return (
      <section className="space-y-5">
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          <Stat icon={Users} label={t(lang, 'gymStatOk')} value={String(count('ok') + count('expiring'))} tone="ok" href={`${base}?vista=socios&estado=ok`} />
          <Stat icon={CalendarClock} label={t(lang, 'gymStatExpiring')} value={String(count('expiring'))} tone={count('expiring') ? 'warning' : 'default'} href={`${base}?vista=socios&estado=expiring`} />
          <Stat icon={BarChart3} label={t(lang, 'gymStatExpired')} value={String(count('expired') + count('none'))} tone={count('expired') ? 'danger' : 'default'} href={`${base}?vista=socios&estado=expired`} />
          <Stat icon={CreditCard} label={t(lang, 'gymStatIncome')} value={formatCop(income)} href={`${base}?vista=pagos`} />
        </div>

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className={card}>
            <h2 className="text-[16px] font-semibold text-foreground">{t(lang, 'gymWatchTitle')}</h2>
            <p className="text-[13px] text-muted-foreground">{t(lang, 'gymWatchSub')}</p>
            {watch.length === 0 ? (
              <p className="mt-4 text-[14px] text-muted-foreground">{t(lang, 'gymWatchEmpty')}</p>
            ) : (
              <ul className="mt-3 divide-y divide-white/70">
                {watch.map((m) => {
                  const wa = reminderHref(m, business!.name, lang);
                  return (
                    <li key={m.id} className="flex flex-wrap items-center gap-3 py-3">
                      <MemberPhoto src={photoOf(m)} />
                      <Link href={`${base}/socio/${m.id}`} className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-medium text-foreground hover:underline">{m.name}</span>
                        <span className="block text-[13px] text-muted-foreground">{stateLine(m.state, lang)}</span>
                      </Link>
                      <StatusBadge status={m.state.status} lang={lang} />
                      {wa ? (
                        <a href={wa} target="_blank" rel="noopener noreferrer" className={quietButton}>
                          {t(lang, 'gymRemindWhatsapp')}
                        </a>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className={card}>
            <h2 className="text-[16px] font-semibold text-foreground">{t(lang, 'gymTodayTitle', { n: entered.length })}</h2>
            {todayCheckIns.length === 0 ? (
              <p className="mt-3 text-[14px] text-muted-foreground">{t(lang, 'gymTodayEmpty')}</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {todayCheckIns.slice(0, 12).map((c) => (
                  <li key={c.id} className="flex items-center gap-3">
                    <MemberPhoto src={c.hasPhoto ? `${base}/foto/${c.memberId}` : (c.avatar ?? '')} size="size-8" />
                    <span className="min-w-0 flex-1 truncate text-[14px] text-foreground">{c.memberName}</span>
                    <span className={`text-[13px] tabular-nums ${c.allowed ? 'text-muted-foreground' : 'text-destructive'}`}>
                      {c.allowed ? formatClock(new Date(c.at), lang) : t(lang, 'gymDenied')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <Link href={`${base}?vista=entradas`} className="mt-3 inline-block text-[13.5px] text-primary hover:underline">
              {t(lang, 'gymSeeAllCheckIns')} →
            </Link>
          </div>
        </div>

        {debtors.length ? (
          <div className={card}>
            <h2 className="text-[16px] font-semibold text-foreground">{t(lang, 'gymDebtorsTitle')}</h2>
            <ul className="mt-3 divide-y divide-white/70">
              {debtors.slice(0, 10).map((m) => (
                <li key={m.id} className="flex items-center gap-3 py-2.5">
                  <MemberPhoto src={photoOf(m)} size="size-8" />
                  <Link href={`${base}/socio/${m.id}`} className="min-w-0 flex-1 truncate text-[14.5px] text-foreground hover:underline">
                    {m.name}
                  </Link>
                  <span className="text-[14px] font-semibold tabular-nums text-destructive">{formatCop(m.balance)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    );
  }

  async function Members() {
    const q = (query.q ?? '').trim().toLowerCase();
    const filter = ['ok', 'expiring', 'expired', 'inactive'].includes(query.estado ?? '') ? query.estado : '';
    const shown = members.filter((m) => {
      if (q && !m.name.toLowerCase().includes(q) && !(m.phone ?? '').includes(q) && !m.accessCode.includes(q)) return false;
      if (filter === 'inactive') return !m.isActive;
      if (!m.isActive) return filter === '';
      if (filter === 'ok') return canEnter(m.state.status);
      if (filter === 'expiring') return m.state.status === 'expiring';
      if (filter === 'expired') return !canEnter(m.state.status);
      return true;
    });
    const chips: { key: string; label: string }[] = [
      { key: '', label: t(lang, 'gymFilterAll') },
      { key: 'ok', label: t(lang, 'gymFilterOk') },
      { key: 'expiring', label: t(lang, 'gymStatusExpiring') },
      { key: 'expired', label: t(lang, 'gymFilterExpired') },
      { key: 'inactive', label: t(lang, 'gymFilterInactive') },
    ];
    return (
      <section className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className={card}>
          <h2 className={sectionTitle}>{t(lang, 'gymTabMembers')}</h2>
          <form method="get" className="mt-4 flex flex-wrap items-center gap-2">
            <input type="hidden" name="vista" value="socios" />
            {filter ? <input type="hidden" name="estado" value={filter} /> : null}
            <label className="relative min-w-[200px] flex-1">
              <span className="sr-only">{t(lang, 'gymSearch')}</span>
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input name="q" defaultValue={query.q ?? ''} placeholder={t(lang, 'gymSearchPlaceholder')} className={`${dateInput} w-full pl-9`} />
            </label>
            <button type="submit" className={quietButton}>
              {t(lang, 'gymSearch')}
            </button>
          </form>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {chips.map((chip) => (
              <Link
                key={chip.key}
                href={`${base}?vista=socios${chip.key ? `&estado=${chip.key}` : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}`}
                className={`rounded-full px-3 py-1.5 text-[13px] font-medium transition ${filter === chip.key ? 'bg-[var(--ink)] text-white' : 'bg-white/55 text-foreground/75 hover:text-foreground'}`}
              >
                {chip.label}
              </Link>
            ))}
          </div>
          {shown.length === 0 ? (
            <p className="mt-5 text-[14px] text-muted-foreground">{members.length ? t(lang, 'gymNoMatches') : t(lang, 'gymNoMembers')}</p>
          ) : (
            <ul className="mt-4 space-y-2">
              {shown.map((m) => (
                <li key={m.id}>
                  <Link href={`${base}/socio/${m.id}`} className="lift flex flex-wrap items-center gap-3 rounded-2xl border border-white/70 bg-white/45 p-3">
                    <MemberPhoto src={photoOf(m)} size="size-11" />
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-[15px] font-medium ${m.isActive ? 'text-foreground' : 'text-muted-foreground line-through'}`}>{m.name}</span>
                      <span className="block text-[13px] text-muted-foreground">
                        {m.state.planName ? `${m.state.planName} · ` : ''}
                        {stateLine(m.state, lang)}
                      </span>
                    </span>
                    <span className="flex flex-col items-end gap-1">
                      <StatusBadge status={m.state.status} lang={lang} />
                      {m.balance > 0 ? <span className="text-[12.5px] font-medium text-destructive">{balanceLine(m.balance, lang)}</span> : null}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div id="nuevo" className={`${subCard} h-fit scroll-mt-6`}>
          <h3 className="mb-4 text-[15px] font-medium text-foreground">{t(lang, 'gymAddMember')}</h3>
          <MemberForm businessId={business!.id} lang={lang} />
        </div>
      </section>
    );
  }

  async function Plans() {
    const plans = await listPlans(business!.id);
    return (
      <section className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className={card}>
          <h2 className={sectionTitle}>{t(lang, 'gymTabPlans')}</h2>
          <p className="mt-1 text-[14px] text-muted-foreground">{t(lang, 'gymPlansIntro')}</p>
          {plans.length === 0 ? <p className="mt-4 text-[14px] text-muted-foreground">{t(lang, 'gymNoPlansYet')}</p> : null}
          <ul className="mt-4 space-y-2">
            {plans.map((plan) => (
              <li key={plan.id}>
                <details className="rounded-2xl border border-white/70 bg-white/45 p-3">
                  <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
                    <span className={`text-[15px] font-medium ${plan.isActive ? 'text-foreground' : 'text-muted-foreground line-through'}`}>{plan.name}</span>
                    <span className="text-[14px] text-muted-foreground">
                      {formatCop(plan.priceCop)} · {plan.durationDays === 1 ? t(lang, 'gymOneDay') : t(lang, 'gymNDays', { n: plan.durationDays })}
                      {plan.visits ? ` · ${t(lang, 'gymNVisits', { n: plan.visits })}` : ''}
                    </span>
                  </summary>
                  <div className="mt-4 max-w-md px-1 pb-1">
                    <PlanForm businessId={business!.id} plan={plan} lang={lang} />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </div>
        <div className={`${subCard} h-fit`}>
          <h3 className="mb-4 text-[15px] font-medium text-foreground">{t(lang, 'gymAddPlan')}</h3>
          <PlanForm businessId={business!.id} lang={lang} />
        </div>
      </section>
    );
  }

  async function Payments() {
    const from = isDay(query.desde) ? query.desde : monthStart;
    const to = isDay(query.hasta) && query.hasta >= from ? query.hasta : today;
    const payments = await listPayments(business!.id, from, to);
    const total = payments.reduce((s, p) => s + p.amount, 0);
    const prevMonth = (() => {
      const d = new Date(`${from.slice(0, 7)}-01T12:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() - 1);
      const start = d.toISOString().slice(0, 10);
      const end = addDays(`${from.slice(0, 7)}-01`, -1);
      return { start, end };
    })();
    return (
      <section className="space-y-5">
        <div className={`${card} flex flex-wrap items-end justify-between gap-3 !p-4`}>
          <h2 className="font-display text-[19px] font-semibold text-foreground">
            {formatShortDay(from, lang)} – {formatShortDay(to, lang)}
          </h2>
          <form method="get" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="vista" value="pagos" />
            <label className="space-y-1">
              <span className="block text-[12.5px] font-medium text-foreground">{t(lang, 'rangeFrom')}</span>
              <input type="date" name="desde" defaultValue={from} className={dateInput} />
            </label>
            <label className="space-y-1">
              <span className="block text-[12.5px] font-medium text-foreground">{t(lang, 'rangeTo')}</span>
              <input type="date" name="hasta" defaultValue={to} className={dateInput} />
            </label>
            <button type="submit" className={quietButton}>
              {t(lang, 'showRange')}
            </button>
            <Link href={`${base}?vista=pagos&desde=${prevMonth.start}&hasta=${prevMonth.end}`} className={quietButton}>
              {t(lang, 'gymPrevMonth')}
            </Link>
          </form>
        </div>
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-5">
          <Stat icon={Wallet} label={t(lang, 'gymTotalReceived')} value={formatCop(total)} />
          {PAY_METHODS.map((method) => (
            <Stat key={method} icon={CreditCard} label={t(lang, methodKey(method))} value={formatCop(payments.filter((p) => p.method === method).reduce((s, p) => s + p.amount, 0))} />
          ))}
        </div>
        <div className={card}>
          <h3 className="font-display text-[18px] font-semibold text-foreground">{t(lang, 'gymPaymentsList')}</h3>
          {payments.length === 0 ? (
            <p className="mt-3 text-[14px] text-muted-foreground">{t(lang, 'gymNoPayments')}</p>
          ) : (
            <div className="mt-3 overflow-x-auto rounded-3xl border border-white/70 bg-white/40">
              <table className="w-full min-w-[560px] border-collapse">
                <thead className="bg-white/50">
                  <tr>
                    <th className={th}>{t(lang, 'gymPaidOn')}</th>
                    <th className={th}>{t(lang, 'gymMember')}</th>
                    <th className={th}>{t(lang, 'gymPlan')}</th>
                    <th className={th}>{t(lang, 'gymMethod')}</th>
                    <th className={`${th} text-right`}>{t(lang, 'gymAmount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => (
                    <tr key={p.id} className="border-t border-white/70">
                      <td className={`${td} whitespace-nowrap`}>{formatShortDay(p.paidOn, lang)}</td>
                      <td className={td}>
                        <Link href={`${base}/socio/${p.memberId}`} className="hover:underline">
                          {p.memberName}
                        </Link>
                        {p.note ? <span className="block text-[12.5px] text-muted-foreground">{p.note}</span> : null}
                      </td>
                      <td className={`${td} text-muted-foreground`}>{p.planName ?? '—'}</td>
                      <td className={td}>{t(lang, methodKey(p.method))}</td>
                      <td className={`${td} text-right font-medium tabular-nums`}>{formatCop(p.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    );
  }

  async function CheckIns() {
    const day = isDay(query.dia) && query.dia <= today ? query.dia : today;
    const list = await listCheckIns(business!.id, day, day);
    const entered = list.filter((c) => c.allowed);
    const people = new Set(entered.map((c) => c.memberId)).size;
    return (
      <section className={card}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className={`${sectionTitle} first-letter:uppercase`}>{formatDay(day, lang)}</h2>
            <p className="mt-1 text-[14px] text-muted-foreground">{t(lang, 'gymCheckInsSummary', { n: people, denied: list.length - entered.length })}</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Link href={`${base}?vista=entradas&dia=${addDays(day, -1)}`} className={quietButton}>
              ← {t(lang, 'gymPrevDay')}
            </Link>
            {day < today ? (
              <Link href={`${base}?vista=entradas&dia=${addDays(day, 1)}`} className={quietButton}>
                {t(lang, 'gymNextDay')} →
              </Link>
            ) : null}
            <form method="get" className="flex items-end gap-2">
              <input type="hidden" name="vista" value="entradas" />
              <input type="date" name="dia" defaultValue={day} max={today} className={dateInput} aria-label={t(lang, 'gymChooseDay')} />
              <button type="submit" className={quietButton}>
                {t(lang, 'gymGo')}
              </button>
            </form>
          </div>
        </div>
        {list.length === 0 ? (
          <p className="mt-5 text-[14px] text-muted-foreground">{t(lang, 'gymNoCheckIns')}</p>
        ) : (
          <ul className="mt-4 divide-y divide-white/70">
            {list.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <span className="w-20 shrink-0 text-[14px] tabular-nums text-muted-foreground">{formatClock(new Date(c.at), lang)}</span>
                <MemberPhoto src={c.hasPhoto ? `${base}/foto/${c.memberId}` : (c.avatar ?? '')} size="size-8" />
                <Link href={`${base}/socio/${c.memberId}`} className="min-w-0 flex-1 truncate text-[14.5px] text-foreground hover:underline">
                  {c.memberName}
                </Link>
                <span className="text-[12.5px] text-muted-foreground">{c.source === 'phone' ? t(lang, 'gymSourcePhone') : t(lang, 'gymSourceReception')}</span>
                {c.allowed ? (
                  <StatusBadge status={c.status as MembershipStatus} lang={lang} />
                ) : (
                  <span className="rounded-full bg-destructive/10 px-2.5 py-0.5 text-[12.5px] font-medium text-destructive">{t(lang, 'gymDeniedWith', { status: t(lang, c.status === 'pending' ? 'gymStatusPending' : c.status === 'none' ? 'gymStatusNone' : 'gymStatusExpired') })}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }

  async function Routines() {
    const routines = await listRoutines(business!.id);
    return (
      <section className="space-y-5">
        <div className={card}>
          <h2 className={sectionTitle}>{t(lang, 'gymTabRoutines')}</h2>
          <p className="mt-1 max-w-2xl text-[14px] text-muted-foreground">{t(lang, 'gymRoutinesIntro')}</p>
          {routines.length === 0 ? <p className="mt-4 text-[14px] text-muted-foreground">{t(lang, 'gymNoRoutinesYet')}</p> : null}
          <ul className="mt-4 space-y-2">
            {routines.map((routine) => (
              <li key={routine.id}>
                <details className="rounded-2xl border border-white/70 bg-white/45 p-3">
                  <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
                    <span className="text-[15px] font-medium text-foreground">{routine.name}</span>
                    <span className="text-[13.5px] text-muted-foreground">
                      {t(lang, 'gymNExercises', { n: routine.exercises.length })} · {routine.members === 1 ? t(lang, 'gymOneMember') : t(lang, 'gymNMembers', { n: routine.members })}
                    </span>
                  </summary>
                  <div className="mt-4 space-y-4 px-1 pb-1">
                    <RoutineForm businessId={business!.id} routine={routine} lang={lang} />
                    <ConfirmButton action={deleteRoutineAction} fields={{ businessId: business!.id, routineId: routine.id }} confirm={t(lang, 'gymDeleteRoutineConfirm', { name: routine.name })}>
                      {t(lang, 'gymDeleteRoutine')}
                    </ConfirmButton>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </div>
        <div className={subCard}>
          <h3 className="mb-4 text-[15px] font-medium text-foreground">{t(lang, 'gymAddRoutine')}</h3>
          <RoutineForm businessId={business!.id} lang={lang} />
        </div>
      </section>
    );
  }

  async function Reception() {
    const receptionUrl = `${origin}/recepcion/${business!.kioskSecret}`;
    const tabletUrl = `${origin}/tablet/${business!.kioskSecret}`;
    return (
      <section className="space-y-5">
        <div className={card}>
          <h2 className={sectionTitle}>{t(lang, 'gymReceptionTitle')}</h2>
          <p className="mt-1 max-w-2xl text-[14px] text-muted-foreground">{t(lang, 'gymReceptionIntro')}</p>
          <p className="mt-4 break-all rounded-2xl bg-white/50 px-4 py-3 text-[14px] text-foreground">{receptionUrl}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <a href={receptionUrl} target="_blank" rel="noopener noreferrer" className={quietButton}>
              {t(lang, 'gymOpenReception')}
            </a>
            <CopyButton value={receptionUrl} lang={lang} />
          </div>
        </div>
        <div className={card}>
          <h2 className={sectionTitle}>{t(lang, 'gymPhoneCheckInTitle')}</h2>
          <p className="mt-1 max-w-2xl text-[14px] text-muted-foreground">{t(lang, 'gymPhoneCheckInIntro')}</p>
          <p className="mt-4 break-all rounded-2xl bg-white/50 px-4 py-3 text-[14px] text-foreground">{tabletUrl}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <a href={tabletUrl} target="_blank" rel="noopener noreferrer" className={quietButton}>
              {t(lang, 'openTablet')}
            </a>
            <CopyButton value={tabletUrl} lang={lang} />
          </div>
          <p className="mt-3 text-[13px] text-muted-foreground">{t(lang, 'gymSameLinkNote')}</p>
        </div>
        {isAdmin ? (
          <div className={card}>
            <h2 className="text-[16px] font-semibold text-foreground">{t(lang, 'gymTurnOffTitle')}</h2>
            <p className="mt-1 max-w-2xl text-[14px] text-muted-foreground">{t(lang, 'gymTurnOffIntro')}</p>
            <div className="mt-3">
              <ConfirmButton action={setGymModeAction} fields={{ businessId: business!.id, on: '0' }} confirm={t(lang, 'gymTurnOffConfirm')} className={quietButton}>
                {t(lang, 'gymTurnOff')}
              </ConfirmButton>
            </div>
          </div>
        ) : null}
      </section>
    );
  }
}
