import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LangSwitch } from '@/components/lang-switch';
import { LegalLinks } from '@/components/legal';
import { MemberCheckIn } from '@/components/member-checkin';
import { Alert, Lion, card } from '@/components/ui';
import { t } from '@/lib/i18n';
import { getLang } from '@/lib/lang';
import { getPublicBusiness } from '@/lib/store';

export async function generateMetadata(): Promise<Metadata> {
  return { title: t(await getLang(), 'gymMemberCheckInTitle') };
}

/** Entrada de un socio desde su celular: llega aquí desde el QR de la tablet (mismo código vigente). */
export default async function MemberCheckInPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ c?: string }> }) {
  const { slug } = await params;
  const { c } = await searchParams;
  const kiosk = typeof c === 'string' ? c : '';
  const lang = await getLang();
  let business: { name: string; gymMode: boolean } | null = null;
  try {
    business = await getPublicBusiness(slug);
  } catch (error) {
    console.error(error);
  }
  if (!business || !business.gymMode) notFound();
  return (
    <main className="relative flex min-h-dvh flex-col items-center px-4 pt-16 pb-12">
      <LangSwitch lang={lang} className="absolute top-4 right-4" />
      <header className="mb-6 flex w-full max-w-[420px] items-center gap-4">
        <Lion size={56} alt={t(lang, 'lionAlt')} />
        <div className="min-w-0">
          <h1 className="truncate font-display text-[24px] leading-tight font-bold tracking-tight text-white">{business.name}</h1>
          <p className="text-[15px] text-white/70">{t(lang, 'gymMemberCheckInTitle')}</p>
        </div>
      </header>
      <div className={`${card} w-full max-w-[420px]`}>
        {kiosk ? <MemberCheckIn slug={slug} kiosk={kiosk} lang={lang} /> : <Alert>{t(lang, 'scanPrompt')}</Alert>}
      </div>
      {kiosk ? (
        <Link href={`/marcar/${encodeURIComponent(slug)}?c=${encodeURIComponent(kiosk)}`} className="mt-5 text-[14px] text-white/75 underline-offset-4 hover:underline">
          {t(lang, 'gymImEmployee')}
        </Link>
      ) : null}
      <LegalLinks lang={lang} className="mt-4 text-white/70" />
    </main>
  );
}
