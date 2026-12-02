import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireStaff } from '@/lib/auth';
import { comboSummaries, getCombo } from '@/lib/combos';
import { getMenu } from '@/lib/orders';
import { ComboEditor } from '@/components/combo-editor';
import { PageTitle } from '@/components/ui';
import { getT } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';

// Armar un combo (2 dic 2026, pedido de Rigoberto).
export default async function ComboPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff('menu.edit');
  const { id } = await params;
  const t = await getT();
  const [menu, lines, combos] = await Promise.all([getMenu(staff.businessId), getCombo(staff, id), comboSummaries(staff.businessId)]);
  const product = menu.products.find((p) => p.id === id);
  if (!product) notFound();
  // Un combo no lleva otro combo ni a sí mismo.
  const options = menu.products
    .filter((p) => p.isActive && p.id !== id && !combos.has(p.id))
    .map((p) => ({ id: p.id, name: p.name, price: p.price, station: p.station }));
  return (
    <div className="space-y-6">
      <Link href="/app/carta" className="text-[14px] text-muted-foreground hover:text-foreground">
        ← {t('Carta')}
      </Link>
      <PageTitle
        title={t('Combo: {name}', { name: product.name })}
        text={t('Escoge los productos de la carta que lleva. Al pedirlo, cada uno sale en su comanda y descuenta su receta; el precio del combo se reparte entre ellos.')}
      />
      <ComboEditor comboId={product.id} price={product.price} initial={lines.map((l) => ({ productId: l.productId, quantity: String(l.quantity) }))} options={options} />
    </div>
  );
}
