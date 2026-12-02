import { BriefcaseIcon, ChatIcon, ClockIcon, GlobeIcon, QrIcon, SearchIcon, ShoppingBagIcon, StarIcon, UtensilsIcon } from '@/components/icons';
import type { Product } from '@/lib/products';

const ICONS = {
  globe: GlobeIcon,
  qr: QrIcon,
  utensils: UtensilsIcon,
  clock: ClockIcon,
  star: StarIcon,
  bag: ShoppingBagIcon,
  chat: ChatIcon,
  briefcase: BriefcaseIcon,
  search: SearchIcon,
} satisfies Record<Product['icon'], unknown>;

/** Ícono del producto dentro de su círculo de color (mismo estilo que /software). */
export function ProductIcon({ product, size = 43 }: { product: Pick<Product, 'icon' | 'hue'>; size?: number }) {
  const Icon = ICONS[product.icon];
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full transition-transform duration-300 group-hover:scale-110"
      style={{ width: size, height: size, backgroundColor: `oklch(0.3 0.12 ${product.hue} / 0.5)`, color: `oklch(0.92 0.08 ${product.hue})` }}
    >
      <Icon />
    </span>
  );
}
