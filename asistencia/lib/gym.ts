// Cálculos del modo gimnasio: estado de la membresía, estado de cuenta, días y plata. Sin base de datos y sin
// servidor: lo usan también los componentes del navegador y las pruebas.
import { addDays } from './report';

export const GOALS = ['muscle', 'fat', 'strength', 'endurance', 'health', 'other'] as const;
export type Goal = (typeof GOALS)[number];
export const isGoal = (value: unknown): value is Goal => GOALS.includes(value as Goal);

export const PAY_METHODS = ['cash', 'nequi', 'transfer', 'card'] as const;
export type PayMethod = (typeof PAY_METHODS)[number];
export const isPayMethod = (value: unknown): value is PayMethod => PAY_METHODS.includes(value as PayMethod);

/** Días de la semana: 1 = lunes … 7 = domingo. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** Con estos días o menos para vencer, la membresía sale "por vencer". */
export const EXPIRING_DAYS = 5;
/** Con estas entradas o menos (plan por días), también sale "por vencer". */
export const EXPIRING_VISITS = 2;

export type MembershipStatus = 'ok' | 'expiring' | 'expired' | 'pending' | 'none';

/** Una membresía vendida. `used`: entradas ya hechas con ella (cuenta solo si el plan tiene entradas limitadas). */
export type MembershipLike = {
  id: string;
  planName: string;
  startsOn: string;
  endsOn: string;
  visits: number | null;
  used: number;
};

export type MembershipState = {
  status: MembershipStatus;
  /** La membresía que cubre hoy (la que gasta la entrada), si hay. */
  currentId: string | null;
  planName: string | null;
  /** Hasta qué día puede entrar, sumando renovaciones seguidas. Vencida: el día en que venció. */
  until: string | null;
  /** Días que le quedan (0 = vence hoy); negativo si ya venció. */
  daysLeft: number | null;
  /** Entradas que le quedan en un plan por días; null = ilimitadas. */
  visitsLeft: number | null;
  /** Para "pending": el día en que empieza. */
  startsOn: string | null;
  /** Vencida porque gastó todas las entradas (no por fecha). */
  noVisits: boolean;
};

/** Días entre dos fechas AAAA-MM-DD (b − a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

const exhausted = (m: MembershipLike) => m.visits !== null && m.used >= m.visits;

/** Si puede entrar: al día o por vencer. */
export const canEnter = (status: MembershipStatus) => status === 'ok' || status === 'expiring';

/**
 * Estado de la membresía de un socio en un día. Si renovó antes de vencer (la nueva empieza al día siguiente
 * de la anterior), cuenta hasta el final de la última.
 */
export function membershipState(memberships: MembershipLike[], today: string): MembershipState {
  const base: MembershipState = { status: 'none', currentId: null, planName: null, until: null, daysLeft: null, visitsLeft: null, startsOn: null, noVisits: false };
  const covering = memberships
    .filter((m) => m.startsOn <= today && today <= m.endsOn)
    .sort((a, b) => a.endsOn.localeCompare(b.endsOn) || a.startsOn.localeCompare(b.startsOn));
  const usable = covering.filter((m) => !exhausted(m));
  if (usable.length) {
    // La que vence primero es la que se gasta primero.
    const current = usable[0];
    let until = current.endsOn;
    const later = memberships.filter((m) => !exhausted(m)).sort((a, b) => a.startsOn.localeCompare(b.startsOn));
    for (let changed = true; changed; ) {
      changed = false;
      for (const m of later) {
        if (m.startsOn <= addDays(until, 1) && m.endsOn > until) {
          until = m.endsOn;
          changed = true;
        }
      }
    }
    const visitsLeft = current.visits === null ? null : current.visits - current.used;
    const daysLeft = daysBetween(today, until);
    // Pocas entradas solo preocupan si no hay otra membresía después.
    const fewVisits = visitsLeft !== null && visitsLeft <= EXPIRING_VISITS && until === current.endsOn && usable.length === 1;
    return {
      ...base,
      status: daysLeft <= EXPIRING_DAYS || fewVisits ? 'expiring' : 'ok',
      currentId: current.id,
      planName: current.planName,
      until,
      daysLeft,
      visitsLeft,
    };
  }
  const future = memberships.filter((m) => m.startsOn > today).sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  if (future.length) {
    return { ...base, status: 'pending', planName: future[0].planName, startsOn: future[0].startsOn, until: future[0].endsOn };
  }
  if (covering.length) {
    const spent = covering[covering.length - 1];
    return { ...base, status: 'expired', planName: spent.planName, until: spent.endsOn, daysLeft: daysBetween(today, spent.endsOn), visitsLeft: 0, noVisits: true };
  }
  const past = [...memberships].sort((a, b) => b.endsOn.localeCompare(a.endsOn))[0];
  if (past) return { ...base, status: 'expired', planName: past.planName, until: past.endsOn, daysLeft: daysBetween(today, past.endsOn) };
  return base;
}

