import Link from 'next/link';
import { ArrowRightIcon } from '@/components/icons';
import { Logo } from '@/components/logo';
import { whatsappLink } from '@/components/whatsapp-button';

const link = 'hidden rounded-full px-4 py-2 text-[14.875px] text-muted-foreground transition hover:text-foreground';

/** Encabezado de las páginas públicas nuevas (productos y herramientas). Todo termina en WhatsApp. */
export function SiteHeader({ current, whatsapp = 'Hola, quiero información sobre los servicios de 3R' }: { current?: 'productos' | 'herramientas'; whatsapp?: string }) {
  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-background/70 backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-[1224px] items-center justify-between px-4 py-5 sm:px-[34px]">
        <Link href="/" aria-label="3R — Inicio" className="text-foreground">
          <Logo size={38} />
        </Link>
        <nav aria-label="Principal" className="flex items-center gap-1 sm:gap-2">
          <Link href="/" className={`${link} lg:block`}>
            Páginas web
          </Link>
          <Link href="/productos" aria-current={current === 'productos' ? 'page' : undefined} className={`${link} !block ${current === 'productos' ? 'text-foreground' : ''}`}>
            Productos
          </Link>
          <Link href="/herramientas" aria-current={current === 'herramientas' ? 'page' : undefined} className={`${link} md:block ${current === 'herramientas' ? 'text-foreground' : ''}`}>
            Herramientas gratis
          </Link>
          <Link href="/software" className={`${link} lg:block`}>
            Para empresas
          </Link>
          <a
            href={whatsappLink(whatsapp)}
            target="_blank"
            rel="noopener noreferrer"
            className="shine inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-[17px] py-[8.5px] text-[14.875px] font-medium text-primary-foreground transition hover:shadow-[var(--shadow-glow)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
          >
            Hablemos
            <span className="hidden sm:inline-flex">
              <ArrowRightIcon />
            </span>
          </a>
        </nav>
      </div>
    </header>
  );
}
