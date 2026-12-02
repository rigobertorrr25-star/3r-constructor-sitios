import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { LangSwitch } from '@/components/lang-switch';
import { PunchForm } from '@/components/punch-form';
import { Alert, Lion, card } from '@/components/ui';
import { t, type Lang } from '@/lib/i18n';
import { getLang } from '@/lib/lang';
import { formatClock, greetingKey } from '@/lib/report';
import { LegalLinks } from '@/components/legal';
import { AppError, getPublicBusiness, getPunchScreen } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: t(await getLang(), 'punchTitle') };
}

function Shell({ title, lang, children, extra }: { title: string; lang: Lang; children: ReactNode; extra?: ReactNode }) {
  return (
    <main className="relative flex min-h-dvh flex-col items-center px-4 pt-16 pb-12" style={{ backgroundImage: 'var(--gradient-hero)' }}>
      <LangSwitch lang={lang} className="absolute top-4 right-4" />
      <header className="mb-6 flex w-full max-w-[420px] items-center gap-4">
        <Lion size={56} alt={t(lang, 'lionAlt')} />
        <div className="min-w-0">
          <h1 className="truncate font-display text-[24px] leading-tight font-bold tracking-tight text-white">{title}</h1>
          <p className="text-[15px] text-white/70">
            {t(lang, greetingKey(new Date()))} · <span className="tabular-nums">{formatClock(new Date(), lang)}</span>
          </p>
        </div>
      </header>
      {extra}
      <div className={`${card} w-full max-w-[420px]`}>{children}</div>
      <p className="mt-6 max-w-[420px] text-center text-[11.5px] text-white/55">{t(lang, 'avatarCredit')}</p>
      <LegalLinks lang={lang} className="mt-2 text-white/70" />
    </main>
  );
}

const scanAgain = (lang: Lang) => (
  <div className="space-y-4 text-center">
    <Lion size={72} className="mx-auto" alt={t(lang, 'lionAlt')} />
    <p className="text-[15px] text-muted-foreground">{t(lang, 'scanPrompt')}</p>
  </div>
);

export default async function PunchPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ c?: string }>;
}) {
  const { slug } = await params;
  const { c } = await searchParams;
  const code = typeof c === 'string' ? c : '';
  const lang = await getLang();

  // notFound() se llama fuera del try: por dentro lanza un error propio de Next que el catch atraparía.
  let business: { name: string; gymMode: boolean } | null = null;
  let screen: Awaited<ReturnType<typeof getPunchScreen>> | null = null;
  let problem: 'expired' | 'offline' | null = null;
  try {
    business = await getPublicBusiness(slug);
    if (business && code) screen = await getPunchScreen(slug, code);
  } catch (error) {
    if (!(error instanceof AppError)) console.error(error);
    problem = error instanceof AppError && error.code === 'CODE_EXPIRED' ? 'expired' : 'offline';
  }

  if (problem === 'offline') {
    return (
      <Shell title={t(lang, 'punchFallbackTitle')} lang={lang}>
        <p className="text-center text-[15px] text-muted-foreground">{t(lang, 'offline')}</p>
      </Shell>
    );
  }
  if (!business) notFound();
  if (problem === 'expired') {
    return (
      <Shell title={business.name} lang={lang}>
        <div className="space-y-4">
          <Alert>{t(lang, 'errCodeExpired')}</Alert>
          {scanAgain(lang)}
        </div>
      </Shell>
    );
  }
  if (!screen) return <Shell title={business.name} lang={lang}>{scanAgain(lang)}</Shell>;
  // Modo gimnasio: los socios escanean el mismo QR y entran con su código.
  const memberLink = business.gymMode ? (
    <Link
      href={`/marcar/${encodeURIComponent(slug)}/socio?c=${encodeURIComponent(code)}`}
      className="mb-4 w-full max-w-[420px] rounded-3xl border border-white/25 bg-white/10 px-5 py-4 text-center text-[16px] font-medium text-white transition hover:bg-white/20"
    >
      {t(lang, 'gymImMember')}
    </Link>
  ) : null;
  return (
    <Shell title={screen.name} lang={lang} extra={memberLink}>
      <PunchForm slug={slug} code={code} employees={screen.employees} lang={lang} />
    </Shell>
  );
}
