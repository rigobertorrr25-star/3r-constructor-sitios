'use server';

// Acciones del modo gimnasio. Las del panel las puede hacer el administrador o un jefe del negocio con permiso
// de gimnasio; las de recepción y celular no tienen sesión (van con el enlace de la tablet o el QR vigente).
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireAdmin, requireGymManager } from '@/lib/auth';
import { t } from '@/lib/i18n';
import { getLang } from '@/lib/lang';
import { allow, clientIp } from '@/lib/rate-limit';
import { ROUTINE_ROWS, WEEKDAYS, isPayMethod, parseCop, type Weekday } from '@/lib/gym';
import {
  addMembership,
  addPayment,
  assignRoutines,
  cleanExercises,
  createMember,
  createPlan,
  deleteMember,
  deleteMembership,
  deletePayment,
  deleteRoutine,
  phoneCheckIn,
  receptionCheckIn,
  rotatePortal,
  saveRoutine,
  setGymMode,
  updateMember,
  updatePlan,
  type CheckInResult,
} from '@/lib/gym-store';
import { AppError, setManagerGym } from '@/lib/store';
import type { FormState } from './actions';

const text = (formData: FormData, name: string) => String(formData.get(name) ?? '').trim();

function fail(error: string, formData: FormData): FormState {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === 'string' && key !== 'photo' && !key.startsWith('$ACTION')) values[key] = value;
  }
  return { error, values };
}

async function messageOf(error: unknown) {
  const lang = await getLang();
  if (error instanceof AppError) return t(lang, error.key, error.vars);
  console.error(error);
  return t(lang, 'errGeneric');
}

const gymPath = (businessId: string) => `/panel/${businessId}/gimnasio`;
const refresh = (businessId: string) => revalidatePath(gymPath(businessId), 'layout');

/** Un número entero escrito en el formulario; vacío = null. */
const intOrNull = (value: string) => (value ? (/^\d+$/.test(value) ? Number(value) : NaN) : null);

// ───────── encender el modo gimnasio (solo el administrador) ─────────

export async function setGymModeAction(formData: FormData) {
  await requireAdmin();
  const businessId = text(formData, 'businessId');
  await setGymMode(businessId, formData.get('on') === '1');
  revalidatePath(`/panel/${businessId}`, 'layout');
}

export async function setManagerGymAction(formData: FormData) {
  await requireAdmin();
  const businessId = text(formData, 'businessId');
  await setManagerGym(businessId, text(formData, 'managerId'), formData.get('canGym') === '1');
  revalidatePath(`/panel/${businessId}`);
}

// ───────── socios ─────────

export async function saveMemberAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const businessId = text(formData, 'businessId');
  await requireGymManager(businessId);
  const memberId = text(formData, 'memberId');
  const photoField = formData.get('photo');
  const input = {
    name: text(formData, 'name'),
    phone: text(formData, 'phone'),
    document: text(formData, 'document'),
    birthDate: text(formData, 'birthDate'),
    goal: text(formData, 'goal'),
    notes: text(formData, 'notes'),
    accessCode: text(formData, 'accessCode'),
    isActive: memberId ? formData.get('isActive') === 'on' : true,
    // El campo de la foto solo viene si se eligió o se quitó una.
    photo: typeof photoField === 'string' && formData.get('photoChanged') === '1' ? photoField : undefined,
  };
  let id = memberId;
  try {
    if (memberId) await updateMember(businessId, memberId, input);
    else id = await createMember(businessId, input);
  } catch (error) {
    return fail(await messageOf(error), formData);
  }
  refresh(businessId);
  if (!memberId) redirect(`${gymPath(businessId)}/socio/${id}?nuevo=1`);
  return { ok: Date.now() };
}

export async function rotatePortalAction(formData: FormData) {
  const businessId = text(formData, 'businessId');
  await requireGymManager(businessId);
  await rotatePortal(businessId, text(formData, 'memberId'));
  refresh(businessId);
}

export async function deleteMemberAction(formData: FormData) {
  const businessId = text(formData, 'businessId');
  await requireGymManager(businessId);
  await deleteMember(businessId, text(formData, 'memberId'));
  refresh(businessId);
  redirect(`${gymPath(businessId)}?vista=socios`);
}

// ───────── planes ─────────

export async function savePlanAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const businessId = text(formData, 'businessId');
  await requireGymManager(businessId);
  const planId = text(formData, 'planId');
  const input = {
    name: text(formData, 'name'),
    durationDays: Number(text(formData, 'durationDays')),
    priceCop: parseCop(text(formData, 'price')),
    visits: intOrNull(text(formData, 'visits')),
    isActive: planId ? formData.get('isActive') === 'on' : true,
  };
  try {
    if (planId) await updatePlan(businessId, planId, input);
    else await createPlan(businessId, input);
  } catch (error) {
    return fail(await messageOf(error), formData);
  }
  refresh(businessId);
  return { ok: Date.now() };
}

