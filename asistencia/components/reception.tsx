'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { Check, Delete, X } from 'lucide-react';
import { receptionCheckInAction, type CheckInState } from '@/app/gym-actions';
import { locale, t, type Lang } from '@/lib/i18n';
import { balanceLine, stateLine } from './gym-ui';
import { Lion } from './ui';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/** Cuánto se ve el resultado antes de volver al teclado. */
const SHOW_OK_MS = 5_000;
const SHOW_DENIED_MS = 9_000;

/** Tablet de recepción del gimnasio: el socio escribe su código y la pantalla dice si su membresía está al día. */
export function Reception({ secret, gymName, lang }: { secret: string; gymName: string; lang: Lang }) {
  const [state, action, pending] = useActionState<CheckInState, FormData>(receptionCheckInAction, undefined);
  const [code, setCode] = useState('');
  const [shown, setShown] = useState<CheckInState>(undefined);
  const [now, setNow] = useState<Date | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const clock = new Intl.DateTimeFormat(locale(lang), { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/Bogota' });

  // Cada respuesta nueva se muestra un rato y luego vuelve el teclado.
  useEffect(() => {
    if (!state?.n) return;
    setShown(state);
    setCode('');
    const timer = setTimeout(() => setShown(undefined), state.result?.allowed ? SHOW_OK_MS : SHOW_DENIED_MS);
    return () => clearTimeout(timer);
  }, [state]);

  useEffect(() => {
    setNow(new Date());
    const tick = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(tick);
  }, []);

  // Teclado físico (si la recepción tiene uno).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (/^\d$/.test(event.key)) setCode((c) => (c.length < 8 ? c + event.key : c));
      else if (event.key === 'Backspace') setCode((c) => c.slice(0, -1));
      else if (event.key === 'Enter') formRef.current?.requestSubmit();
      else if (event.key === 'Escape') setShown(undefined);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Que la pantalla no se apague.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const request = async () => {
      try {
        lock = (await (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen')) ?? null;
      } catch {
        lock = null;
      }
    };
    request();
    const onVisible = () => document.visibilityState === 'visible' && request();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      lock?.release().catch(() => {});
    };
  }, []);

  const result = shown?.result;
  const tone = result ? (result.allowed ? (result.state.status === 'expiring' ? 'warn' : 'ok') : 'stop') : null;
  const toneClass =
    tone === 'ok' ? 'bg-[#0f7a55] text-white' : tone === 'warn' ? 'bg-[#b86200] text-white' : tone === 'stop' ? 'bg-[#b3261e] text-white' : '';

  return (
    <div className="flex w-full max-w-[1000px] flex-col gap-6 rounded-[36px] border border-white/50 bg-white/40 p-5 shadow-[var(--shadow-glass)] backdrop-blur-2xl sm:p-8 min-[900px]:grid min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] min-[900px]:items-center">
      <div className="flex flex-col items-center gap-3 text-center min-[900px]:items-start min-[900px]:text-left">
        <Lion size={64} alt={t(lang, 'lionAlt')} />
        <p className="font-display text-[clamp(26px,4.5vw,44px)] leading-tight font-bold tracking-tight text-foreground">{gymName}</p>
        <p className="text-[18px] text-muted-foreground">{t(lang, 'gymReceptionPrompt')}</p>
        <p className="font-display text-[clamp(40px,6vw,72px)] leading-none font-semibold tabular-nums text-foreground">{now ? clock.format(now) : ' '}</p>
      </div>

      <div className="relative">
        {result || shown?.error ? (
          <button
            type="button"
            onClick={() => setShown(undefined)}
            aria-live="assertive"
            className={`rise flex min-h-[420px] w-full flex-col items-center justify-center gap-4 rounded-[32px] p-6 text-center ${result ? toneClass : 'bg-white/85 text-foreground'}`}
          >
            {result ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element -- foto o dibujo del socio */}
                <img src={result.photo ?? result.avatar} alt="" className="size-32 rounded-full bg-white object-cover ring-4 ring-white/70" />
                <span className="flex items-center gap-2 font-display text-[clamp(26px,4vw,38px)] font-bold">
                  {result.allowed ? <Check className="size-9" aria-hidden="true" /> : <X className="size-9" aria-hidden="true" />}
                  {result.allowed ? t(lang, 'gymWelcomeName', { name: result.memberName.split(' ')[0] }) : result.memberName}
                </span>
                <span className="text-[20px] font-semibold">
                  {result.allowed ? (result.state.status === 'expiring' ? t(lang, 'gymReceptionExpiring') : t(lang, 'gymReceptionOk')) : t(lang, 'gymReceptionDenied')}
                </span>
                <span className="text-[17px] opacity-90">{stateLine(result.state, lang)}</span>
                {result.balance > 0 ? (
                  <span className="rounded-2xl bg-white/20 px-4 py-2 text-[16px] font-semibold">{balanceLine(result.balance, lang)}</span>
                ) : null}
                {result.repeated ? <span className="text-[14px] opacity-80">{t(lang, 'gymAlreadyIn')}</span> : null}
                {!result.allowed ? <span className="text-[15px] opacity-90">{t(lang, 'gymGoToDesk')}</span> : null}
              </>
            ) : (
              <>
                <X className="size-10 text-destructive" aria-hidden="true" />
                <span className="text-[20px] font-semibold">{shown?.error}</span>
                <span className="text-[15px] text-muted-foreground">{t(lang, 'gymTryAgain')}</span>
              </>
            )}
          </button>
        ) : (
          <form ref={formRef} action={action} className="mx-auto w-full max-w-[400px] space-y-4">
            <input type="hidden" name="secret" value={secret} />
            <input type="hidden" name="code" value={code} />
            <div className="flex h-[72px] items-center justify-center rounded-3xl bg-white text-center font-display text-[40px] font-bold tracking-[0.35em] text-foreground tabular-nums shadow-[var(--shadow-glass)]" aria-live="polite">
              {code ? '•'.repeat(code.length) : <span className="text-[18px] font-normal tracking-normal text-muted-foreground">{t(lang, 'gymYourCode')}</span>}
            </div>
            <div className="grid grid-cols-3 gap-3">
              {KEYS.map((k) => (
                <button key={k} type="button" onClick={() => setCode((c) => (c.length < 8 ? c + k : c))} className="h-[72px] rounded-3xl bg-white/85 font-display text-[30px] font-semibold text-foreground shadow-sm transition active:scale-95 active:bg-white">
                  {k}
                </button>
              ))}
              <button type="button" onClick={() => setCode((c) => c.slice(0, -1))} aria-label={t(lang, 'gymDeleteDigit')} className="flex h-[72px] items-center justify-center rounded-3xl bg-white/50 text-foreground transition active:scale-95">
                <Delete className="size-7" aria-hidden="true" />
              </button>
              <button type="button" onClick={() => setCode((c) => (c.length < 8 ? `${c}0` : c))} className="h-[72px] rounded-3xl bg-white/85 font-display text-[30px] font-semibold text-foreground shadow-sm transition active:scale-95 active:bg-white">
                0
              </button>
              <button
                type="submit"
                disabled={code.length < 4 || pending}
                className="h-[72px] rounded-3xl bg-[var(--ink)] font-display text-[20px] font-semibold text-white transition active:scale-95 disabled:opacity-40"
              >
                {pending ? '…' : t(lang, 'gymEnter')}
              </button>
            </div>
          </form>
        )}
      </div>
      <p className="text-center text-[13px] text-muted-foreground min-[900px]:col-span-2">{t(lang, 'gymReceptionNote')}</p>
    </div>
  );
}
