// Datos del modo gimnasio: socios, planes, membresías, pagos, entradas en recepción y rutinas.
// Todo va atado a un negocio con gym_mode encendido; los negocios de siempre no lo ven.
import { randomBytes, randomInt } from 'node:crypto';
import { isValidCode } from './codes';
import { query, transaction } from './db';
import { avatarSrc } from './avatar';
import { guessGender, type Gender } from './gender';
import {
  GOALS,
  accountStatement,
  canEnter,
  isGoal,
  isPayMethod,
  membershipState,
  planEndDate,
  weekdayOf,
  WEEKDAYS,
  type Exercise,
  type Goal,
  type MembershipLike,
  type MembershipState,
  type PayMethod,
  type StatementEntry,
  type Weekday,
} from './gym';
import { addDays, bogotaDay, isDay } from './report';
import { AppError } from './store';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (value: string) => UUID.test(value);
const MINUTE = 60_000;

/** Dos entradas del mismo socio en menos de esto son un doble toque: no se cuenta otra entrada. */
export const REPEAT_CHECKIN_MS = 10 * MINUTE;
/** Foto: data URL JPEG, ya achicada en el navegador. */
const MAX_PHOTO_CHARS = 280_000;
const MAX_EXERCISES = 20;
const MAX_HISTORY_DAYS = 62;

export const newPortalToken = () => randomBytes(18).toString('base64url');

// ───────── tipos ─────────

export type GymBusiness = { id: string; name: string; slug: string; kioskSecret: string; gymMode: boolean };

export type GymMemberSummary = {
  id: string;
  name: string;
  phone: string | null;
  goal: Goal | null;
  accessCode: string;
  isActive: boolean;
  hasPhoto: boolean;
  avatar: string;
  state: MembershipState;
  /** Lo que debe (> 0) o tiene a favor (< 0). */
  balance: number;
  lastCheckIn: string | null;
};

export type GymMembership = MembershipLike & { priceCop: number; planId: string | null; createdOn: string };
export type GymPayment = { id: string; membershipId: string | null; amount: number; method: PayMethod; paidOn: string; note: string | null };
export type GymCheckIn = { id: string; memberId: string; memberName: string; at: string; allowed: boolean; status: string; source: string; avatar?: string; hasPhoto?: boolean };

export type GymMember = GymMemberSummary & {
  document: string | null;
  birthDate: string | null;
  notes: string | null;
  photo: string | null;
  portalToken: string;
  gender: Gender;
  memberships: GymMembership[];
  payments: GymPayment[];
  statement: StatementEntry[];
  checkIns: GymCheckIn[];
  /** Rutina de cada día de la semana (1 = lunes). */
  schedule: Partial<Record<Weekday, string>>;
};

export type GymPlan = { id: string; name: string; durationDays: number; priceCop: number; visits: number | null; isActive: boolean };
export type GymRoutine = { id: string; name: string; notes: string | null; exercises: Exercise[]; members: number };

/** Resultado de una entrada en recepción o desde el celular. */
export type CheckInResult = {
  memberName: string;
  photo: string | null;
  avatar: string;
  state: MembershipState;
  allowed: boolean;
  /** Ya había entrado hace un momento: no se cuenta otra entrada. */
  repeated: boolean;
  balance: number;
  at: string;
  /** Solo desde el celular (ya probó que es él con su código): enlace a su página. */
  portalToken?: string;
};

// ───────── validación ─────────

function cleanText(value: string | null | undefined, max: number): string | null {
  const text = (value ?? '').trim().replace(/\s+/g, ' ');
  return text ? text.slice(0, max) : null;
}

function cleanName(name: string, key: 'errMemberName' | 'errPlanName' | 'errRoutineName', max = 120): string {
  const value = name.trim().replace(/\s+/g, ' ');
  if (value.length < 2 || value.length > max) throw new AppError('INVALID', key);
  return value;
}

/** El código de recepción: de 4 a 8 cifras. */
export const isAccessCode = (code: string) => /^\d{4,8}$/.test(code);

function cleanPhoto(photo: string | null | undefined): string | null {
  if (!photo) return null;
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo) || photo.length > MAX_PHOTO_CHARS) {
    throw new AppError('INVALID', 'errMemberPhoto');
  }
  return photo;
}

const isUniqueViolation = (error: unknown) => (error as { code?: string } | null)?.code === '23505';

// ───────── negocio ─────────

export async function getGymBusiness(id: string): Promise<GymBusiness | null> {
  if (!isUuid(id)) return null;
  const [row] = await query<{ id: string; name: string; slug: string; kiosk_secret: string; gym_mode: boolean }>(
    'SELECT id, name, slug, kiosk_secret, gym_mode FROM businesses WHERE id = $1',
    [id],
  );
  return row ? { id: row.id, name: row.name, slug: row.slug, kioskSecret: row.kiosk_secret, gymMode: row.gym_mode } : null;
}

/** Enciende o apaga el modo gimnasio. Apagarlo no borra nada: solo lo esconde. */
export async function setGymMode(businessId: string, on: boolean) {
  if (!isUuid(businessId)) throw new AppError('NOT_FOUND', 'errBusinessNotFound');
  const rows = await query('UPDATE businesses SET gym_mode = $1 WHERE id = $2 RETURNING id', [on, businessId]);
  if (rows.length === 0) throw new AppError('NOT_FOUND', 'errBusinessNotFound');
}

