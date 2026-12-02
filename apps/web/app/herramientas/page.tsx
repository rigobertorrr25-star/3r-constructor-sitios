import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRightIcon } from '@/components/icons';
import { Reveal } from '@/components/reveal';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { PriceTool } from '@/components/tools/price-tool';
import { QrTool } from '@/components/tools/qr-tool';
import { WhatsAppTool } from '@/components/tools/whatsapp-tool';
import { whatsappLink } from '@/components/whatsapp-button';

const title = 'Herramientas gratis para tu negocio — 3R';
const description =
  'Generador de código QR (enlace, WhatsApp y Wi-Fi), enlace de WhatsApp con mensaje y calculadora del precio de venta. Gratis, sin registro y sin marca de agua.';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/herramientas' },
  openGraph: { title, description, siteName: '3R', locale: 'es_CO', type: 'website', url: '/herramientas' },
  twitter: { card: 'summary_large_image', title, description },
};

const card = 'rounded-[32px] border border-white/[0.08] bg-card shadow-[var(--shadow-glass)]';

const TOOLS = [
  {
    id: 'qr',
    title: 'Generador de código QR',
    text: 'Para tu carta, tu WhatsApp o el Wi-Fi de tus clientes. Descárgalo en alta calidad y llévalo a imprimir.',
    tool: <QrTool />,
  },
  {
    id: 'whatsapp',
    title: 'Enlace de WhatsApp con mensaje',
    text: 'Un enlace que abre tu chat con el mensaje ya escrito. Para la bio de Instagram, Google o tus anuncios.',
    tool: <WhatsAppTool />,
  },
  {
    id: 'precio',
    title: 'Calculadora del precio de venta',
    text: 'Pon lo que te cuesta y cuánto quieres ganar. Te decimos a cuánto venderlo, con impuesto y redondeado.',
    tool: <PriceTool />,
  },
];

export default function ToolsPage() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'Herramientas gratis de 3R',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: 0, priceCurrency: 'COP' },
    url: 'https://3rpaginas.com/herramientas',
  };
  return (
    <div className="min-h-screen overflow-x-clip" style={{ backgroundImage: 'var(--gradient-hero)' }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <SiteHeader current="herramientas" />
      <main>
        <section className="mx-auto flex max-w-[860px] flex-col items-center px-4 pb-12 pt-12 text-center sm:px-[34px] sm:pt-[84px]">
          <p className="rise text-[12.75px] uppercase tracking-[0.3em] text-muted-foreground">Gratis, sin registro</p>
          <h1
            className="rise mt-5 font-display font-bold tracking-[-0.025em] text-foreground sm:mt-6"
            style={{ fontSize: 'clamp(2.3rem, 5.5vw, 3.6rem)', lineHeight: 1.2, animationDelay: '80ms' }}
          >
            Herramientas <span className="text-spectrum">gratis</span> para tu negocio
          </h1>
          <p className="rise mt-6 max-w-[600px] text-[17px] leading-[1.55] text-muted-foreground sm:text-[19px]" style={{ animationDelay: '160ms' }}>
            Úsalas cuantas veces quieras. Todo pasa en tu celular o tu computador: no guardamos nada de lo que escribes.
          </p>
          <nav aria-label="Herramientas" className="rise mt-8 flex flex-wrap justify-center gap-2" style={{ animationDelay: '240ms' }}>
            {TOOLS.map((t) => (
              <a key={t.id} href={`#${t.id}`} className="rounded-full border border-white/[0.08] bg-white/[0.014] px-4 py-2 text-[14.5px] transition hover:bg-white/[0.06]">
                {t.title}
              </a>
            ))}
          </nav>
        </section>

        <div className="mx-auto max-w-[1224px] space-y-[17px] px-4 pb-20 sm:px-[34px]">
          {TOOLS.map((t) => (
            <section key={t.id} id={t.id} aria-labelledby={`h-${t.id}`} className={`${card} scroll-mt-24 p-[26px] sm:p-10`}>
              <h2 id={`h-${t.id}`} className="font-display text-[26px] font-bold tracking-tight text-foreground sm:text-[32px]">
                {t.title}
              </h2>
              <p className="mt-2 max-w-[640px] text-[16px] text-muted-foreground">{t.text}</p>
              <div className="mt-8">{t.tool}</div>
            </section>
          ))}
        </div>

        <section aria-labelledby="h-mas" className="mx-auto max-w-[1224px] px-4 pb-24 sm:px-[34px]">
          <Reveal>
            <div className={`${card} flex flex-col items-center gap-5 p-[26px] text-center sm:p-12`}>
              <h2 id="h-mas" className="max-w-[640px] font-display text-[28px] font-bold leading-[1.2] tracking-tight text-foreground sm:text-[36px]">
                ¿Quieres que te lo hagamos <span className="text-spectrum">completo</span>?
              </h2>
              <p className="max-w-[560px] text-[16px] text-muted-foreground">
                Tu carta con QR diseñada con tus fotos, tu página con botón de WhatsApp o un sistema para tu restaurante. Mira todo lo que
                hacemos.
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                <Link
                  href="/productos"
                  className="shine inline-flex items-center gap-2 rounded-full bg-primary px-[25.5px] py-[12.75px] text-[14.875px] font-medium text-primary-foreground transition hover:shadow-[var(--shadow-glow)]"
                >
                  Ver los productos
                  <ArrowRightIcon />
                </Link>
                <a
                  href={whatsappLink('Hola, usé las herramientas gratis de 3R y quiero más información')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center rounded-full border border-white/[0.08] bg-white/[0.014] px-[25.5px] py-[12.75px] text-[14.875px] transition hover:bg-white/[0.06]"
                >
                  Escribir por WhatsApp
                </a>
              </div>
            </div>
          </Reveal>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
