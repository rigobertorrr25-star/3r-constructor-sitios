import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeftIcon, ArrowRightIcon } from '@/components/icons';
import { ProductIcon } from '@/components/product-icon';
import { Reveal } from '@/components/reveal';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { whatsappLink } from '@/components/whatsapp-button';
import { PRODUCTS, productBySlug } from '@/lib/products';

export const dynamicParams = false;

export function generateStaticParams() {
  return PRODUCTS.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = productBySlug((await params).slug);
  if (!p) return {};
  const title = `${p.name} — 3R`;
  const url = `/productos/${p.slug}`;
  return {
    title,
    description: p.tagline,
    alternates: { canonical: url },
    openGraph: { title, description: p.tagline, siteName: '3R', locale: 'es_CO', type: 'website', url },
    twitter: { card: 'summary_large_image', title, description: p.tagline },
  };
}

const pill =
  'inline-flex items-center justify-center gap-2 rounded-full px-[25.5px] py-[12.75px] text-[14.875px] transition duration-300 ease-[var(--ease-emphasized)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]';
const card = 'rounded-[32px] border border-white/[0.08] bg-card shadow-[var(--shadow-glass)]';

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const p = productBySlug((await params).slug);
  if (!p) notFound();
  const others = PRODUCTS.filter((o) => o.slug !== p.slug && o.group === p.group).concat(PRODUCTS.filter((o) => o.group !== p.group)).slice(0, 3);
  const accent = `oklch(0.8 0.12 ${p.hue})`;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: p.name,
    description: p.tagline,
    areaServed: 'CO',
    provider: { '@type': 'Organization', name: '3R', url: 'https://3rpaginas.com' },
    url: `https://3rpaginas.com/productos/${p.slug}`,
  };

  return (
    <div className="min-h-screen overflow-x-clip" style={{ backgroundImage: 'var(--gradient-hero)' }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <SiteHeader current="productos" whatsapp={p.whatsapp} />
      <main className="mx-auto max-w-[1224px] px-4 sm:px-[34px]">
        <Link href="/productos" className="mt-8 inline-flex items-center gap-2 text-[14.5px] text-muted-foreground transition hover:text-foreground">
          <ArrowLeftIcon />
          Todos los productos
        </Link>

        <section className="grid gap-10 pb-16 pt-8 lg:grid-cols-[1.25fr_1fr] lg:items-start">
          <div>
            <ProductIcon product={p} size={52} />
            <h1 className="rise mt-6 font-display font-bold tracking-[-0.025em] text-foreground" style={{ fontSize: 'clamp(2.2rem, 5vw, 3.4rem)', lineHeight: 1.15 }}>
              {p.name}
            </h1>
            <p className="rise mt-5 max-w-[620px] text-[18px] leading-[1.55] text-muted-foreground" style={{ animationDelay: '80ms' }}>
              {p.tagline}
            </p>
            <div className="rise mt-8 rounded-[24px] border border-white/[0.08] bg-white/[0.02] p-6" style={{ animationDelay: '160ms' }}>
              <p className="text-[13px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">Lo que pasa hoy</p>
              <p className="mt-2 text-[16px] leading-[1.55] text-foreground">{p.problem}</p>
            </div>
          </div>

          <aside className={`${card} rise p-[26px] sm:p-8 lg:sticky lg:top-28`} style={{ animationDelay: '200ms' }}>
            <p className="text-[14px] text-muted-foreground">{p.priceNote.startsWith('desde') ? 'Desde' : 'Precio'}</p>
            <p className="mt-1 font-display text-[44px] font-bold leading-none text-foreground">{p.price}</p>
            <p className="mt-2 text-[15px] text-muted-foreground">{p.priceNote.replace(/^desde,?\s*/, '') || 'en pesos colombianos'}</p>
            {p.extra ? <p className="mt-5 border-t border-white/[0.06] pt-4 text-[14.5px] leading-[1.5] text-muted-foreground">{p.extra}</p> : null}
            <a
              href={whatsappLink(p.whatsapp)}
              target="_blank"
              rel="noopener noreferrer"
              className={`${pill} shine mt-6 w-full bg-primary font-medium text-primary-foreground hover:shadow-[var(--shadow-glow)]`}
            >
              Lo quiero, escribir por WhatsApp
              <ArrowRightIcon />
            </a>
            {p.more ? (
              <Link href={p.more.href} className={`${pill} mt-3 w-full border border-white/[0.08] bg-white/[0.014] hover:bg-white/[0.06]`}>
                {p.more.label}
              </Link>
            ) : null}
          </aside>
        </section>

        <section aria-labelledby="h-incluye" className="pb-16">
          <Reveal>
            <h2 id="h-incluye" className="font-display text-[28px] font-bold tracking-tight text-foreground sm:text-[34px]">
              Qué incluye
            </h2>
          </Reveal>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {p.features.map((f, i) => (
              <Reveal as="li" key={f} delayMs={i * 50}>
                <div className="flex h-full gap-3 rounded-[20px] border border-white/[0.06] bg-white/[0.02] p-4">
                  <span className="mt-[7px] size-2 shrink-0 rounded-full" style={{ backgroundColor: accent }} aria-hidden="true" />
                  <span className="text-[15.5px] leading-[1.5] text-foreground">{f}</span>
                </div>
              </Reveal>
            ))}
          </ul>
        </section>

        <section aria-labelledby="h-ganas" className="pb-16">
          <Reveal>
            <div className={`${card} p-[26px] sm:p-10`}>
              <h2 id="h-ganas" className="font-display text-[26px] font-bold tracking-tight text-foreground sm:text-[32px]">
                Lo que ganas
              </h2>
              <ul className="mt-6 grid gap-5 md:grid-cols-3">
                {p.wins.map((w) => (
                  <li key={w} className="border-l-2 pl-4 text-[16px] leading-[1.45] text-foreground" style={{ borderColor: accent }}>
                    {w}
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
        </section>

        {p.faqs.length > 0 ? (
          <section aria-labelledby="h-faq" className="mx-auto max-w-[760px] pb-16">
            <Reveal>
              <h2 id="h-faq" className="text-center font-display text-[28px] font-bold tracking-tight text-foreground">
                Preguntas
              </h2>
            </Reveal>
            <div className="mt-6 space-y-3">
              {p.faqs.map((item) => (
                <details key={item.q} className="group rounded-[24px] border border-white/[0.08] bg-card px-6 py-4 shadow-[var(--shadow-glass)] transition duration-300 hover:border-white/[0.16]">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[16px] font-medium text-foreground [&::-webkit-details-marker]:hidden">
                    {item.q}
                    <span className="text-primary transition group-open:rotate-45" aria-hidden="true">
                      +
                    </span>
                  </summary>
                  <p className="mt-3 text-[15px] leading-[1.55] text-muted-foreground">{item.a}</p>
                </details>
              ))}
            </div>
          </section>
        ) : null}

        <section aria-labelledby="h-otros" className="pb-24">
          <h2 id="h-otros" className="font-display text-[24px] font-bold tracking-tight text-foreground">
            También te puede servir
          </h2>
          <ul className="mt-6 grid gap-[17px] md:grid-cols-3">
            {others.map((o) => (
              <li key={o.slug}>
                <Link
                  href={`/productos/${o.slug}`}
                  className={`${card} group flex h-full items-start gap-4 p-5 transition duration-300 hover:-translate-y-1 hover:border-white/[0.18]`}
                >
                  <ProductIcon product={o} size={38} />
                  <span>
                    <span className="block font-display text-[17px] font-semibold text-foreground">{o.name}</span>
                    <span className="mt-1 block text-[14px] text-muted-foreground">
                      {o.priceNote.startsWith('desde') ? 'Desde ' : ''}
                      {o.price}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
