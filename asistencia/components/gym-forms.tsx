'use client';

import { useActionState, useRef, useState, type ReactNode } from 'react';
import {
  addMembershipAction,
  addPaymentAction,
  assignRoutinesAction,
  saveMemberAction,
  savePlanAction,
  saveRoutineAction,
} from '@/app/gym-actions';
import { t, type Lang } from '@/lib/i18n';
import { goalKey, methodKey, weekdayKey } from './gym-ui';
import { GOALS, PAY_METHODS, ROUTINE_ROWS, WEEKDAYS, formatCop, type Exercise, type Weekday } from '@/lib/gym';
import type { GymMember, GymMembership, GymPlan, GymRoutine } from '@/lib/gym-store';
import { SubmitButton } from './submit-button';
import { Alert, CheckField, Field, inputClass, quietButton } from './ui';

const selectClass =
  'w-full rounded-2xl border border-white/70 bg-white/70 px-4 py-3 text-[15px] text-foreground focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-[var(--ring)]';


function Select({ label, name, children, defaultValue, required, hint }: { label: string; name: string; children: ReactNode; defaultValue?: string; required?: boolean; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={name} className="text-sm font-medium text-foreground">
        {label}
      </label>
      <select id={name} name={name} defaultValue={defaultValue} required={required} className={selectClass}>
        {children}
      </select>
      {hint ? <p className="text-[13px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** Sección que se abre y se cierra; arranca abierta o cerrada, y después la maneja la persona (no se cierra sola al guardar). */
export function Collapsible({ title, initiallyOpen, children }: { title: string; initiallyOpen: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <details className="mt-4 rounded-2xl bg-white/45 p-4" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-[14.5px] font-medium text-primary">{title}</summary>
      <div className="mt-4">{children}</div>
    </details>
  );
}

/** Botón que pregunta antes de enviar (borrar, cambiar enlace…). */
export function ConfirmButton({
  action,
  fields,
  confirm,
  children,
  className = 'text-[13px] text-muted-foreground transition hover:text-destructive',
}: {
  action: (formData: FormData) => Promise<void>;
  fields: Record<string, string>;
  confirm: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (!window.confirm(confirm)) event.preventDefault();
      }}
    >
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <button type="submit" className={className}>
        {children}
      </button>
    </form>
  );
}

export function CopyButton({ value, lang, label }: { value: string; lang: Lang; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={quietButton}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 2_000);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? t(lang, 'copied') : (label ?? t(lang, 'copyLink'))}
    </button>
  );
}

// ───────── foto ─────────

/** Achica la foto en el navegador (máx. 320 px, JPEG): así pesa unos 20–40 KB y no hay que guardar archivos. */
async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const size = Math.min(320, side);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas');
    // Recorte cuadrado del centro.
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function PhotoInput({ current, lang }: { current: string | null; lang: Lang }) {
  const [photo, setPhoto] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const [problem, setProblem] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const shown = changed ? photo : current;
  return (
    <div className="space-y-2">
      <span className="text-sm font-medium text-foreground">{t(lang, 'gymPhoto')}</span>
      <div className="flex flex-wrap items-center gap-3">
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element -- vista previa local
          <img src={shown} alt="" className="size-16 rounded-2xl object-cover ring-1 ring-black/10" />
        ) : (
          <span className="flex size-16 items-center justify-center rounded-2xl bg-white/60 text-[12px] text-muted-foreground">{t(lang, 'gymNoPhoto')}</span>
        )}
        <label className={`${quietButton} cursor-pointer`}>
          {shown ? t(lang, 'gymChangePhoto') : t(lang, 'gymAddPhoto')}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="user"
            className="sr-only"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              try {
                setPhoto(await shrink(file));
                setChanged(true);
                setProblem(false);
              } catch {
                setProblem(true);
              }
            }}
          />
        </label>
        {shown ? (
          <button
            type="button"
            className="text-[13px] text-muted-foreground hover:text-destructive"
            onClick={() => {
              setPhoto(null);
              setChanged(true);
              if (fileRef.current) fileRef.current.value = '';
            }}
          >
            {t(lang, 'gymRemovePhoto')}
          </button>
        ) : null}
      </div>
      <input type="hidden" name="photo" value={changed ? (photo ?? '') : ''} />
      <input type="hidden" name="photoChanged" value={changed ? '1' : '0'} />
      {problem ? <p className="text-[13px] text-destructive">{t(lang, 'errMemberPhoto')}</p> : <p className="text-[13px] text-muted-foreground">{t(lang, 'gymPhotoHint')}</p>}
    </div>
  );
}