async function requireGym(businessId: string) {
  const business = await getGymBusiness(businessId);
  if (!business || !business.gymMode) throw new AppError('NOT_FOUND', 'errGymOff');
  return business;
}

// ───────── socios ─────────

const memberAvatar = (id: string, name: string, variant: number, gender: string | null) =>
  avatarSrc(id, variant, gender === 'm' || gender === 'f' ? gender : guessGender(name));

type MembershipRow = {
  id: string;
  member_id: string;
  plan_id: string | null;
  plan_name: string;
  price_cop: number;
  visits: number | null;
  starts_on: string;
  ends_on: string;
  created_on: string;
  used: string;
};

const MEMBERSHIP_SELECT = `
  SELECT ms.id, ms.member_id, ms.plan_id, ms.plan_name, ms.price_cop, ms.visits,
         ms.starts_on::text AS starts_on, ms.ends_on::text AS ends_on,
         to_char(ms.created_at AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD') AS created_on,
         (SELECT count(*) FROM gym_checkins c WHERE c.membership_id = ms.id AND c.allowed) AS used
    FROM gym_memberships ms`;

const toMembership = (r: MembershipRow): GymMembership => ({
  id: r.id,
  planId: r.plan_id,
  planName: r.plan_name,
  priceCop: r.price_cop,
  visits: r.visits,
  used: Number(r.used),
  startsOn: r.starts_on,
  endsOn: r.ends_on,
  createdOn: r.created_on,
});

/** Socios del gimnasio con el estado de su membresía y lo que deben. */
export async function listMembers(businessId: string, today = bogotaDay(new Date())): Promise<GymMemberSummary[]> {
  await requireGym(businessId);
  const [members, memberships, balances, lastCheckIns] = await Promise.all([
    query<{
      id: string;
      name: string;
      phone: string | null;
      goal: string | null;
      access_code: string;
      is_active: boolean;
      has_photo: boolean;
      avatar_variant: number;
      avatar_gender: string | null;
    }>(
      `SELECT id, name, phone, goal, access_code, is_active, photo IS NOT NULL AS has_photo, avatar_variant, avatar_gender
         FROM gym_members WHERE business_id = $1 ORDER BY is_active DESC, name`,
      [businessId],
    ),
    query<MembershipRow>(`${MEMBERSHIP_SELECT} WHERE ms.business_id = $1`, [businessId]),
    query<{ member_id: string; balance: string }>(
      `SELECT member_id, sum(amount) AS balance FROM (
         SELECT member_id, price_cop AS amount FROM gym_memberships WHERE business_id = $1
         UNION ALL
         SELECT member_id, -amount_cop FROM gym_payments WHERE business_id = $1
       ) t GROUP BY member_id`,
      [businessId],
    ),
    query<{ member_id: string; at: Date }>('SELECT member_id, max(at) AS at FROM gym_checkins WHERE business_id = $1 AND allowed GROUP BY member_id', [businessId]),
  ]);
  const byMember = new Map<string, GymMembership[]>();
  for (const row of memberships) byMember.set(row.member_id, [...(byMember.get(row.member_id) ?? []), toMembership(row)]);
  const balance = new Map(balances.map((b) => [b.member_id, Number(b.balance)]));
  const last = new Map(lastCheckIns.map((c) => [c.member_id, c.at.toISOString()]));
  return members.map((m) => ({
    id: m.id,
    name: m.name,
    phone: m.phone,
    goal: isGoal(m.goal) ? m.goal : null,
    accessCode: m.access_code,
    isActive: m.is_active,
    hasPhoto: m.has_photo,
    avatar: memberAvatar(m.id, m.name, m.avatar_variant, m.avatar_gender),
    state: membershipState(byMember.get(m.id) ?? [], today),
    balance: balance.get(m.id) ?? 0,
    lastCheckIn: last.get(m.id) ?? null,
  }));
}

type MemberRow = {
  id: string;
  name: string;
  phone: string | null;
  document: string | null;
  birth_date: string | null;
  goal: string | null;
  notes: string | null;
  photo: string | null;
  access_code: string;
  portal_token: string;
  avatar_variant: number;
  avatar_gender: string | null;
  is_active: boolean;
  business_id: string;
};

const MEMBER_SELECT = `SELECT id, business_id, name, phone, document, birth_date::text AS birth_date, goal, notes, photo, access_code,
  portal_token, avatar_variant, avatar_gender, is_active FROM gym_members`;