// ───────── membresías y pagos ─────────

export async function addMembershipAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const businessId = text(formData, 'businessId');
  await requireGymManager(businessId);
  const priceText = text(formData, 'price');
  const price = priceText ? parseCop(priceText) : null;
  if (priceText && price === null) return fail(await messageOf(new AppError('INVALID', 'errAmount')), formData);
  const payNow = text(formData, 'payNow');
  try {
    await addMembership(businessId, text(formData, 'memberId'), {
      planId: text(formData, 'planId'),
      startsOn: text(formData, 'startsOn'),
      priceCop: price,
      payNow: isPayMethod(payNow) ? payNow : null,
    });
  } catch (error) {
    return fail(await messageOf(error), formData);
  }
  refresh(businessId);
  return { ok: Date.now() };
}

export async function deleteMembershipAction(formData: FormData) {
  const businessId = text(formData, 'businessId');
  await requireGymManager(businessId);
  await deleteMembership(businessId, text(formData, 'membershipId'));
  refresh(businessId);
}

export async function addPaymentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const businessId = text(formData, 'businessId');
  await requireGymManager(businessId);
  try {
    await addPayment(businessId, text(formData, 'memberId'), {
      amount: parseCop(text(formData, 'amount')),
      method: text(formData, 'method'),
      paidOn: text(formData, 'paidOn'),
      note: text(formData, 'note'),
      membershipId: text(formData, 'membershipId'),
    });
  } catch (error) {
    return fail(await messageOf(error), formData);
  }
  refresh(businessId);
  return { ok: Date.now() };
}

export async function deletePaymentAction(formData: FormData) {
  const businessId = text(formData, 'businessId');
  await requireGymManager(businessId);
  await deletePayment(businessId, text(formData, 'paymentId'));
  refresh(businessId);
}

// ───────── rutinas ─────────

export async function saveRoutineAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const businessId = text(formData, 'businessId');
  await requireGymManager(businessId);
  const rows = Array.from({ length: ROUTINE_ROWS }, (_, i) => ({
    name: text(formData, `ex${i}`),
    sets: text(formData, `sets${i}`),
    reps: text(formData, `reps${i}`),
    rest: text(formData, `rest${i}`),
    notes: text(formData, `exNotes${i}`),
  }));
  try {
    await saveRoutine(businessId, text(formData, 'routineId') || null, {
      name: text(formData, 'name'),
      notes: text(formData, 'notes'),
      exercises: cleanExercises(rows),
    });
  } catch (error) {
    return fail(await messageOf(error), formData);
  }
  refresh(businessId);
  return { ok: Date.now() };
}

export async function deleteRoutineAction(formData: FormData) {
  const businessId = text(formData, 'businessId');
  await requireGymManager(businessId);
  await deleteRoutine(businessId, text(formData, 'routineId'));
  refresh(businessId);
}

export async function assignRoutinesAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const businessId = text(formData, 'businessId');
  await requireGymManager(businessId);
  const schedule: Partial<Record<Weekday, string>> = {};
  for (const day of WEEKDAYS) schedule[day] = text(formData, `day${day}`);
  try {
    await assignRoutines(businessId, text(formData, 'memberId'), schedule);
  } catch (error) {
    return fail(await messageOf(error), formData);
  }
  refresh(businessId);
  return { ok: Date.now() };
}

// ───────── entrada del socio (sin sesión) ─────────

export type CheckInState = { error?: string; result?: CheckInResult; n?: number } | undefined;

/** Teclado de la tablet de recepción. */
export async function receptionCheckInAction(_prev: CheckInState, formData: FormData): Promise<CheckInState> {
  const secret = text(formData, 'secret');
  // Hora pico: varios socios seguidos en la misma tablet; el freno es contra probar códigos al azar.
  if (!allow(`gym-reception:${secret}`, 40, 60_000)) return { error: t(await getLang(), 'errTooManyAttempts'), n: Date.now() };
  try {
    return { result: await receptionCheckIn(secret, text(formData, 'code')), n: Date.now() };
  } catch (error) {
    return { error: await messageOf(error), n: Date.now() };
  }
}

/** Celular del socio: escaneó el QR de la tablet y escribe su código. */
export async function phoneCheckInAction(_prev: CheckInState, formData: FormData): Promise<CheckInState> {
  if (!allow(`gym-phone:${await clientIp()}`, 20, 60_000)) return { error: t(await getLang(), 'errTooManyAttempts'), n: Date.now() };
  try {
    return { result: await phoneCheckIn(text(formData, 'slug'), text(formData, 'kiosk'), text(formData, 'code')), n: Date.now() };
  } catch (error) {
    return { error: await messageOf(error), n: Date.now() };
  }
}