// ───────── socio ─────────

/** Agregar un socio (sin `member`) o editar sus datos. */
export function MemberForm({ businessId, member, photoSrc, lang }: { businessId: string; member?: GymMember; photoSrc?: string | null; lang: Lang }) {
  const [state, action] = useActionState(saveMemberAction, undefined);
  const v = state?.values;
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="businessId" value={businessId} />
      {member ? <input type="hidden" name="memberId" value={member.id} /> : null}
      <Field label={t(lang, 'name')} name="name" required minLength={2} maxLength={120} defaultValue={v?.name ?? member?.name ?? ''} autoComplete="off" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t(lang, 'gymPhone')} name="phone" type="tel" inputMode="tel" maxLength={30} defaultValue={v?.phone ?? member?.phone ?? ''} placeholder="300 123 4567" />
        <Field label={t(lang, 'gymDocument')} name="document" maxLength={30} defaultValue={v?.document ?? member?.document ?? ''} />
        <Field label={t(lang, 'gymBirthDate')} name="birthDate" type="date" defaultValue={v?.birthDate ?? member?.birthDate ?? ''} />
        <Select label={t(lang, 'gymGoal')} name="goal" defaultValue={v?.goal ?? member?.goal ?? ''}>
          <option value="">—</option>
          {GOALS.map((goal) => (
            <option key={goal} value={goal}>
              {t(lang, goalKey(goal))}
            </option>
          ))}
        </Select>
      </div>
      <Field
        label={t(lang, 'gymAccessCode')}
        name="accessCode"
        inputMode="numeric"
        pattern="\d{4,8}"
        maxLength={8}
        required={Boolean(member)}
        defaultValue={v?.accessCode ?? member?.accessCode ?? ''}
        hint={member ? t(lang, 'gymAccessCodeHintEdit') : t(lang, 'gymAccessCodeHint')}
      />
      <div className="space-y-1.5">
        <label htmlFor="notes" className="text-sm font-medium text-foreground">
          {t(lang, 'gymNotes')}
        </label>
        <textarea id="notes" name="notes" rows={2} maxLength={1000} defaultValue={v?.notes ?? member?.notes ?? ''} className={inputClass} placeholder={t(lang, 'gymNotesPlaceholder')} />
      </div>
      <PhotoInput current={photoSrc ?? null} lang={lang} />
      {member ? (
        <CheckField label={t(lang, 'gymMemberActive')} name="isActive" defaultChecked={v ? v.isActive === 'on' : member.isActive} hint={t(lang, 'gymMemberActiveHint')} />
      ) : null}
      {state?.error ? <Alert>{state.error}</Alert> : null}
      {state?.ok ? <Alert tone="ok">{t(lang, 'changesSaved')}</Alert> : null}
      <SubmitButton pendingText={t(lang, 'saving')}>{member ? t(lang, 'saveChanges') : t(lang, 'gymAddMember')}</SubmitButton>
    </form>
  );
}

// ───────── planes ─────────

