// Piezas del modo gimnasio que sirven en el servidor y en el navegador.
import { t, type Lang, type MessageKey } from '@/lib/i18n';
import { formatCop, type MembershipState, type MembershipStatus } from '@/lib/gym';
import { formatShortDay } from '@/lib/report';

export const goalKey = (goal: string) => `goal_${goal}` as MessageKey;
export const methodKey = (method: string) => `pay_${method}` as MessageKey;
export const weekdayKey = (day: number) => `wd${day}` as MessageKey;

const STATUS_TONE: Record<MembershipStatus, string> = {
  ok: 'bg-success/12 text-success',
  expiring: 'bg-warning/12 text-warning',
  expired: 'bg-destructive/10 text-destructive',
  pending: 'bg-primary/10 text-primary',
  none: 'bg-white/70 text-muted-foreground',
};

export const statusKey = (status: MembershipStatus | string): MessageKey =>
  (({ ok: 'gymStatusOk', expiring: 'gymStatusExpiring', expired: 'gymStatusExpired', pending: 'gymStatusPending', none: 'gymStatusNone' }) as const)[
    status as MembershipStatus
  ] ?? 'gymStatusNone';

export function StatusBadge({ status, lang }: { status: MembershipStatus; lang: Lang }) {
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[12.5px] font-medium ${STATUS_TONE[status]}`}>{t(lang, statusKey(status))}</span>;
}

/** Una línea que explica el estado: "Vence el 30 dic (en 28 días)", "Venció hace 3 días", "Quedan 4 entradas"… */
export function stateLine(state: MembershipState, lang: Lang): string {
  const parts: string[] = [];
  if (state.status === 'none') return t(lang, 'gymNoPlanLine');
  if (state.status === 'pending' && state.startsOn) return t(lang, 'gymStartsOn', { date: formatShortDay(state.startsOn, lang) });
  if (state.noVisits) return t(lang, 'gymNoVisitsLeft');
  if (state.until && state.daysLeft !== null) {
    const date = formatShortDay(state.until, lang);
    if (state.daysLeft > 1) parts.push(t(lang, 'gymUntilDays', { date, n: state.daysLeft }));
    else if (state.daysLeft === 1) parts.push(t(lang, 'gymUntilTomorrow', { date }));
    else if (state.daysLeft === 0) parts.push(t(lang, 'gymUntilToday'));
    else if (state.daysLeft === -1) parts.push(t(lang, 'gymExpiredYesterday', { date }));
    else parts.push(t(lang, 'gymExpiredDaysAgo', { date, n: -state.daysLeft }));
  }
  if (state.visitsLeft !== null && state.status !== 'expired') {
    parts.push(state.visitsLeft === 1 ? t(lang, 'gymVisitsLeftOne') : t(lang, 'gymVisitsLeft', { n: state.visitsLeft }));
  }
  return parts.join(' · ');
}

/** Lo que debe o tiene a favor, en una frase corta. */
export function balanceLine(balance: number, lang: Lang): string {
  if (balance > 0) return t(lang, 'gymOwes', { amount: formatCop(balance) });
  if (balance < 0) return t(lang, 'gymCredit', { amount: formatCop(-balance) });
  return t(lang, 'gymPaidUp');
}

/** Foto del socio si tiene; si no, su dibujo. */
export function MemberPhoto({ src, size = 'size-10', live = false }: { src: string; size?: string; live?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- foto propia o dibujo SVG
    <img src={src} alt="" loading="lazy" className={`${size} shrink-0 rounded-full object-cover ${live ? 'ring-2 ring-success/70' : 'ring-1 ring-black/[0.06]'}`} />
  );
}