async function loadMember(row: MemberRow, today: string): Promise<GymMember> {
  const [memberships, payments, checkIns, schedule] = await Promise.all([
    query<MembershipRow>(`${MEMBERSHIP_SELECT} WHERE ms.member_id = $1 ORDER BY ms.starts_on DESC, ms.created_at DESC`, [row.id]),
    query<{ id: string; membership_id: string | null; amount_cop: number; method: string; paid_on: string; note: string | null }>(
      'SELECT id, membership_id, amount_cop, method, paid_on::text AS paid_on, note FROM gym_payments WHERE member_id = $1 ORDER BY paid_on DESC, created_at DESC',
      [row.id],
    ),
    query<{ id: string; at: Date; allowed: boolean; status: string; source: string }>(
      'SELECT id, at, allowed, status, source FROM gym_checkins WHERE member_id = $1 ORDER BY at DESC LIMIT 60',
      [row.id],
    ),
    query<{ weekday: number; routine_id: string }>('SELECT weekday, routine_id FROM gym_member_routines WHERE member_id = $1', [row.id]),
  ]);
  const list = memberships.map(toMembership);
  const pays: GymPayment[] = payments.map((p) => ({
    id: p.id,
    membershipId: p.membership_id,
    amount: p.amount_cop,
    method: isPayMethod(p.method) ? p.method : 'cash',
    paidOn: p.paid_on,
    note: p.note,
  }));
  const statement = accountStatement(
    list.map((ms) => ({ id: ms.id, day: ms.createdOn, amount: ms.priceCop, label: ms.planName })),
    pays.map((p) => ({ id: p.id, day: p.paidOn, amount: p.amount, method: p.method, label: p.note ?? '' })),
  );
  const gender: Gender = row.avatar_gender === 'm' || row.avatar_gender === 'f' ? row.avatar_gender : guessGender(row.name);
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    document: row.document,
    birthDate: row.birth_date,
    goal: isGoal(row.goal) ? row.goal : null,
    notes: row.notes,
    photo: row.photo,
    hasPhoto: Boolean(row.photo),
    accessCode: row.access_code,
    portalToken: row.portal_token,
    isActive: row.is_active,
    gender,
    avatar: avatarSrc(row.id, row.avatar_variant, gender),
    state: membershipState(list, today),
    balance: statement.balance,
    lastCheckIn: checkIns.find((c) => c.allowed)?.at.toISOString() ?? null,
    memberships: list,
    payments: pays,
    statement: statement.entries,
    checkIns: checkIns.map((c) => ({
      id: c.id,
      memberId: row.id,
      memberName: row.name,
      at: c.at.toISOString(),
      allowed: c.allowed,
      status: c.status,
      source: c.source,
    })),
    schedule: Object.fromEntries(schedule.map((s) => [s.weekday, s.routine_id])) as Partial<Record<Weekday, string>>,
  };
}

export async function getMember(businessId: string, memberId: string, today = bogotaDay(new Date())): Promise<GymMember | null> {
  if (!isUuid(businessId) || !isUuid(memberId)) return null;
  const [row] = await query<MemberRow>(`${MEMBER_SELECT} WHERE id = $1 AND business_id = $2`, [memberId, businessId]);
  return row ? loadMember(row, today) : null;
}

/** Solo la foto (para mostrarla en el panel sin cargar la de todos en la lista). */
export async function getMemberPhoto(businessId: string, memberId: string): Promise<string | null> {
  if (!isUuid(businessId) || !isUuid(memberId)) return null;
  const [row] = await query<{ photo: string | null }>('SELECT photo FROM gym_members WHERE id = $1 AND business_id = $2', [memberId, businessId]);
  return row?.photo ?? null;
}

export type MemberInput = {
  name: string;
  phone?: string;
  document?: string;
  birthDate?: string;
  goal?: string;
  notes?: string;
  accessCode?: string;
  isActive?: boolean;
  /** undefined = no cambiar; '' = quitarla. */
  photo?: string;
};

function cleanMember(input: MemberInput) {
  const birth = (input.birthDate ?? '').trim();
  if (birth && !isDay(birth)) throw new AppError('INVALID', 'errDates');
  const goal = (input.goal ?? '').trim();
  if (goal && !GOALS.includes(goal as Goal)) throw new AppError('INVALID', 'errMemberGoal');
  const code = (input.accessCode ?? '').trim();
  if (code && !isAccessCode(code)) throw new AppError('INVALID', 'errAccessCode');
  return {
    name: cleanName(input.name, 'errMemberName'),
    phone: cleanText(input.phone, 30),
    document: cleanText(input.document, 30),
    birthDate: birth || null,
    goal: goal || null,
    notes: cleanText(input.notes, 1000),
    code,
  };
}

/** Un código de 5 cifras que nadie más tenga en el negocio (sin ceros adelante, para que no confunda). */
async function freeCode(businessId: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const code = String(randomInt(10_000, 100_000));
    const [taken] = await query('SELECT 1 FROM gym_members WHERE business_id = $1 AND access_code = $2', [businessId, code]);
    if (!taken) return code;
  }
  throw new AppError('INVALID', 'errAccessCodeTaken');
}

