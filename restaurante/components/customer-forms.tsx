'use client';

// Clientes y su crédito («fiado», 2 dic 2026): crear o cambiar un cliente, recibir un abono y anular uno mal anotado.
import { useState } from 'react';
import { creditPaymentAction, saveCustomerAction, voidCreditPaymentAction } from '@/app/actions';
import { ActionForm } from './form-state';
import { SubmitButton } from './submit-button';
import { Field, Select, quietButton } from './ui';
import { useT } from './i18n';

export type CustomerFormValues = { id: string; name: string; phone: string; document: string | null; notes: string | null; creditLimit: number };

/** Nuevo cliente o cambiar uno. El cupo solo lo ve y lo cambia el dueño o el administrador (`canLimit`). */
export function CustomerForm({ customer, canLimit }: { customer?: CustomerFormValues; canLimit: boolean }) {
  const t = useT();
  const editing = Boolean(customer);
  return (
    <ActionForm action={saveCustomerAction} resetOnOk={!editing} className="grid gap-3 sm:grid-cols-2">
      {(state) => (
        <>
          {customer ? <input type="hidden" name="id" value={customer.id} /> : null}
          <Field id={`c-name-${customer?.id ?? 'new'}`} label={t('Nombre')} name="name" required minLength={2} maxLength={120} defaultValue={state?.values?.name ?? customer?.name} />
          <Field
            id={`c-phone-${customer?.id ?? 'new'}`}
            label={t('Teléfono')}
            name="phone"
            inputMode="tel"
            required
            defaultValue={state?.values?.phone ?? customer?.phone}
          />
          <Field
            id={`c-doc-${customer?.id ?? 'new'}`}
            label={t('Cédula o NIT (opcional)')}
            name="document"
            maxLength={20}
            defaultValue={state?.values?.document ?? customer?.document ?? ''}
          />
          {canLimit ? (
            <Field
              id={`c-limit-${customer?.id ?? 'new'}`}
              label={t('Cupo de crédito')}
              name="creditLimit"
              inputMode="numeric"
              hint={t('Hasta cuánto puede quedar debiendo. 0 = no tiene crédito.')}
              defaultValue={state?.values?.creditLimit ?? String(customer?.creditLimit ?? 0)}
            />
          ) : null}
          <div className="sm:col-span-2">
            <Field id={`c-notes-${customer?.id ?? 'new'}`} label={t('Nota (opcional)')} name="notes" maxLength={200} defaultValue={state?.values?.notes ?? customer?.notes ?? ''} />
          </div>
          <div className="sm:col-span-2">
            <SubmitButton pendingText={t('Guardando…')}>{editing ? t('Guardar cambios') : t('Crear cliente')}</SubmitButton>
          </div>
        </>
      )}
    </ActionForm>
  );
}

const PAY_METHODS = [
  ['cash', 'Efectivo'],
  ['card', 'Datáfono'],
  ['transfer', 'Transferencia'],
  ['nequi', 'Nequi'],
  ['breb', 'Bre-B'],
] as const;

/** Recibir un abono del cliente. En efectivo entra a la caja abierta. */
export function CreditPaymentForm({ customerId, balance }: { customerId: string; balance: number }) {
  const t = useT();
  const [method, setMethod] = useState('cash');
  return (
    <ActionForm action={creditPaymentAction} resetOnOk className="grid gap-3 sm:grid-cols-3">
      {(state) => (
        <>
          <input type="hidden" name="customerId" value={customerId} />
          <Field id="abono-amount" label={t('Valor del abono')} name="amount" inputMode="numeric" required placeholder={String(balance)} defaultValue={state?.values?.amount} />
          <Select id="abono-method" label={t('¿Cómo pagó?')} name="method" value={method} onChange={(e) => setMethod(e.target.value)}>
            {PAY_METHODS.map(([value, label]) => (
              <option key={value} value={value}>
                {t(label)}
              </option>
            ))}
          </Select>
          <Field id="abono-ref" label={t('Referencia (opcional)')} name="reference" maxLength={60} defaultValue={state?.values?.reference} />
          <p className="text-[12.5px] text-muted-foreground sm:col-span-3">
            {method === 'cash' ? t('En efectivo entra a la caja abierta como una entrada.') : t('No entra a la caja: queda anotado en la cuenta del cliente.')}
          </p>
          <div className="sm:col-span-3">
            <SubmitButton pendingText={t('Guardando…')}>{t('Recibir abono')}</SubmitButton>
          </div>
        </>
      )}
    </ActionForm>
  );
}

/** Anular un abono mal anotado (dueño o administrador, con motivo). */
export function VoidCreditPaymentForm({ entryId, customerId }: { entryId: string; customerId: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" className="text-[12.5px] text-muted-foreground hover:text-[#ffb4b5]" onClick={() => setOpen(true)}>
        {t('Anular')}
      </button>
    );
  return (
    <ActionForm action={voidCreditPaymentAction} onOk={() => setOpen(false)} className="mt-2 flex flex-wrap items-end gap-2">
      {() => (
        <>
          <input type="hidden" name="entryId" value={entryId} />
          <input type="hidden" name="customerId" value={customerId} />
          <Field id={`void-${entryId}`} label={t('Motivo')} name="reason" required minLength={3} maxLength={300} />
          <SubmitButton tone="quiet" pendingText={t('Guardando…')}>
            {t('Anular abono')}
          </SubmitButton>
          <button type="button" className={quietButton} onClick={() => setOpen(false)}>
            {t('Cancelar')}
          </button>
        </>
      )}
    </ActionForm>
  );
}