export function PlanForm({ businessId, plan, lang }: { businessId: string; plan?: GymPlan; lang: Lang }) {
  const [state, action] = useActionState(savePlanAction, undefined);
  const v = state?.values;
  const formKey = plan ? plan.id : `new-${state?.ok ?? 0}`;
  return (
    <form key={formKey} action={action} className="space-y-4">
      <input type="hidden" name="businessId" value={businessId} />
      {plan ? <input type="hidden" name="planId" value={plan.id} /> : null}
      <Field label={t(lang, 'gymPlanName')} name="name" required minLength={2} maxLength={80} defaultValue={v?.name ?? plan?.name ?? ''} placeholder={t(lang, 'gymPlanNamePlaceholder')} />
      <div className="grid grid-cols-2 gap-3">
        <Field
          label={t(lang, 'gymPlanDays')}
          name="durationDays"
          type="number"
          min={1}
          max={730}
          required
          defaultValue={v?.durationDays ?? (plan ? String(plan.durationDays) : '30')}
        />
        <Field label={t(lang, 'gymPlanPrice')} name="price" inputMode="numeric" required defaultValue={v?.price ?? (plan ? formatCop(plan.priceCop).replace('$ ', '') : '')} placeholder="120.000" />
      </div>
      <Field
        label={t(lang, 'gymPlanVisits')}
        name="visits"
        type="number"
        min={1}
        max={1000}
        defaultValue={v?.visits ?? (plan?.visits ? String(plan.visits) : '')}
        hint={t(lang, 'gymPlanVisitsHint')}
      />
      {plan ? <CheckField label={t(lang, 'gymPlanActive')} name="isActive" defaultChecked={v ? v.isActive === 'on' : plan.isActive} hint={t(lang, 'gymPlanActiveHint')} /> : null}
      {state?.error ? <Alert>{state.error}</Alert> : null}
      {state?.ok ? <Alert tone="ok">{plan ? t(lang, 'changesSaved') : t(lang, 'gymPlanAdded')}</Alert> : null}
      <SubmitButton pendingText={t(lang, 'saving')}>{plan ? t(lang, 'saveChanges') : t(lang, 'gymAddPlan')}</SubmitButton>
    </form>
  );
}

// ───────── membresía y pagos ─────────

export function MembershipForm({ businessId, memberId, plans, suggestedStart, lang }: { businessId: string; memberId: string; plans: GymPlan[]; suggestedStart: string; lang: Lang }) {
  const [state, action] = useActionState(addMembershipAction, undefined);
  const v = state?.values;
  const active = plans.filter((p) => p.isActive);
  if (active.length === 0) return <p className="text-[14px] text-muted-foreground">{t(lang, 'gymNoPlansYet')}</p>;
  return (
    <form key={`ms-${state?.ok ?? 0}`} action={action} className="space-y-4">
      <input type="hidden" name="businessId" value={businessId} />
      <input type="hidden" name="memberId" value={memberId} />
      <Select label={t(lang, 'gymPlan')} name="planId" required defaultValue={v?.planId ?? active[0].id}>
        {active.map((plan) => (
          <option key={plan.id} value={plan.id}>
            {plan.name} · {formatCop(plan.priceCop)}
          </option>
        ))}
      </Select>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t(lang, 'gymStartsOnLabel')} name="startsOn" type="date" required defaultValue={v?.startsOn ?? suggestedStart} />
        <Field label={t(lang, 'gymPriceOverride')} name="price" inputMode="numeric" defaultValue={v?.price ?? ''} placeholder={t(lang, 'gymPriceOverridePlaceholder')} />
      </div>
      <Select label={t(lang, 'gymPayNow')} name="payNow" defaultValue={v?.payNow ?? 'cash'} hint={t(lang, 'gymPayNowHint')}>
        {PAY_METHODS.map((method) => (
          <option key={method} value={method}>
            {t(lang, 'gymPaidWith', { method: t(lang, methodKey(method)) })}
          </option>
        ))}
        <option value="">{t(lang, 'gymNotPaidYet')}</option>
      </Select>
      {state?.error ? <Alert>{state.error}</Alert> : null}
      {state?.ok ? <Alert tone="ok">{t(lang, 'gymMembershipAdded')}</Alert> : null}
      <SubmitButton pendingText={t(lang, 'saving')}>{t(lang, 'gymAddMembership')}</SubmitButton>
    </form>
  );
}