/** Último día de una membresía que empieza `startsOn` y dura `durationDays` (un mes de 30 días: del 1 al 30). */
export const planEndDate = (startsOn: string, durationDays: number) => addDays(startsOn, durationDays - 1);

/** Inicio sugerido para una renovación: hoy, o el día siguiente al final de la membresía vigente. */
export function renewalStart(memberships: Pick<MembershipLike, 'endsOn'>[], today: string): string {
  const lastEnd = memberships.reduce<string | null>((max, m) => (max === null || m.endsOn > max ? m.endsOn : max), null);
  return lastEnd && lastEnd >= today ? addDays(lastEnd, 1) : today;
}

export type StatementEntry = {
  kind: 'charge' | 'payment';
  id: string;
  day: string;
  amount: number;
  label: string;
  method?: PayMethod;
  /** Lo que debe después de este movimiento (negativo = saldo a favor). */
  balance: number;
};

/**
 * Estado de cuenta: cada membresía es un cargo y cada pago lo descuenta, en orden de fecha
 * (en el mismo día, primero el cargo). `balance` > 0 = debe; < 0 = saldo a favor.
 */
export function accountStatement(
  charges: { id: string; day: string; amount: number; label: string }[],
  payments: { id: string; day: string; amount: number; method: PayMethod; label?: string }[],
): { entries: StatementEntry[]; balance: number; charged: number; paid: number } {
  const all = [
    ...charges.map((c) => ({ kind: 'charge' as const, id: c.id, day: c.day, amount: c.amount, label: c.label })),
    ...payments.map((p) => ({ kind: 'payment' as const, id: p.id, day: p.day, amount: p.amount, label: p.label ?? '', method: p.method })),
  ].sort((a, b) => a.day.localeCompare(b.day) || (a.kind === b.kind ? 0 : a.kind === 'charge' ? -1 : 1));
  let balance = 0;
  const entries = all.map((e) => {
    balance += e.kind === 'charge' ? e.amount : -e.amount;
    return { ...e, balance };
  });
  const charged = charges.reduce((s, c) => s + c.amount, 0);
  const paid = payments.reduce((s, p) => s + p.amount, 0);
  return { entries, balance, charged, paid };
}

/** Pesos colombianos sin decimales: $ 120.000 */
export function formatCop(amount: number): string {
  const sign = amount < 0 ? '−' : '';
  const digits = String(Math.round(Math.abs(amount))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}$ ${digits}`;
}

/** Lee un valor en pesos como lo escribe la gente: "120.000", "$120,000", "120000". */
export function parseCop(input: string): number | null {
  const digits = input.replace(/[\s$.,]/g, '');
  if (!/^\d{1,9}$/.test(digits)) return null;
  return Number(digits);
}

/** Día de la semana (1 = lunes … 7 = domingo) de una fecha AAAA-MM-DD. */
export function weekdayOf(day: string): Weekday {
  const js = new Date(`${day}T12:00:00Z`).getUTCDay();
  return (js === 0 ? 7 : js) as Weekday;
}

/** Celular para un enlace de WhatsApp: 10 cifras de Colombia (3xx…) → 57 adelante. null si no parece un celular. */
export function whatsappNumber(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (/^3\d{9}$/.test(digits)) return `57${digits}`;
  if (/^573\d{9}$/.test(digits)) return digits;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
}

/** Filas de ejercicios en el formulario de una rutina. */
export const ROUTINE_ROWS = 12;

/** Un ejercicio de una rutina. `reps` es texto: "12", "10-12", "30 s", "al fallo". */
export type Exercise = { name: string; sets: number | null; reps: string; rest: number | null; notes: string };
