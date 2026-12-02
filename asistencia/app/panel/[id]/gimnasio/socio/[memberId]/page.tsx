import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { deleteMemberAction, deleteMembershipAction, deletePaymentAction, rotatePortalAction } from '@/app/gym-actions';
import { ConfirmButton, CopyButton, MemberForm, MembershipForm, PaymentForm, ScheduleForm } from '@/components/gym-forms';
import { MemberPhoto, StatusBadge, balanceLine, goalKey, methodKey, stateLine } from '@/components/gym-ui';
import { Alert, card, quietButton } from '@/components/ui';
import { canManageGym, requireViewer } from '@/lib/auth';
import { formatCop, renewalStart, whatsappNumber } from '@/lib/gym';
import { getGymBusiness, getMember, listPlans, listRoutines } from '@/lib/gym-store';
import { t } from '@/lib/i18n';
import { getLang } from '@/lib/lang';
import { bogotaDay, formatClock, formatShortDay } from '@/lib/report';

export async function generateMetadata(): Promise<Metadata> {
  const lang = await getLang();
  return { title: `${t(lang, 'gymMember')} — ${t(lang, 'appName')}` };
}

const sectionTitle = 'font-display text-[19px] font-semibold text-foreground';

export default async function GymMemberPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; memberId: string }>;
  searchParams: Promise<{ nuevo?: string }>;
}) {
  const { id, memberId } = await params;
  const { nuevo } = await searchParams;
  const viewer = await requireViewer();
  const business = await getGymBusiness(id);
  if (!business || !business.gymMode) notFound();
  if (!canManageGym(viewer, business.id)) redirect(viewer.role === 'manager' ? `/panel/${viewer.businessId}` : '/panel');
  const lang = await getLang();
  const today = bogotaDay(new Date());
  const member = await getMember(business.id, memberId, today);
  if (!member) notFound();
  const [plans, routines] = await Promise.all([listPlans(business.id), listRoutines(business.id)]);

  const base = `/panel/${id}/gimnasio`;
  const photoSrc = member.photo ? `${base}/foto/${member.id}?v=${member.photo.length}` : null;
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3100';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  const portalUrl = `${proto}://${host}/socio/${member.portalToken}`;
  const wa = whatsappNumber(member.phone);
  const welcome = t(lang, 'gymWhatsappWelcome', { name: member.name.split(' ')[0], gym: business.name, code: member.accessCode, url: portalUrl });
  const lastPlan = member.memberships[0];

  return (
    <div className="mx-auto max-w-[1100px] space-y-5">
      <Link href={`${base}?vista=socios`} className="text-[13px] text-white/75 hover:text-white">
        ← {t(lang, 'gymTabMembers')}
      </Link>

      {/* Encabezado: foto, nombre, estado */}
      <section className={`${card} flex flex-wrap items-center gap-4`}>
        <MemberPhoto src={photoSrc ?? member.avatar} size="size-20" />
        <div className="min-w-0 flex-1">
          <h1 className={`font-display text-[28px] leading-tight font-bold tracking-tight ${member.isActive ? 'text-foreground' : 'text-muted-foreground line-through'}`}>{member.name}</h1>
          <p className="mt-1 text-[14px] text-muted-foreground">
            {member.goal ? `${t(lang, goalKey(member.goal))} · ` : ''}
            {t(lang, 'gymCodeIs', { code: member.accessCode })}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1.5 text-right">
          <StatusBadge status={member.state.status} lang={lang} />
          <span className="text-[13.5px] text-foreground/80">{stateLine(member.state, lang)}</span>
          <span className={`text-[13.5px] font-medium ${member.balance > 0 ? 'text-destructive' : 'text-success'}`}>{balanceLine(member.balance, lang)}</span>
        </div>
      </section>

      {nuevo ? <Alert tone="ok">{t(lang, 'gymMemberCreated', { code: member.accessCode })}</Alert> : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {/* Membresías */}
        <section className={card}>
          <h2 className={sectionTitle}>{t(lang, 'gymMemberships')}</h2>
          {member.memberships.length === 0 ? (
            <p className="mt-2 text-[14px] text-muted-foreground">{t(lang, 'gymNoMemberships')}</p>
          ) : (
            <ul className="mt-3 divide-y divide-white/70">
              {member.memberships.map((ms) => (
                <li key={ms.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span>
                    <span className="block text-[14.5px] font-medium text-foreground">
                      {ms.planName} · {formatCop(ms.priceCop)}
                    </span>
                    <span className="block text-[13px] text-muted-foreground">
                      {formatShortDay(ms.startsOn, lang)} → {formatShortDay(ms.endsOn, lang)}
                      {ms.visits !== null ? ` · ${t(lang, 'gymVisitsUsed', { used: ms.used, total: ms.visits })}` : ''}
                      {ms.id === member.state.currentId ? ` · ${t(lang, 'gymCurrent')}` : ''}
                    </span>
                  </span>
                  <ConfirmButton action={deleteMembershipAction} fields={{ businessId: business.id, membershipId: ms.id }} confirm={t(lang, 'gymDeleteMembershipConfirm', { plan: ms.planName })}>
                    {t(lang, 'gymDelete')}
                  </ConfirmButton>
                </li>
              ))}
            </ul>
          )}
          <details className="mt-4 rounded-2xl bg-white/45 p-4" open={member.memberships.length === 0 || member.state.status !== 'ok'}>
            <summary className="cursor-pointer text-[14.5px] font-medium text-primary">{member.memberships.length ? t(lang, 'gymRenew') : t(lang, 'gymAddMembership')}</summary>
            <div className="mt-4">
              <MembershipForm businessId={business.id} memberId={member.id} plans={plans} suggestedStart={renewalStart(member.memberships, today)} lang={lang} />
              {plans.length === 0 ? (
                <Link href={`${base}?vista=planes`} className={`${quietButton} mt-3`}>
                  {t(lang, 'gymGoToPlans')}
                </Link>
              ) : null}
            </div>
          </details>
        </section>

        {/* Pagos y estado de cuenta */}
        <section className={card}>
          <h2 className={sectionTitle}>{t(lang, 'gymStatement')}</h2>
          {member.statement.length === 0 ? (
            <p className="mt-2 text-[14px] text-muted-foreground">{t(lang, 'gymNoMovements')}</p>
          ) : (
            <ul className="mt-3 divide-y divide-white/70">
              {[...member.statement].reverse().map((e) => (
                <li key={`${e.kind}-${e.id}`} className="flex items-center gap-3 py-2.5">
                  <span className="w-16 shrink-0 text-[13px] text-muted-foreground">{formatShortDay(e.day, lang)}</span>
                  <span className="min-w-0 flex-1 text-[14px] text-foreground">
                    {e.kind === 'charge' ? e.label : `${t(lang, 'gymPayment')} · ${t(lang, methodKey(e.method ?? 'cash'))}`}
                    {e.kind === 'payment' && e.label ? <span className="block text-[12.5px] text-muted-foreground">{e.label}</span> : null}
                  </span>
                  <span className={`text-[14px] font-medium tabular-nums ${e.kind === 'payment' ? 'text-success' : 'text-foreground'}`}>
                    {e.kind === 'payment' ? '−' : '+'}
                    {formatCop(e.amount)}
                  </span>
                  {e.kind === 'payment' ? (
                    <ConfirmButton action={deletePaymentAction} fields={{ businessId: business.id, paymentId: e.id }} confirm={t(lang, 'gymDeletePaymentConfirm', { amount: formatCop(e.amount) })}>
                      ×<span className="sr-only">{t(lang, 'gymDelete')}</span>
                    </ConfirmButton>
                  ) : (
                    <span className="w-2" />
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className={`mt-3 rounded-2xl px-4 py-2.5 text-[14.5px] font-semibold ${member.balance > 0 ? 'bg-destructive/10 text-destructive' : 'bg-success/10 text-success'}`}>
            {balanceLine(member.balance, lang)}
          </p>
          <details className="mt-4 rounded-2xl bg-white/45 p-4" open={member.balance > 0}>
            <summary className="cursor-pointer text-[14.5px] font-medium text-primary">{t(lang, 'gymAddPayment')}</summary>
            <div className="mt-4">
              <PaymentForm
                businessId={business.id}
                memberId={member.id}
                memberships={member.memberships}
                suggestedAmount={member.balance > 0 ? member.balance : (lastPlan?.priceCop ?? 0)}
                today={today}
                lang={lang}
              />
            </div>
          </details>
        </section>

        {/* Rutina de la semana */}
        <section className={card}>
          <h2 className={sectionTitle}>{t(lang, 'gymWeekRoutine')}</h2>
          <p className="mt-1 mb-4 text-[13.5px] text-muted-foreground">{t(lang, 'gymWeekRoutineIntro')}</p>
          <ScheduleForm businessId={business.id} member={member} routines={routines} lang={lang} />
          {routines.length === 0 ? (
            <Link href={`${base}?vista=rutinas`} className={`${quietButton} mt-3`}>
              {t(lang, 'gymGoToRoutines')}
            </Link>
          ) : null}
        </section>

        {/* Página del socio */}
        <section className={card}>
          <h2 className={sectionTitle}>{t(lang, 'gymPortalTitle')}</h2>
          <p className="mt-1 text-[13.5px] text-muted-foreground">{t(lang, 'gymPortalIntro')}</p>
          <p className="mt-3 break-all rounded-2xl bg-white/50 px-4 py-3 text-[13.5px] text-foreground">{portalUrl}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {wa ? (
              <a href={`https://wa.me/${wa}?text=${encodeURIComponent(welcome)}`} target="_blank" rel="noopener noreferrer" className={quietButton}>
                {t(lang, 'gymSendWhatsapp')}
              </a>
            ) : null}
            <CopyButton value={portalUrl} lang={lang} />
            <a href={portalUrl} target="_blank" rel="noopener noreferrer" className={quietButton}>
              {t(lang, 'gymOpenPortal')}
            </a>
            <ConfirmButton action={rotatePortalAction} fields={{ businessId: business.id, memberId: member.id }} confirm={t(lang, 'gymRotatePortalConfirm')} className={`${quietButton} text-muted-foreground`}>
              {t(lang, 'changeLink')}
            </ConfirmButton>
          </div>
          {!wa ? <p className="mt-2 text-[12.5px] text-muted-foreground">{t(lang, 'gymNoPhoneForWhatsapp')}</p> : null}
        </section>

        {/* Historial de entradas */}
        <section className={card}>
          <h2 className={sectionTitle}>{t(lang, 'gymCheckInHistory')}</h2>
          {member.checkIns.length === 0 ? (
            <p className="mt-2 text-[14px] text-muted-foreground">{t(lang, 'gymNoCheckInsMember')}</p>
          ) : (
            <ul className="mt-3 max-h-[420px] divide-y divide-white/70 overflow-y-auto pr-1">
              {member.checkIns.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="text-[14px] text-foreground first-letter:uppercase">
                    {formatShortDay(bogotaDay(new Date(c.at)), lang)} · <span className="tabular-nums">{formatClock(new Date(c.at), lang)}</span>
                  </span>
                  <span className={`text-[12.5px] ${c.allowed ? 'text-muted-foreground' : 'font-medium text-destructive'}`}>
                    {c.allowed ? (c.source === 'phone' ? t(lang, 'gymSourcePhone') : t(lang, 'gymSourceReception')) : t(lang, 'gymDenied')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Datos */}
        <section className={card}>
          <h2 className={sectionTitle}>{t(lang, 'gymMemberData')}</h2>
          <div className="mt-4">
            <MemberForm key={member.id} businessId={business.id} member={member} photoSrc={photoSrc} lang={lang} />
          </div>
          <div className="mt-5 border-t border-white/70 pt-4">
            <ConfirmButton action={deleteMemberAction} fields={{ businessId: business.id, memberId: member.id }} confirm={t(lang, 'gymDeleteMemberConfirm', { name: member.name })}>
              {t(lang, 'gymDeleteMember')}
            </ConfirmButton>
          </div>
        </section>
      </div>
    </div>
  );
}
