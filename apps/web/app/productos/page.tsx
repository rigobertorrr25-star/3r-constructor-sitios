import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRightIcon } from '@/components/icons';
import { ProductIcon } from '@/components/product-icon';
import { Reveal } from '@/components/reveal';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { whatsappLink } from '@/components/whatsapp-button';
import { GROUP_LABEL, PRODUCT_GROUPS, PRODUCTS } from '@/lib/products';

const title = 'Productos de 3R — Todo para tu negocio';
const description =
  'Páginas web, menú con QR, Restaurant Control, control de asistencia, tarjeta de sellos, tienda en línea, chatbot de WhatsApp y software para empresas. Hecho en Cartagena, con precios claros.';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/productos' },
  openGraph: { title, description, siteName: '3R', locale: 'es_CO', type: 'website', url: '/productos' },
  twitter: { card: 'summary_large_image', title, description },
};

const pill =
  'inline-flex items-center justify-center gap-2 rounded-full px-[25.5px] py-[12.75px] text-[14.875px] transition duration-300 ease-[var(--ease-emphasized)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]';
const card = 'rounded-[32px] border border-white/[0.08] bg-card shadow-[var(--shadow-glass)]';

export default function ProductsPage() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Productos de 3R',
    itemListElement: PRODUCTS.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.name, url: `https://3rpaginas.com/productos/${p.slug}` })),
  };
  return (
    <div className="min-h-screen overflow-x-clip" style={{ backgroundImage: 'var(--gradient-hero)' }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <SiteHeader current="productos" />
      <main>
        <section className="relative overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{ maskImage: 'linear-gradient(to bottom, black 35%, transparent 90%)', WebkitMaskImage: 'linear-gradient(to bottom, black 35%, transparent 90%)' }}
          >
            <span className="orb orb-a absolute -top-20 right-[-6%] size-[380px] bg-primary/25 sm:size-[460px]" />
            <span className="orb orb-b absolute bottom-[-14%] left-[-8%] size-[340px] bg-secondary/15 sm:size-[420px]" />
          </div>
          <div className="relative mx-auto flex max-w-[860px] flex-col items-center px-4 pb-16 pt-12 text-center sm:px-[34px] sm:pt-[84px]">
            <p className="rise text-[12.75px] uppercase tracking-[0.3em] text-muted-foreground">Productos de 3R</p>
            <h1
              className="rise mt-5 font-display font-bold tracking-[-0.025em] text-foreground sm:mt-6"
              style={{ fontSize: 'clamp(2.4rem, 6vw, 3.984rem)', lineHeight: 1.2, animationDelay: '80ms' }}
            >
              Todo lo que tu negocio necesita, <span className="text-spectrum">de un mismo equipo</span>
            </h1>
            <p className="rise mt-6 max-w-[640px] text-[17px] leading-[1.55] text-muted-foreground sm:text-[19px]" style={{ animationDelay: '160ms' }}>
              Que te encuentren en internet, que el pedido llegue a la cocina, que la caja cuadre y que el cliente vuelva. Empiezas con
              lo que necesitas hoy y sumas lo demás cuando quieras.
            </p>
            <div className="rise mt-8 flex flex-wrap items-center justify-center gap-3 sm:mt-10" style={{ animationDelay: '240ms' }}>
              <a
                href={whatsappLink('Hola, quiero saber qué producto de 3R le sirve a mi negocio')}
                target="_blank"
                rel="noopener noreferrer"
                className={`${pill} shine bg-primary font-medium text-primary-foreground hover:shadow-[var(--shadow-glow)]`}
              >
                ¿Cuál me sirve?
                <ArrowRightIcon />
              </a>
              <Link href="/herramientas" className={`${pill} border border-white/[0.08] bg-white/[0.014] hover:bg-white/[0.06]`}>
                Herramientas gratis
              </Link>
            </div>
          </div>
        </section>

        {PRODUCT_GROUPS.map((group) => {
          const items = PRODUCTS.filter((p) => p.group === group);
          return (
            <section key={group} aria-labelledby={`h-${group}`} className="mx-auto max-w-[1224px] px-4 pb-20 sm:px-[34px]">
              <Reveal>
                <h2 id={`h-${group}`} className="font-display text-[28px] font-bold tracking-tight text-foreground sm:text-[34px]">
                  {GROUP_LABEL[group].title}
                </h2>
                <p className="mt-2 text-[16px] text-muted-foreground">{GROUP_LABEL[group].text}</p>
              </Reveal>
              <ul className="mt-8 grid grid-cols-1 gap-[17px] md:grid-cols-2 lg:grid-cols-3">
                {items.map((p, i) => (
                  <Reveal as="li" key={p.slug} delayMs={i * 80}>
                    <Link
                      href={`/productos/${p.slug}`}
                      className={`${card} group flex h-full flex-col p-[26px] transition duration-300 hover:-translate-y-1 hover:border-white/[0.18] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]`}
                    >
                      <ProductIcon product={p} />
                      <h3 className="mt-5 font-display text-[21px] font-semibold text-foreground">{p.name}</h3>
                      <p className="mt-2 flex-1 text-[15px] leading-[1.5] text-muted-foreground">{p.tagline}</p>
                      <div className="mt-5 flex items-end justify-between gap-3 border-t border-white/[0.06] pt-4">
                        <p className="text-[14px] text-muted-foreground">
                          <span className="block font-display text-[22px] font-bold text-foreground">{p.price}</span>
                          {p.priceNote}
                        </p>
                        <span className="inline-flex items-center gap-1.5 text-[14px] font-medium text-primary">
                          Ver más
                          <ArrowRightIcon />
                        </span>
                      </div>
                    </Link>
                  </Reveal>
                ))}
              </ul>
            </section>
          );
        })}

        <section aria-labelledby="h-juntos" className="mx-auto max-w-[1224px] px-4 pb-24 sm:px-[34px]">
          <Reveal>
            <div className={`${card} flex flex-col items-center gap-5 p-[26px] text-center sm:p-12`}>
              <h2 id="h-juntos" className="max-w-[640px] font-display text-[28px] font-bold leading-[1.2] tracking-tight text-foreground sm:text-[36px]">
                Todo funciona mejor <span className="text-spectrum">junto</span>
              </h2>
              <p className="max-w-[560px] text-[16px] text-muted-foreground">
                Si tienes tu página con nosotros, la instalación de Restaurant Control y del control de asistencia te sale más barata. Cuéntanos
                de tu negocio y te armamos un plan con lo que de verdad vas a usar.
              </p>
              <a
                href={whatsappLink('Hola, quiero armar un plan con varios productos de 3R para mi negocio')}
                target="_blank"
                rel="noopener noreferrer"
                className={`${pill} shine bg-primary font-medium text-primary-foreground hover:shadow-[var(--shadow-glow)]`}
              >
                Armar mi plan por WhatsApp
                <ArrowRightIcon />
              </a>
            </div>
          </Reveal>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
