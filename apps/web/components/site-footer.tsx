import Link from 'next/link';
import { InstagramIcon } from '@/components/icons';

/** Pie de las páginas públicas nuevas (productos y herramientas). */
export function SiteFooter() {
  return (
    <footer className="mx-auto w-full max-w-[1224px] px-4 sm:px-[34px]">
      <div className="flex flex-col items-center gap-4 border-t border-white/[0.06] pt-8 pb-24 text-center text-sm text-muted-foreground sm:pb-8">
        <a
          href="https://www.instagram.com/3r.paginas_/"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] px-4 py-2 text-foreground transition hover:bg-white/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
        >
          <InstagramIcon size={18} />
          @3r.paginas_
        </a>
        <p className="flex flex-wrap justify-center gap-x-2 gap-y-1">
          <span>© 2026 3R — Cartagena</span>·
          <Link href="/productos" className="transition hover:text-foreground">
            Productos
          </Link>
          ·
          <Link href="/herramientas" className="transition hover:text-foreground">
            Herramientas gratis
          </Link>
          ·
          <Link href="/privacidad" className="transition hover:text-foreground">
            Privacidad
          </Link>
          ·
          <Link href="/terminos" className="transition hover:text-foreground">
            Términos
          </Link>
        </p>
      </div>
    </footer>
  );
}
