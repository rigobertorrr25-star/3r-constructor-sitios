import type { MetadataRoute } from 'next';
import { PRODUCTS } from '@/lib/products';

export default function sitemap(): MetadataRoute.Sitemap {
  const base = 'https://3rpaginas.com';
  const now = new Date();
  return [
    { url: base, lastModified: now, changeFrequency: 'weekly', priority: 1 },
    { url: `${base}/software`, lastModified: new Date('2026-10-05'), changeFrequency: 'monthly', priority: 0.8 },
    { url: `${base}/productos`, lastModified: new Date('2026-12-02'), changeFrequency: 'monthly', priority: 0.9 },
    ...PRODUCTS.map((p) => ({ url: `${base}/productos/${p.slug}`, lastModified: new Date('2026-12-02'), changeFrequency: 'monthly' as const, priority: 0.7 })),
    { url: `${base}/herramientas`, lastModified: new Date('2026-12-02'), changeFrequency: 'monthly', priority: 0.7 },
    { url: `${base}/terminos`, lastModified: new Date('2026-11-08'), changeFrequency: 'yearly', priority: 0.2 },
    { url: `${base}/privacidad`, lastModified: new Date('2026-09-26'), changeFrequency: 'yearly', priority: 0.2 },
  ];
}
