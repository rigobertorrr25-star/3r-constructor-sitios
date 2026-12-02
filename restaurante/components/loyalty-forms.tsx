'use client';

// Puntos de fidelidad (2 dic 2026): anotar el cliente de la cuenta, canjear puntos y la configuración del dueño.
import { redeemPointsAction, saveLoyaltyAction, setSessionCustomerAction } from '@/app/actions';
import { formatCop } from '@/lib/format';
import { ActionForm } from './form-state';
import { SubmitButton } from './submit-button';
import { Field, card } from './ui';
import { useT } from './i18n';

type Data = {
  settings: { every: number; value: number };
  customer: { id: string; name: string; phone: string; points: number } | null;
  earned: number;
  redeemed: number;
};

/** En el cobro de una mesa: quién es el cliente (por teléfono), sus puntos y canjear. */
export function LoyaltyPanel({ sessionId, data, closed, balance }: { sessionId: string; data: Data; closed: boolean; balance: number }) {
  const t = useT();
  const { settings, customer } = data;
  const preview = settings.every ? Math.floor(balance / settings.every) : 0;
  return (
    <section className={`${card} mb-5 space-y-3 !p-4 text-[14.5px]`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-[17px] font-bold">{t('Puntos del cliente')}</h2>
        <span className="text-[13px] text-muted-foreground">
          {settings.every ? t('1 punto por cada {amount}', { amount: formatCop(settings.every) }) : ''}
          {settings.every && settings.value ? ' · ' : ''}
          {settings.value ? t('1 punto = {amount}', { amount: formatCop(settings.value) }) : ''}
        </span>
      </div>
      {customer ? (
        <p>
          <strong>{customer.name}</strong> · {customer.phone} · {t('{n} puntos', { n: customer.points })}
          {data.redeemed ? <span className="text-muted-foreground"> · {t('canjeó {n} en esta cuenta', { n: data.redeemed })}</span> : null}
          {closed && data.earned ? <span className="text-success"> · {t('ganó {n} con esta cuenta', { n: data.earned })}</span> : null}
          {!closed && preview ? <span className="text-muted-foreground"> · {t('gana {n} al pagar', { n: preview })}</span> : null}
        </p>
      ) : closed ? (
        <p className="text-muted-foreground">{t('Esta cuenta no tuvo cliente.')}</p>
      ) : null}
      {!closed ? (
        <ActionForm action={setSessionCustomerAction} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          {(state) => (
            <>
              <input type="hidden" name="sessionId" value={sessionId} />
              <Field id="loyalty-phone" label={t('Teléfono del cliente')} name="phone" inputMode="tel" defaultValue={state?.values?.phone ?? customer?.phone ?? ''} />
              <Field id="loyalty-name" label={t('Nombre (si es nuevo)')} name="name" maxLength={120} defaultValue={state?.values?.name} />
              <SubmitButton tone="quiet" pendingText={t('Guardando…')}>
                {customer ? t('Cambiar cliente') : t('Anotar cliente')}
              </SubmitButton>
            </>
          )}
        </ActionForm>
      ) : null}
      {!closed && customer && settings.value && customer.points > 0 ? (
        <ActionForm action={redeemPointsAction} resetOnOk className="flex flex-wrap items-end gap-2">
          {(state) => (
            <>
              <input type="hidden" name="sessionId" value={sessionId} />
              <Field
                id="loyalty-redeem"
                label={t('Canjear puntos (máximo {n})', { n: Math.min(customer.points, Math.floor(balance / settings.value)) })}
                name="points"
                inputMode="numeric"
                required
                defaultValue={state?.values?.points}
              />
              <SubmitButton tone="quiet" pendingText={t('Guardando…')}>
                {t('Canjear')}
              </SubmitButton>
            </>
          )}
        </ActionForm>
      ) : null}
    </section>
  );
}

/** Clientes → configuración de los puntos (solo el dueño). */
export function LoyaltySettingsForm({ every, value }: { every: number; value: number }) {
  const t = useT();
  return (
    <ActionForm action={saveLoyaltyAction} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      {(state) => (
        <>
          <Field
            id="points-every"
            label={t('1 punto por cada (pesos)')}
            name="every"
            inputMode="numeric"
            hint={t('0 = no se dan puntos.')}
            defaultValue={state?.values?.every ?? String(every)}
          />
          <Field id="points-value" label={t('Un punto vale (pesos)')} name="value" inputMode="numeric" hint={t('0 = no se canjean.')} defaultValue={state?.values?.value ?? String(value)} />
          <SubmitButton pendingText={t('Guardando…')}>{t('Guardar')}</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
