import type { Metadata } from 'next';
import { LangSwitch } from '@/components/lang-switch';
import { Reception } from '@/components/reception';
import { receptionBusiness } from '@/lib/gym-store';
import { t } from '@/lib/i18n';
import { getLang } from '@/lib/lang';

export async function generateMetadata(): Promise<Metadata> {
  return { title: t(await getLang(), 'gymReceptionTitle') };
}

/** Tablet de recepción del gimnasio: teclado para el código del socio. Usa el mismo enlace secreto de la tablet. */
export default async function ReceptionPage({ params }: { params: Promise<{ secret: string }> }) {
  const { secret } = await params;
  const lang = await getLang();
  let gym: { name: string } | null = null;
  let offline = false;
  try {
    gym = await receptionBusiness(secret);
  } catch (error) {
    console.error(error);
    offline = true;
  }
  return (
    <main className="relative flex min-h-dvh items-center justify-center px-4 py-8">
      <LangSwitch lang={lang} className="absolute top-4 right-4" />
      {gym ? (
        <Reception secret={secret} gymName={gym.name} lang={lang} />
      ) : (
        <p className="max-w-md text-center text-[18px] text-white/80">{offline ? t(lang, 'offline') : t(lang, 'gymReceptionInvalid')}</p>
      )}
    </main>
  );
}