export function PaymentForm({
  businessId,
  memberId,
  memberships,
  suggestedAmount,
  today,
  lang,
}: {
  businessId: string;
  memberId: string;
  memberships: GymMembership[];
  suggestedAmount: number;
  today: string;
  lang: Lang;
}) {
  const [state, action] = useActionState(addPaymentAction, undefined);
  const v = state?.values;
  return (
    <form key={`pay-${state?.ok ?? 0}`} action={action} className="space-y-4">
      <input type="hidden" name="businessId" value={businessId} />
      <input type="hidden" name="memberId" value={memberId} />
      <div className="grid grid-cols-2 gap-3">
        <Field
          label={t(lang, 'gymAmount')}
          name="amount"
          inputMode="numeric"
          required
          defaultValue={v?.amount ?? (suggestedAmount > 0 ? formatCop(suggestedAmount).replace('$ ', '') : '')}
          placeholder="120.000"
        />
        <Field label={t(lang, 'gymPaidOn')} name="paidOn" type="date" required max={today} defaultValue={v?.paidOn ?? today} />
      </div>
      <Select label={t(lang, 'gymMethod')} name="method" required defaultValue={v?.method ?? 'cash'}>
        {PAY_METHODS.map((method) => (
          <option key={method} value={method}>
            {t(lang, methodKey(method))}
          </option>
        ))}
      </Select>
      {memberships.length ? (
        <Select label={t(lang, 'gymForMembership')} name="membershipId" defaultValue={v?.membershipId ?? memberships[0].id}>
          {memberships.map((m) => (
            <option key={m.id} value={m.id}>
              {m.planName} · {m.startsOn} → {m.endsOn}
            </option>
          ))}
          <option value="">—</option>
        </Select>
      ) : null}
      <Field label={t(lang, 'gymPaymentNote')} name="note" maxLength={200} defaultValue={v?.note ?? ''} placeholder={t(lang, 'gymPaymentNotePlaceholder')} />
      {state?.error ? <Alert>{state.error}</Alert> : null}
      {state?.ok ? <Alert tone="ok">{t(lang, 'gymPaymentAdded')}</Alert> : null}
      <SubmitButton pendingText={t(lang, 'saving')}>{t(lang, 'gymAddPayment')}</SubmitButton>
    </form>
  );
}

// ───────── rutinas ─────────

const smallInput =
  'w-full rounded-xl border border-white/70 bg-white/70 px-2.5 py-2 text-[14px] text-foreground placeholder:text-muted-foreground/60 focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-[var(--ring)]';