/** Crea un socio. Si no le ponen código, se le da uno de 5 cifras. */
export async function createMember(businessId: string, input: MemberInput): Promise<string> {
  await requireGym(businessId);
  const clean = cleanMember(input);
  const photo = cleanPhoto(input.photo);
  const code = clean.code || (await freeCode(businessId));
  try {
    const [row] = await query<{ id: string }>(
      `INSERT INTO gym_members (business_id, name, phone, document, birth_date, goal, notes, photo, access_code, portal_token)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [businessId, clean.name, clean.phone, clean.document, clean.birthDate, clean.goal, clean.notes, photo, code, newPortalToken()],
    );
    return row.id;
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError('INVALID', 'errAccessCodeTaken');
    throw error;
  }
}

export async function updateMember(businessId: string, memberId: string, input: MemberInput) {
  await requireGym(businessId);
  if (!isUuid(memberId)) throw new AppError('NOT_FOUND', 'errMemberNotFound');
  const clean = cleanMember(input);
  if (!clean.code) throw new AppError('INVALID', 'errAccessCode');
  const photo = input.photo === undefined ? undefined : cleanPhoto(input.photo);
  try {
    const rows = await query(
      `UPDATE gym_members SET name = $1, phone = $2, document = $3, birth_date = $4, goal = $5, notes = $6, access_code = $7,
              is_active = $8, photo = CASE WHEN $9::boolean THEN $10 ELSE photo END
        WHERE id = $11 AND business_id = $12 RETURNING id`,
      [
        clean.name,
        clean.phone,
        clean.document,
        clean.birthDate,
        clean.goal,
        clean.notes,
        clean.code,
        input.isActive ?? true,
        photo !== undefined,
        photo ?? null,
        memberId,
        businessId,
      ],
    );
    if (rows.length === 0) throw new AppError('NOT_FOUND', 'errMemberNotFound');
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError('INVALID', 'errAccessCodeTaken');
    throw error;
  }
}

/** Enlace nuevo para la página del socio: el anterior deja de servir. */
export async function rotatePortal(businessId: string, memberId: string) {
  await requireGym(businessId);
  if (!isUuid(memberId)) throw new AppError('NOT_FOUND', 'errMemberNotFound');
  const rows = await query('UPDATE gym_members SET portal_token = $1 WHERE id = $2 AND business_id = $3 RETURNING id', [newPortalToken(), memberId, businessId]);
  if (rows.length === 0) throw new AppError('NOT_FOUND', 'errMemberNotFound');
}

/** Borra el socio con todo su historial (membresías, pagos, entradas). */
export async function deleteMember(businessId: string, memberId: string) {
  await requireGym(businessId);
  if (!isUuid(memberId)) throw new AppError('NOT_FOUND', 'errMemberNotFound');
  const rows = await query('DELETE FROM gym_members WHERE id = $1 AND business_id = $2 RETURNING id', [memberId, businessId]);
  if (rows.length === 0) throw new AppError('NOT_FOUND', 'errMemberNotFound');
}

// ───────── planes ─────────

export async function listPlans(businessId: string): Promise<GymPlan[]> {
  if (!isUuid(businessId)) return [];
  const rows = await query<{ id: string; name: string; duration_days: number; price_cop: number; visits: number | null; is_active: boolean }>(
    'SELECT id, name, duration_days, price_cop, visits, is_active FROM gym_plans WHERE business_id = $1 ORDER BY is_active DESC, duration_days, price_cop',
    [businessId],
  );
  return rows.map((r) => ({ id: r.id, name: r.name, durationDays: r.duration_days, priceCop: r.price_cop, visits: r.visits, isActive: r.is_active }));
}

export type PlanInput = { name: string; durationDays: number; priceCop: number | null; visits: number | null; isActive?: boolean };

function cleanPlan(input: PlanInput) {
  const name = cleanName(input.name, 'errPlanName', 80);
  if (!Number.isInteger(input.durationDays) || input.durationDays < 1 || input.durationDays > 730) throw new AppError('INVALID', 'errPlanDays');
  if (input.priceCop === null || !Number.isInteger(input.priceCop) || input.priceCop < 0 || input.priceCop > 50_000_000) throw new AppError('INVALID', 'errAmount');
  if (input.visits !== null && (!Number.isInteger(input.visits) || input.visits < 1 || input.visits > 1000)) throw new AppError('INVALID', 'errPlanVisits');
  return { name, durationDays: input.durationDays, priceCop: input.priceCop, visits: input.visits };
}

export async function createPlan(businessId: string, input: PlanInput): Promise<string> {
  await requireGym(businessId);
  const plan = cleanPlan(input);
  const [row] = await query<{ id: string }>(
    'INSERT INTO gym_plans (business_id, name, duration_days, price_cop, visits) VALUES ($1, $2, $3, $4, $5) RETURNING id',
    [businessId, plan.name, plan.durationDays, plan.priceCop, plan.visits],
  );
  return row.id;
}

/** Cambiar un plan no toca las membresías ya vendidas (guardan su propio precio y fechas). */
export async function updatePlan(businessId: string, planId: string, input: PlanInput) {
  await requireGym(businessId);
  if (!isUuid(planId)) throw new AppError('NOT_FOUND', 'errPlanNotFound');
  const plan = cleanPlan(input);
  const rows = await query(
    'UPDATE gym_plans SET name = $1, duration_days = $2, price_cop = $3, visits = $4, is_active = $5 WHERE id = $6 AND business_id = $7 RETURNING id',
    [plan.name, plan.durationDays, plan.priceCop, plan.visits, input.isActive ?? true, planId, businessId],
  );
  if (rows.length === 0) throw new AppError('NOT_FOUND', 'errPlanNotFound');
}

// ───────── membresías y pagos ─────────

/**
 * Vende una membresía: copia el plan (nombre, precio, entradas) y calcula el vencimiento. Con `payNow`, registra en
 * la misma operación el pago completo con ese medio.
 */
export async function addMembership(
  businessId: string,
  memberId: string,
  input: { planId: string; startsOn: string; priceCop?: number | null; payNow?: PayMethod | null },
): Promise<string> {
  await requireGym(businessId);
  if (!isUuid(memberId)) throw new AppError('NOT_FOUND', 'errMemberNotFound');
  if (!isUuid(input.planId)) throw new AppError('INVALID', 'errChoosePlan');
  if (!isDay(input.startsOn)) throw new AppError('INVALID', 'errDates');
  const price = input.priceCop ?? null;
  if (price !== null && (!Number.isInteger(price) || price < 0 || price > 50_000_000)) throw new AppError('INVALID', 'errAmount');
  return transaction(async (client) => {
    const member = (await client.query('SELECT id FROM gym_members WHERE id = $1 AND business_id = $2 FOR UPDATE', [memberId, businessId])).rows[0];
    if (!member) throw new AppError('NOT_FOUND', 'errMemberNotFound');
    const plan = (
      await client.query<{ name: string; duration_days: number; price_cop: number; visits: number | null }>(
        'SELECT name, duration_days, price_cop, visits FROM gym_plans WHERE id = $1 AND business_id = $2',
        [input.planId, businessId],
      )
    ).rows[0];
    if (!plan) throw new AppError('INVALID', 'errChoosePlan');
    const amount = price ?? plan.price_cop;
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO gym_memberships (business_id, member_id, plan_id, plan_name, price_cop, visits, starts_on, ends_on)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [businessId, memberId, input.planId, plan.name, amount, plan.visits, input.startsOn, planEndDate(input.startsOn, plan.duration_days)],
    );
    if (input.payNow && amount > 0) {
      await client.query(
        `INSERT INTO gym_payments (business_id, member_id, membership_id, amount_cop, method, paid_on)
         VALUES ($1, $2, $3, $4, $5, (now() AT TIME ZONE 'America/Bogota')::date)`,
        [businessId, memberId, rows[0].id, amount, input.payNow],
      );
    }
    return rows[0].id;
  });
}

/** Quita una membresía mal creada. Sus pagos quedan (como saldo a favor) y sus entradas, sin membresía. */
export async function deleteMembership(businessId: string, membershipId: string) {
  await requireGym(businessId);
  if (!isUuid(membershipId)) throw new AppError('NOT_FOUND', 'errMembershipNotFound');
  const rows = await query('DELETE FROM gym_memberships WHERE id = $1 AND business_id = $2 RETURNING id', [membershipId, businessId]);
  if (rows.length === 0) throw new AppError('NOT_FOUND', 'errMembershipNotFound');
}

export async function addPayment(
  businessId: string,
  memberId: string,
  input: { amount: number | null; method: string; paidOn: string; note?: string; membershipId?: string },
  today = bogotaDay(new Date()),
): Promise<string> {
  await requireGym(businessId);
  if (!isUuid(memberId)) throw new AppError('NOT_FOUND', 'errMemberNotFound');
  if (input.amount === null || !Number.isInteger(input.amount) || input.amount <= 0 || input.amount > 50_000_000) throw new AppError('INVALID', 'errAmount');
  if (!isPayMethod(input.method)) throw new AppError('INVALID', 'errPayMethod');
  if (!isDay(input.paidOn) || input.paidOn > today) throw new AppError('INVALID', 'errPayDate');
  const membershipId = input.membershipId && isUuid(input.membershipId) ? input.membershipId : null;
  const [member] = await query('SELECT id FROM gym_members WHERE id = $1 AND business_id = $2', [memberId, businessId]);
  if (!member) throw new AppError('NOT_FOUND', 'errMemberNotFound');
  const [row] = await query<{ id: string }>(
    `INSERT INTO gym_payments (business_id, member_id, membership_id, amount_cop, method, paid_on, note)
     SELECT $1, $2, (SELECT id FROM gym_memberships WHERE id = $3 AND member_id = $2), $4, $5, $6, $7 RETURNING id`,
    [businessId, memberId, membershipId, input.amount, input.method, input.paidOn, cleanText(input.note, 200)],
  );
  return row.id;
}

export async function deletePayment(businessId: string, paymentId: string) {
  await requireGym(businessId);
  if (!isUuid(paymentId)) throw new AppError('NOT_FOUND', 'errPaymentNotFound');
  const rows = await query('DELETE FROM gym_payments WHERE id = $1 AND business_id = $2 RETURNING id', [paymentId, businessId]);
  if (rows.length === 0) throw new AppError('NOT_FOUND', 'errPaymentNotFound');
}

export type PaymentRow = GymPayment & { memberId: string; memberName: string; planName: string | null };

/** Pagos recibidos entre dos días (ambos incluidos). */
export async function listPayments(businessId: string, fromDay: string, toDay: string): Promise<PaymentRow[]> {
  await requireGym(businessId);
  if (!isDay(fromDay) || !isDay(toDay) || toDay < fromDay) throw new AppError('INVALID', 'errRange');
  const rows = await query<{
    id: string;
    member_id: string;
    name: string;
    membership_id: string | null;
    plan_name: string | null;
    amount_cop: number;
    method: string;
    paid_on: string;
    note: string | null;
  }>(
    `SELECT p.id, p.member_id, m.name, p.membership_id, ms.plan_name, p.amount_cop, p.method, p.paid_on::text AS paid_on, p.note
       FROM gym_payments p JOIN gym_members m ON m.id = p.member_id LEFT JOIN gym_memberships ms ON ms.id = p.membership_id
      WHERE p.business_id = $1 AND p.paid_on BETWEEN $2 AND $3
      ORDER BY p.paid_on DESC, p.created_at DESC`,
    [businessId, fromDay, toDay],
  );
  return rows.map((r) => ({
    id: r.id,
    memberId: r.member_id,
    memberName: r.name,
    membershipId: r.membership_id,
    planName: r.plan_name,
    amount: r.amount_cop,
    method: isPayMethod(r.method) ? r.method : 'cash',
    paidOn: r.paid_on,
    note: r.note,
  }));
}

// ───────── entradas ─────────

type CheckInMember = { id: string; business_id: string; name: string; photo: string | null; avatar_variant: number; avatar_gender: string | null; portal_token: string };

/** Registra la entrada de un socio por su código. Si la membresía no está al día, queda como intento y la pantalla lo avisa. */
async function checkIn(businessId: string, code: string, source: 'reception' | 'phone', now: Date): Promise<CheckInResult> {
  if (!isAccessCode(code)) throw new AppError('MEMBER_CODE', 'errMemberCode');
  const today = bogotaDay(now);
  return transaction(async (client) => {
    const member = (
      await client.query<CheckInMember>(
        `SELECT id, business_id, name, photo, avatar_variant, avatar_gender, portal_token FROM gym_members
          WHERE business_id = $1 AND access_code = $2 AND is_active FOR UPDATE`,
        [businessId, code],
      )
    ).rows[0];
    if (!member) throw new AppError('MEMBER_CODE', 'errMemberCode');
    const memberships = (await client.query<MembershipRow>(`${MEMBERSHIP_SELECT} WHERE ms.member_id = $1`, [member.id])).rows.map(toMembership);
    const state = membershipState(memberships, today);
    const allowed = canEnter(state.status);
    const balance = Number(
      (
        await client.query<{ balance: string | null }>(
          `SELECT (SELECT COALESCE(sum(price_cop), 0) FROM gym_memberships WHERE member_id = $1)
                - (SELECT COALESCE(sum(amount_cop), 0) FROM gym_payments WHERE member_id = $1) AS balance`,
          [member.id],
        )
      ).rows[0]?.balance ?? 0,
    );
    const last = (
      await client.query<{ at: Date }>('SELECT at FROM gym_checkins WHERE member_id = $1 AND allowed ORDER BY at DESC LIMIT 1', [member.id])
    ).rows[0];
    const repeated = allowed && Boolean(last && now.getTime() - last.at.getTime() < REPEAT_CHECKIN_MS);
    if (!repeated) {
      await client.query(
        'INSERT INTO gym_checkins (business_id, member_id, membership_id, at, allowed, status, source) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [businessId, member.id, allowed ? state.currentId : null, now, allowed, state.status, source],
      );
    }
    // La entrada que se acaba de gastar ya cuenta en lo que le queda.
    const after: MembershipState =
      allowed && !repeated && state.visitsLeft !== null ? { ...state, visitsLeft: state.visitsLeft - 1 } : state;
    return {
      memberName: member.name,
      photo: member.photo,
      avatar: memberAvatar(member.id, member.name, member.avatar_variant, member.avatar_gender),
      state: after,
      allowed,
      repeated,
      balance,
      at: now.toISOString(),
      portalToken: source === 'phone' ? member.portal_token : undefined,
    };
  });
}

/** Recepción: la tablet del gimnasio (su enlace secreto) y el código que el socio escribe en el teclado. */
export async function receptionCheckIn(secret: string, code: string, now = new Date()): Promise<CheckInResult> {
  const business = await receptionBusiness(secret);
  if (!business) throw new AppError('NOT_FOUND', 'errGymOff');
  return checkIn(business.id, code, 'reception', now);
}

export async function receptionBusiness(secret: string): Promise<{ id: string; name: string } | null> {
  if (!secret || secret.length > 64) return null;
  const [row] = await query<{ id: string; name: string }>('SELECT id, name FROM businesses WHERE kiosk_secret = $1 AND is_active AND gym_mode', [secret]);
  return row ?? null;
}

/** Desde el celular: el socio escaneó el QR de la tablet (código vigente) y escribió su código. */
export async function phoneCheckIn(slug: string, kioskCode: string, code: string, now = new Date()): Promise<CheckInResult> {
  const [business] = await query<{ id: string; slug: string; kiosk_secret: string }>(
    'SELECT id, slug, kiosk_secret FROM businesses WHERE slug = $1 AND is_active AND gym_mode',
    [slug],
  );
  if (!business) throw new AppError('NOT_FOUND', 'errBusinessMissing');
  if (!kioskCode || kioskCode.length > 64 || !isValidCode(business.kiosk_secret, business.slug, kioskCode, now.getTime())) {
    throw new AppError('CODE_EXPIRED', 'errCodeExpired');
  }
  return checkIn(business.id, code, 'phone', now);
}

/** Entradas de socios entre dos días (hora de Colombia), las más nuevas primero. */
export async function listCheckIns(businessId: string, fromDay: string, toDay: string): Promise<GymCheckIn[]> {
  await requireGym(businessId);
  if (!isDay(fromDay) || !isDay(toDay) || toDay < fromDay) throw new AppError('INVALID', 'errRange');
  const to = addDays(toDay, 1);
  if (addDays(fromDay, MAX_HISTORY_DAYS) < toDay) throw new AppError('INVALID', 'errRangeMax', { max: MAX_HISTORY_DAYS });
  const rows = await query<{
    id: string;
    member_id: string;
    name: string;
    at: Date;
    allowed: boolean;
    status: string;
    source: string;
    avatar_variant: number;
    avatar_gender: string | null;
    has_photo: boolean;
  }>(
    `SELECT c.id, c.member_id, m.name, c.at, c.allowed, c.status, c.source, m.avatar_variant, m.avatar_gender, m.photo IS NOT NULL AS has_photo
       FROM gym_checkins c JOIN gym_members m ON m.id = c.member_id
      WHERE c.business_id = $1 AND c.at >= $2::date::timestamp AT TIME ZONE 'America/Bogota'
        AND c.at < $3::date::timestamp AT TIME ZONE 'America/Bogota'
      ORDER BY c.at DESC LIMIT 2000`,
    [businessId, fromDay, to],
  );
  return rows.map((r) => ({
    id: r.id,
    memberId: r.member_id,
    memberName: r.name,
    at: r.at.toISOString(),
    allowed: r.allowed,
    status: r.status,
    source: r.source,
    avatar: memberAvatar(r.member_id, r.name, r.avatar_variant, r.avatar_gender),
    hasPhoto: r.has_photo,
  }));
}

// ───────── rutinas ─────────

const toExercises = (value: unknown): Exercise[] =>
  Array.isArray(value)
    ? value.map((e) => ({
        name: String(e?.name ?? ''),
        sets: typeof e?.sets === 'number' ? e.sets : null,
        reps: String(e?.reps ?? ''),
        rest: typeof e?.rest === 'number' ? e.rest : null,
        notes: String(e?.notes ?? ''),
      }))
    : [];

export async function listRoutines(businessId: string): Promise<GymRoutine[]> {
  if (!isUuid(businessId)) return [];
  const rows = await query<{ id: string; name: string; notes: string | null; exercises: unknown; members: string }>(
    `SELECT r.id, r.name, r.notes, r.exercises, (SELECT count(DISTINCT member_id) FROM gym_member_routines a WHERE a.routine_id = r.id) AS members
       FROM gym_routines r WHERE r.business_id = $1 ORDER BY r.name`,
    [businessId],
  );
  return rows.map((r) => ({ id: r.id, name: r.name, notes: r.notes, exercises: toExercises(r.exercises), members: Number(r.members) }));
}

/** Filas del formulario → ejercicios. Las filas sin nombre se ignoran. */
export function cleanExercises(rows: { name: string; sets: string; reps: string; rest: string; notes: string }[]): Exercise[] {
  const list: Exercise[] = [];
  for (const row of rows) {
    const name = row.name.trim().replace(/\s+/g, ' ');
    if (!name) continue;
    if (name.length > 80) throw new AppError('INVALID', 'errExerciseName');
    const sets = row.sets.trim() ? Number(row.sets) : null;
    if (sets !== null && (!Number.isInteger(sets) || sets < 1 || sets > 20)) throw new AppError('INVALID', 'errExerciseSets', { name });
    const rest = row.rest.trim() ? Number(row.rest) : null;
    if (rest !== null && (!Number.isInteger(rest) || rest < 0 || rest > 900)) throw new AppError('INVALID', 'errExerciseRest', { name });
    list.push({ name, sets, reps: row.reps.trim().slice(0, 20), rest, notes: row.notes.trim().replace(/\s+/g, ' ').slice(0, 120) });
  }
  if (list.length === 0) throw new AppError('INVALID', 'errRoutineEmpty');
  if (list.length > MAX_EXERCISES) throw new AppError('INVALID', 'errRoutineMax', { max: MAX_EXERCISES });
  return list;
}

export async function saveRoutine(businessId: string, routineId: string | null, input: { name: string; notes?: string; exercises: Exercise[] }): Promise<string> {
  await requireGym(businessId);
  const name = cleanName(input.name, 'errRoutineName', 80);
  const notes = cleanText(input.notes, 500);
  if (input.exercises.length === 0) throw new AppError('INVALID', 'errRoutineEmpty');
  if (routineId) {
    if (!isUuid(routineId)) throw new AppError('NOT_FOUND', 'errRoutineNotFound');
    const rows = await query('UPDATE gym_routines SET name = $1, notes = $2, exercises = $3 WHERE id = $4 AND business_id = $5 RETURNING id', [
      name,
      notes,
      JSON.stringify(input.exercises),
      routineId,
      businessId,
    ]);
    if (rows.length === 0) throw new AppError('NOT_FOUND', 'errRoutineNotFound');
    return routineId;
  }
  const [row] = await query<{ id: string }>('INSERT INTO gym_routines (business_id, name, notes, exercises) VALUES ($1, $2, $3, $4) RETURNING id', [
    businessId,
    name,
    notes,
    JSON.stringify(input.exercises),
  ]);
  return row.id;
}

/** Borra la rutina; los socios que la tenían quedan sin rutina esos días. */
export async function deleteRoutine(businessId: string, routineId: string) {
  await requireGym(businessId);
  if (!isUuid(routineId)) throw new AppError('NOT_FOUND', 'errRoutineNotFound');
  const rows = await query('DELETE FROM gym_routines WHERE id = $1 AND business_id = $2 RETURNING id', [routineId, businessId]);
  if (rows.length === 0) throw new AppError('NOT_FOUND', 'errRoutineNotFound');
}

/** La semana del socio: qué rutina le toca cada día (vacío = descanso). Reemplaza la anterior. */
export async function assignRoutines(businessId: string, memberId: string, schedule: Partial<Record<Weekday, string>>) {
  await requireGym(businessId);
  if (!isUuid(memberId)) throw new AppError('NOT_FOUND', 'errMemberNotFound');
  await transaction(async (client) => {
    const member = (await client.query('SELECT id FROM gym_members WHERE id = $1 AND business_id = $2 FOR UPDATE', [memberId, businessId])).rows[0];
    if (!member) throw new AppError('NOT_FOUND', 'errMemberNotFound');
    const ids = [...new Set(Object.values(schedule).filter((v): v is string => Boolean(v)))];
    if (ids.some((id) => !isUuid(id))) throw new AppError('NOT_FOUND', 'errRoutineNotFound');
    if (ids.length) {
      const found = await client.query('SELECT id FROM gym_routines WHERE business_id = $1 AND id = ANY($2::uuid[])', [businessId, ids]);
      if (found.rowCount !== ids.length) throw new AppError('NOT_FOUND', 'errRoutineNotFound');
    }
    await client.query('DELETE FROM gym_member_routines WHERE member_id = $1', [memberId]);
    for (const day of WEEKDAYS) {
      const routineId = schedule[day];
      if (routineId) await client.query('INSERT INTO gym_member_routines (member_id, weekday, routine_id) VALUES ($1, $2, $3)', [memberId, day, routineId]);
    }
  });
}

// ───────── página del socio (celular) ─────────

export type MemberPortal = {
  gymName: string;
  member: Pick<GymMember, 'id' | 'name' | 'goal' | 'photo' | 'avatar' | 'accessCode' | 'state' | 'balance'>;
  today: string;
  todayWeekday: Weekday;
  /** La semana: rutina de cada día (o null = descanso). */
  week: { weekday: Weekday; routine: { name: string; notes: string | null; exercises: Exercise[] } | null }[];
  /** Entradas de los últimos 30 días. */
  checkIns: string[];
  daysThisMonth: number;
};

/** Lo que ve el socio en su celular con su enlace secreto. */
export async function getMemberPortal(token: string, now = new Date()): Promise<MemberPortal | null> {
  if (!token || token.length > 64) return null;
  const [row] = await query<MemberRow & { gym_name: string }>(
    `SELECT m.id, m.business_id, m.name, m.phone, m.document, m.birth_date::text AS birth_date, m.goal, m.notes, m.photo, m.access_code,
            m.portal_token, m.avatar_variant, m.avatar_gender, m.is_active, b.name AS gym_name
       FROM gym_members m JOIN businesses b ON b.id = m.business_id
      WHERE m.portal_token = $1 AND m.is_active AND b.is_active AND b.gym_mode`,
    [token],
  );
  if (!row) return null;
  const today = bogotaDay(now);
  const member = await loadMember(row, today);
  const routines = await listRoutines(row.business_id);
  const byId = new Map(routines.map((r) => [r.id, r]));
  const since = addDays(today, -29);
  const checkIns = member.checkIns.filter((c) => c.allowed && bogotaDay(new Date(c.at)) >= since).map((c) => c.at);
  const monthStart = `${today.slice(0, 8)}01`;
  const daysThisMonth = new Set(member.checkIns.filter((c) => c.allowed).map((c) => bogotaDay(new Date(c.at))).filter((d) => d >= monthStart)).size;
  return {
    gymName: row.gym_name,
    member: {
      id: member.id,
      name: member.name,
      goal: member.goal,
      photo: member.photo,
      avatar: member.avatar,
      accessCode: member.accessCode,
      state: member.state,
      balance: member.balance,
    },
    today,
    todayWeekday: weekdayOf(today),
    week: WEEKDAYS.map((weekday) => {
      const routine = member.schedule[weekday] ? byId.get(member.schedule[weekday]!) : undefined;
      return { weekday, routine: routine ? { name: routine.name, notes: routine.notes, exercises: routine.exercises } : null };
    }),
    checkIns,
    daysThisMonth,
  };
}
