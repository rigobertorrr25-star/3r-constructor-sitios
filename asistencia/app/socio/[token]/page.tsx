import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CalendarCheck, Dumbbell, IdCard } from 'lucide-react';
import { StatusBadge, balanceLine, goalKey, stateLine, weekdayKey } from '@/components/gym-ui';
import { LangSwitch } from '@/components/lang-switch';
import { LegalLinks } from '@/components/legal';
import { card } from '@/components/ui';
import { getMemberPortal } from '@/lib/gym-store';
import { t } from '@/lib/i18n';
import { getLang } from '@/lib/lang';
import { addDays, bogotaDay, formatDay, formatShortDay } from '@/lib/report';

export async function generateMetadata(): Promise<Metadata> {
  return { title: t(await getLang(), 'gymPortalPageTitle'), robots: { index: false, follow: false } };
}

/** La página del socio en su celular, con su enlace secreto: rutina del día, membresía y asistencia. */
export default async function MemberPortalPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ dia?: string }> }) {
  const { token } = await params;
  const { dia } = await searchParams;
  const lang = await getLang();
  const portal = await getMemberPortal(token);
  if (!portal) notFound();
  const { member } = portal;
  const chosen = Number(dia);
  const showDay = chosen >= 1 && chosen <= 7 ? chosen : portal.todayWeekday;
  const routine = portal.week.find((d) => d.weekday === showDay)?.routine ?? null;

  // Últimos 28 días como cuadritos: verde = vino.
  const visited = new Set(portal.checkIns.map((at) => bogotaDay(new Date(at))));
  const days = Array.from({ length: 28 }, (_, i) => addDays(portal.today, i - 27));

  return (
    <main className="relative mx-auto flex min-h-dvh w-full max-w-[480px] flex-col gap-4 px-4 pt-16 pb-12">
      <LangSwitch lang={lang} className="absolute top-4 right-4" />
      <header className="flex items-center gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- foto o dibujo del socio */}
        <img src={member.photo ?? member.avatar} alt="" className="size-16 rounded-full bg-white object-cover ring-2 ring-white/60" />
        <div className="min-w-0">
          <p className="text-[14px] text-white/70">{portal.gymName}</p>
          <h1 className="truncate font-display text-[26px] leading-tight font-bold tracking-tight text-white">{t(lang, 'gymHi', { name: member.name.split(' ')[0] })}</h1>
          {member.goal ? <p className="text-[14px] text-white/75">{t(lang, 'gymYourGoal', { goal: t(lang, goalKey(member.goal)) })}</p> : null}
        </div>
      </header>

      {/* Membresía */}
      <section className={card}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-[16px] font-semibold text-foreground">
            <IdCard className="size-[18px]" aria-hidden="true" />
            {t(lang, 'gymMyMembership')}
          </h2>
          <StatusBadge status={member.state.status} lang={lang} />
        </div>
        {member.state.planName ? <p className="mt-3 text-[15px] font-medium text-foreground">{member.state.planName}</p> : null}
        <p className="mt-1 text-[14.5px] text-foreground/80">{stateLine(member.state, lang)}</p>
        {member.balance > 0 ? <p className="mt-2 text-[14px] font-medium text-destructive">{balanceLine(member.balance, lang)}</p> : null}
        <p className="mt-3 rounded-2xl bg-white/60 px-4 py-2.5 text-[14px] text-foreground">
          {t(lang, 'gymYourAccessCode')} <span className="font-display text-[18px] font-bold tracking-[0.2em] tabular-nums">{member.accessCode}</span>
        </p>
      </section>

      {/* Rutina */}
      <section className={card}>
        <h2 className="flex items-center gap-2 text-[16px] font-semibold text-foreground">
          <Dumbbell className="size-[18px]" aria-hidden="true" />
          {showDay === portal.todayWeekday ? t(lang, 'gymTodayRoutine') : t(lang, 'gymRoutineOf', { day: t(lang, weekdayKey(showDay)) })}
        </h2>
        <nav className="mt-3 grid grid-cols-7 gap-1" aria-label={t(lang, 'gymWeekRoutine')}>
          {portal.week.map((d) => (
            <a
              key={d.weekday}
              href={`?dia=${d.weekday}`}
              aria-current={d.weekday === showDay ? 'true' : undefined}
              className={`flex flex-col items-center rounded-xl py-1.5 text-[12px] font-semibold transition ${
                d.weekday === showDay ? 'bg-[var(--ink)] text-white' : d.routine ? 'bg-white/70 text-foreground' : 'bg-white/30 text-muted-foreground'
              }`}
            >
              {t(lang, weekdayKey(d.weekday)).slice(0, 2)}
              <span className={`mt-1 size-1.5 rounded-full ${d.routine ? (d.weekday === showDay ? 'bg-white' : 'bg-primary') : 'bg-transparent'}`} />
            </a>
          ))}
        </nav>
        {routine ? (
          <div className="mt-4">
            <p className="font-display text-[19px] font-semibold text-foreground">{routine.name}</p>
            {routine.notes ? <p className="mt-1 text-[13.5px] text-muted-foreground">{routine.notes}</p> : null}
            <ol className="mt-3 space-y-2">
              {routine.exercises.map((e, i) => (
                <li key={i} className="flex gap-3 rounded-2xl bg-white/60 px-3 py-2.5">
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--ink)] text-[13px] font-semibold text-white">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium text-foreground">{e.name}</span>
                    <span className="block text-[13.5px] text-muted-foreground">
                      {[
                        e.sets && e.reps ? t(lang, 'gymSetsReps', { sets: e.sets, reps: e.reps }) : e.sets ? t(lang, 'gymSetsOnly', { sets: e.sets }) : e.reps,
                        e.rest !== null ? t(lang, 'gymRestSeconds', { s: e.rest }) : '',
                        e.notes,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ) : (
          <p className="mt-4 text-[14.5px] text-muted-foreground">{t(lang, 'gymRestDayMessage')}</p>
        )}
      </section>

      {/* Asistencia */}
      <section className={card}>
        <h2 className="flex items-center gap-2 text-[16px] font-semibold text-foreground">
          <CalendarCheck className="size-[18px]" aria-hidden="true" />
          {t(lang, 'gymMyAttendance')}
        </h2>
        <p className="mt-1 text-[14px] text-foreground/80">
          {portal.daysThisMonth === 1 ? t(lang, 'gymDaysThisMonthOne') : t(lang, 'gymDaysThisMonth', { n: portal.daysThisMonth })}
        </p>
        <div className="mt-3 grid grid-cols-7 gap-1.5" role="img" aria-label={t(lang, 'gymLast4Weeks')}>
          {days.map((day) => (
            <span
              key={day}
              title={formatShortDay(day, lang)}
              className={`flex aspect-square items-center justify-center rounded-lg text-[11px] tabular-nums ${
                visited.has(day) ? 'bg-[#0f7a55] font-semibold text-white' : day === portal.today ? 'bg-white/80 text-foreground ring-1 ring-primary/50' : 'bg-white/40 text-muted-foreground'
              }`}
            >
              {Number(day.slice(8))}
            </span>
          ))}
        </div>
        <p className="mt-2 text-[12.5px] text-muted-foreground">{t(lang, 'gymLast4Weeks')}</p>
        {portal.checkIns.length ? (
          <p className="mt-2 text-[13px] text-muted-foreground first-letter:uppercase">
            {t(lang, 'gymLastVisit', { date: formatDay(bogotaDay(new Date(portal.checkIns[0])), lang) })}
          </p>
        ) : null}
      </section>

      <p className="text-center text-[12.5px] text-white/60">{t(lang, 'gymAddToHome')}</p>
      <p className="text-center text-[11.5px] text-white/55">{t(lang, 'avatarCredit')}</p>
      <LegalLinks lang={lang} className="justify-center text-white/70" />
    </main>
  );
}
