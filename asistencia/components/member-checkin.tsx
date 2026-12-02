'use client';

import { useActionState, useState } from 'react';
import Link from 'next/link';
import { Check, X } from 'lucide-react';
import { phoneCheckInAction, type CheckInState } from '@/app/gym-actions';
import { t, type Lang } from '@/lib/i18n';
import { balanceLine, stateLine } from './gym-ui';
import { Alert, inputClass } from './ui';
import { SubmitButton } from './submit-button';

/** Celular del socio: escaneó el QR de la tablet y escribe su código para registrar la entrada. */
export function MemberCheckIn({ slug, kiosk, lang }: { slug: string; kiosk: string; lang: Lang }) {
  const [state, action] = useActionState<CheckInState, FormData>(phoneCheckInAction, undefined);
  const [code, setCode] = useState('');
  const result = state?.result;

  if (result) {
    const ok = result.allowed;
    const warn = ok && result.state.status === 'expiring';
    return (
      <div className="rise space-y-4 text-center">
        <div className={`mx-auto flex size-20 items-center justify-center rounded-3xl text-white ${ok ? (warn ? 'bg-[#b86200]' : 'bg-[#0f7a55]') : 'bg-[#b3261e]'}`}>
          {ok ? <Check className="size-10" aria-hidden="true" /> : <X className="size-10" aria-hidden="true" />}
        </div>
        <p className="font-display text-[24px] font-bold text-foreground">
          {ok ? t(lang, 'gymWelcomeName', { name: result.memberName.split(' ')[0] }) : result.memberName}
        </p>
        <p className={`text-[16px] font-semibold ${ok ? (warn ? 'text-warning' : 'text-success') : 'text-destructive'}`}>
          {ok ? (warn ? t(lang, 'gymReceptionExpiring') : t(lang, 'gymReceptionOk')) : t(lang, 'gymReceptionDenied')}
        </p>
        <p className="text-[15px] text-muted-foreground">{stateLine(result.state, lang)}</p>
        {result.balance > 0 ? <Alert>{balanceLine(result.balance, lang)}</Alert> : null}
        {result.repeated ? <p className="text-[13.5px] text-muted-foreground">{t(lang, 'gymAlreadyIn')}</p> : null}
        {!ok ? <p className="text-[14px] text-foreground">{t(lang, 'gymGoToDesk')}</p> : null}
        {result.portalToken ? (
          <Link href={`/socio/${result.portalToken}`} className="inline-flex w-full items-center justify-center rounded-full bg-[var(--ink)] px-6 py-3 text-[15px] font-medium text-white">
            {t(lang, 'gymSeeMyRoutine')}
          </Link>
        ) : null}
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="kiosk" value={kiosk} />
      <div className="space-y-2 text-center">
        <label htmlFor="member-code" className="block text-[16px] font-medium text-foreground">
          {t(lang, 'gymYourCode')}
        </label>
        <input
          id="member-code"
          name="code"
          inputMode="numeric"
          autoComplete="off"
          pattern="\d{4,8}"
          maxLength={8}
          required
          autoFocus
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 8))}
          className={`${inputClass} text-center font-display text-[28px] tracking-[0.3em]`}
        />
        <p className="text-[13px] text-muted-foreground">{t(lang, 'gymYourCodeHint')}</p>
      </div>
      {state?.error ? <Alert>{state.error}</Alert> : null}
      <SubmitButton pendingText={t(lang, 'verifyingPin')}>{t(lang, 'gymEnter')}</SubmitButton>
    </form>
  );
}