export function RoutineForm({ businessId, routine, lang }: { businessId: string; routine?: GymRoutine; lang: Lang }) {
  const [state, action] = useActionState(saveRoutineAction, undefined);
  const v = state?.values;
  const exercises: Partial<Exercise>[] = routine?.exercises ?? [];
  const [rows, setRows] = useState(Math.min(ROUTINE_ROWS, Math.max(5, exercises.length + 1)));
  const formKey = routine ? routine.id : `new-${state?.ok ?? 0}`;
  const val = (key: string, fallback: string | number | null | undefined) => v?.[key] ?? (fallback === null || fallback === undefined ? '' : String(fallback));
  return (
    <form key={formKey} action={action} className="space-y-4">
      <input type="hidden" name="businessId" value={businessId} />
      {routine ? <input type="hidden" name="routineId" value={routine.id} /> : null}
      <Field label={t(lang, 'gymRoutineName')} name="name" required minLength={2} maxLength={80} defaultValue={val('name', routine?.name)} placeholder={t(lang, 'gymRoutineNamePlaceholder')} />
      <Field label={t(lang, 'gymRoutineNotes')} name="notes" maxLength={500} defaultValue={val('notes', routine?.notes)} placeholder={t(lang, 'gymRoutineNotesPlaceholder')} />
      <div className="space-y-2">
        <div className="hidden grid-cols-[minmax(0,2.2fr)_64px_80px_72px_minmax(0,1.4fr)] gap-2 px-1 text-[12px] font-semibold text-muted-foreground sm:grid">
          <span>{t(lang, 'gymExercise')}</span>
          <span>{t(lang, 'gymSets')}</span>
          <span>{t(lang, 'gymReps')}</span>
          <span>{t(lang, 'gymRest')}</span>
          <span>{t(lang, 'gymExerciseNotes')}</span>
        </div>
        {Array.from({ length: ROUTINE_ROWS }, (_, i) => i).map((i) => {
          const e = exercises[i] ?? {};
          return (
            <div key={i} className={`grid grid-cols-[minmax(0,1fr)_64px_80px] gap-2 rounded-2xl bg-white/40 p-2 sm:grid-cols-[minmax(0,2.2fr)_64px_80px_72px_minmax(0,1.4fr)] sm:bg-transparent sm:p-0 ${i < rows ? '' : 'hidden'}`}>
              <input aria-label={`${t(lang, 'gymExercise')} ${i + 1}`} name={`ex${i}`} maxLength={80} defaultValue={val(`ex${i}`, e.name)} placeholder={i === 0 ? t(lang, 'gymExercisePlaceholder') : ''} className={smallInput} />
              <input aria-label={t(lang, 'gymSets')} name={`sets${i}`} inputMode="numeric" maxLength={2} defaultValue={val(`sets${i}`, e.sets)} placeholder={i === 0 ? '4' : ''} className={smallInput} />
              <input aria-label={t(lang, 'gymReps')} name={`reps${i}`} maxLength={20} defaultValue={val(`reps${i}`, e.reps)} placeholder={i === 0 ? '10-12' : ''} className={smallInput} />
              <input aria-label={t(lang, 'gymRest')} name={`rest${i}`} inputMode="numeric" maxLength={3} defaultValue={val(`rest${i}`, e.rest)} placeholder={i === 0 ? '90' : ''} className={`${smallInput} col-span-1`} />
              <input aria-label={t(lang, 'gymExerciseNotes')} name={`exNotes${i}`} maxLength={120} defaultValue={val(`exNotes${i}`, e.notes)} className={`${smallInput} col-span-2 sm:col-span-1`} />
            </div>
          );
        })}
        {rows < ROUTINE_ROWS ? (
          <button type="button" className="text-[13.5px] font-medium text-primary hover:underline" onClick={() => setRows((n) => Math.min(ROUTINE_ROWS, n + 3))}>
            {t(lang, 'gymMoreExercises')}
          </button>
        ) : null}
        <p className="text-[12.5px] text-muted-foreground">{t(lang, 'gymRoutineHint')}</p>
      </div>
      {state?.error ? <Alert>{state.error}</Alert> : null}
      {state?.ok ? <Alert tone="ok">{routine ? t(lang, 'changesSaved') : t(lang, 'gymRoutineAdded')}</Alert> : null}
      <SubmitButton pendingText={t(lang, 'saving')}>{routine ? t(lang, 'saveChanges') : t(lang, 'gymAddRoutine')}</SubmitButton>
    </form>
  );
}

/** Qué rutina le toca al socio cada día de la semana. */
export function ScheduleForm({ businessId, member, routines, lang }: { businessId: string; member: GymMember; routines: GymRoutine[]; lang: Lang }) {
  const [state, action] = useActionState(assignRoutinesAction, undefined);
  const v = state?.values;
  if (routines.length === 0) return <p className="text-[14px] text-muted-foreground">{t(lang, 'gymNoRoutinesYet')}</p>;
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="businessId" value={businessId} />
      <input type="hidden" name="memberId" value={member.id} />
      <div className="grid gap-2 sm:grid-cols-2">
        {WEEKDAYS.map((day) => (
          <label key={day} className="flex items-center gap-3 rounded-2xl bg-white/45 px-3 py-2">
            <span className="w-24 shrink-0 text-[14px] font-medium text-foreground">{t(lang, weekdayKey(day))}</span>
            <select name={`day${day}`} defaultValue={v?.[`day${day}`] ?? member.schedule[day as Weekday] ?? ''} className={smallInput}>
              <option value="">{t(lang, 'gymRestDay')}</option>
              {routines.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {state?.error ? <Alert>{state.error}</Alert> : null}
      {state?.ok ? <Alert tone="ok">{t(lang, 'gymScheduleSaved')}</Alert> : null}
      <SubmitButton pendingText={t(lang, 'saving')}>{t(lang, 'gymSaveSchedule')}</SubmitButton>
    </form>
  );
}
