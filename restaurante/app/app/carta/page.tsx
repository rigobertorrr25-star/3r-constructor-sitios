import { CategoryStations, LibraryPhotos, MenuImport } from '@/components/menu-import';
import { BulkPhotos } from '@/components/bulk-photos';
import { requireStaff } from '@/lib/auth';
import { getMenu } from '@/lib/orders';
import { productCosts } from '@/lib/inventory';
import { comboSummaries } from '@/lib/combos';
import { can } from '@/lib/permissions';
import { MenuEditor } from '@/components/menu-editor';
import { PageTitle } from '@/components/ui';
import { getT } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';
// Leer la carta de un PDF o fotos con IA puede tardar más de lo normal.
export const maxDuration = 60;

export default async function MenuPage() {
  const staff = await requireStaff('orders.take');
  const t = await getT();
  const menu = await getMenu(staff.businessId);
  const canEdit = can(staff.role, 'menu.edit');
  const canRecipe = can(staff.role, 'inventory.manage');
  const costs = canRecipe ? Object.fromEntries(await productCosts(staff.businessId)) : {};
  const combos = Object.fromEntries(await comboSummaries(staff.businessId));
  return (
    <div className="space-y-6">
      <PageTitle
        title={t('Carta')}
        text={
          canEdit && staff.barOnly
            ? t('La misma carta para todas las sedes. Todo lo que se pide va a la barra. Los cambios de precio quedan en la auditoría y no tocan lo ya pedido.')
            : canEdit
            ? t('La misma carta para todas las sedes. Cada categoría va a cocina o a barra; un producto puede ir a otra estación. Los cambios de precio quedan en la auditoría y no tocan lo ya pedido.')
            : t('Marca aquí lo que se acabó: los meseros ya no lo podrán pedir hasta que vuelva a haber.')
        }
      />
      {menu.products.length && (canEdit || canRecipe) ? (
        // Recetario en PDF con la foto de cada plato (9 nov 2026, pedido de Rigoberto).
        <a href="/app/carta/recetario" className="inline-flex rounded-xl border border-white/[0.12] px-4 py-2.5 text-[15px] font-medium hover:bg-white/[0.06]">
          {t('Descargar recetario (PDF)')}
        </a>
      ) : null}
      {canEdit ? <MenuImport barOnly={staff.barOnly} open={menu.categories.length === 0} /> : null}
      {canEdit && !staff.barOnly && menu.categories.length ? (
        <CategoryStations
          categories={menu.categories.map((c) => ({ id: c.id, name: c.name, station: c.station, products: menu.products.filter((p) => p.categoryId === c.id).length }))}
        />
      ) : null}
      {canEdit && menu.products.length ? (
        <BulkPhotos
          products={menu.categories.flatMap((c) =>
            menu.products.filter((p) => p.isActive && p.categoryId === c.id).map((p) => ({ id: p.id, name: p.name, category: c.name, hasPhoto: !!p.photo })),
          )}
        />
      ) : null}
      {canEdit && menu.products.length ? <LibraryPhotos withoutPhoto={menu.products.filter((p) => p.isActive && !p.photo).length} /> : null}
      <MenuEditor categories={menu.categories} products={menu.products} canEdit={canEdit} canRecipe={canRecipe} costs={costs} barOnly={staff.barOnly} combos={combos} />
    </div>
  );
}
