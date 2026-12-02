import Link from 'next/link';
import { requireStaff } from '@/lib/auth';
import { listCustomers, receivables } from '@/lib/customers';
import { formatCop } from '@/lib/format';
import { can } from '@/lib/permissions';
import { CustomerForm } from '@/components/customer-forms';
import { LoyaltySettingsForm } from '@/components/loyalty-forms';
import { loyaltySettings, pointsByCustomer } from '@/lib/loyalty';
import { Empty, PageTitle, card, inputClass, quietButton } from '@/components/ui';
import { getT } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';

// Clientes y su crédito («fiado», 2 dic 2026, pedido de Rigoberto): cupo, lo que deben y lo que les queda.
export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; credito?: string }> }) {
  const staff = await requireStaff('customers.view');
  const t = await getT();
  const sp = await searchParams;
  const q = String(sp.q ?? '').slice(0, 60);
  const onlyCredit = sp.credito === '1';
  const [customers, owed, settings, points] = await Promise.all([
    listCustomers(staff, { filter: q, withCredit: onlyCredit }),
    receivables(staff),
    loyaltySettings(staff.businessId),
    pointsByCustomer(staff),
  ]);
  const withPoints = settings.every > 0 || points.size > 0;
  const canLimit = can(staff.role, 'credit.manage');
  const chip = (active: boolean) =>
    `rounded-full px-4 py-1.5 text-[14px] ${active ? 'bg-primary text-primary-foreground' : 'border border-white/[0.1] text-muted-foreground hover:text-foreground'}`;

  return (
    <div className="space-y-6">
      <PageTitle title={t('Clientes')} text={t('Clientes con crédito («fiado») y puntos de fidelidad: cuánto pueden deber, cuánto deben, sus abonos y sus puntos.')}>
        <a href="/app/clientes/csv" className={quietButton}>
          {t('Descargar cartera (Excel)')}
        </a>
      </PageTitle>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <div className="rounded-[22px] border border-[#ff8a8a]/40 bg-[#ff8a8a]/10 p-4">
          <p className="text-[13px] text-muted-foreground">{t('Te deben en total')}</p>
          <p className="font-display text-[28px] font-bold tabular-nums">{formatCop(owed.total)}</p>
          <p className="text-[13px] text-muted-foreground">{owed.customers === 1 ? t('1 cliente') : t('{n} clientes', { n: owed.customers })}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Link href="/app/clientes" className={chip(!onlyCredit)}>
          {t('Todos')}
        </Link>
        <Link href="/app/clientes?credito=1" className={chip(onlyCredit)}>
          {t('Con crédito')}
        </Link>
        <form action="/app/clientes" className="flex items-center gap-1.5">
          {onlyCredit ? <input type="hidden" name="credito" value="1" /> : null}
          <label htmlFor="clientes-q" className="sr-only">
            {t('Buscar')}
          </label>
          <input id="clientes-q" name="q" defaultValue={q} placeholder={t('Nombre, teléfono o cédula')} className={`${inputClass} !w-56 py-1.5`} />
          <button type="submit" className={quietButton}>
            {t('Buscar')}
          </button>
        </form>
      </div>

      <section className={card}>
        {customers.length === 0 ? (
          <Empty>{q ? t('No hay clientes con «{q}».', { q }) : t('Todavía no hay clientes.')}</Empty>
        ) : (
          <div className="-mx-2 overflow-x-auto">
            <table className="w-full min-w-[560px] text-[14.5px]">
              <thead>
                <tr className="text-left text-[12.5px] text-muted-foreground">
                  <th className="px-2 py-2 font-medium">{t('Cliente')}</th>
                  <th className="px-2 py-2 text-right font-medium">{t('Cupo')}</th>
                  <th className="px-2 py-2 text-right font-medium">{t('Debe')}</th>
                  <th className="px-2 py-2 text-right font-medium">{t('Disponible')}</th>
                  {withPoints ? <th className="px-2 py-2 text-right font-medium">{t('Puntos')}</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {customers.map((c) => (
                  <tr key={c.id}>
                    <td className="px-2 py-2.5">
                      <Link href={`/app/clientes/${c.id}`} className="font-semibold hover:underline">
                        {c.name}
                      </Link>
                      <span className="block text-[12.5px] text-muted-foreground">
                        {c.phone}
                        {c.document ? ` · ${c.document}` : ''}
                      </span>
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{c.creditLimit ? formatCop(c.creditLimit) : '—'}</td>
                    <td className={`px-2 py-2.5 text-right font-semibold tabular-nums ${c.balance > 0 ? 'text-[#ffb4b5]' : ''}`}>{formatCop(c.balance)}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{c.creditLimit ? formatCop(c.available) : '—'}</td>
                    {withPoints ? <td className="px-2 py-2.5 text-right tabular-nums">{points.get(c.id) ?? 0}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {can(staff.role, 'locations.manage') ? (
        // Puntos de fidelidad (2 dic 2026), aparte de la tarjeta de sellos.
        <section className={card}>
          <h2 className="font-display text-[18px] font-bold">{t('Puntos de fidelidad')}</h2>
          <p className="mb-3 text-[13.5px] text-muted-foreground">
            {t('Al cobrar, la caja anota al cliente por su teléfono: gana puntos por lo que paga y los puede canjear como descuento. Es aparte de la tarjeta de sellos.')}
          </p>
          <LoyaltySettingsForm every={settings.every} value={settings.value} />
        </section>
      ) : null}

      <section className={card}>
        <h2 className="mb-3 font-display text-[18px] font-bold">{t('Nuevo cliente')}</h2>
        <CustomerForm canLimit={canLimit} />
        {!canLimit ? <p className="mt-2 text-[13px] text-muted-foreground">{t('El cupo de crédito lo pone el dueño o el administrador.')}</p> : null}
      </section>
    </div>
  );
}
