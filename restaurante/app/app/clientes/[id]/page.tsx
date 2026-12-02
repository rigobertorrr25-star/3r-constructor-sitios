import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireStaff } from '@/lib/auth';
import { customerStatement } from '@/lib/customers';
import { customerPoints } from '@/lib/loyalty';
import { formatCop, formatDateTime } from '@/lib/format';
import { can } from '@/lib/permissions';
import { CreditPaymentForm, CustomerForm, VoidCreditPaymentForm } from '@/components/customer-forms';
import { Empty, card, quietButton } from '@/components/ui';
import { getLang } from '@/lib/i18n/server';
import { makeT } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

const PAY_LABEL: Record<string, string> = { cash: 'Efectivo', card: 'Datáfono', transfer: 'Transferencia', nequi: 'Nequi', breb: 'Bre-B' };

// Extracto de un cliente: cada venta a crédito y cada abono con el saldo que iba quedando (2 dic 2026).
export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaff('customers.view');
  const lang = await getLang();
  const t = makeT(lang);
  const { id } = await params;
  const [data, points] = await Promise.all([customerStatement(staff, id), customerPoints(staff, id)]);
  if (!data) notFound();
  const { customer: c, lines } = data;
  const canLimit = can(staff.role, 'credit.manage');
  const canCollect = can(staff.role, 'cash.operate');
  const canVoid = can(staff.role, 'cash.correct');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/app/clientes" className="text-[14px] text-muted-foreground hover:text-foreground">
            ← {t('Clientes')}
          </Link>
          <h1 className="mt-1 font-display text-[26px] font-bold">{c.name}</h1>
          <p className="text-[14px] text-muted-foreground">
            {c.phone}
            {c.document ? ` · ${c.document}` : ''}
            {c.notes ? ` · ${c.notes}` : ''}
          </p>
        </div>
        <a href={`/app/clientes/${c.id}/csv`} className={quietButton}>
          {t('Descargar extracto (Excel)')}
        </a>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-[22px] border border-[#ff8a8a]/40 bg-[#ff8a8a]/10 p-4">
          <p className="text-[13px] text-muted-foreground">{t('Debe')}</p>
          <p className="font-display text-[26px] font-bold tabular-nums">{formatCop(c.balance)}</p>
        </div>
        <div className="rounded-[22px] border border-white/[0.08] bg-card p-4">
          <p className="text-[13px] text-muted-foreground">{t('Cupo')}</p>
          <p className="font-display text-[26px] font-bold tabular-nums">{formatCop(c.creditLimit)}</p>
        </div>
        <div className="rounded-[22px] border border-success/40 bg-success/10 p-4">
          <p className="text-[13px] text-muted-foreground">{t('Disponible')}</p>
          <p className="font-display text-[26px] font-bold tabular-nums">{formatCop(c.available)}</p>
        </div>
      </div>

      {canCollect && c.balance > 0 ? (
        <section className={card}>
          <h2 className="mb-3 font-display text-[18px] font-bold">{t('Recibir un abono')}</h2>
          <CreditPaymentForm customerId={c.id} balance={c.balance} />
        </section>
      ) : null}

      <section className={card}>
        <h2 className="mb-3 font-display text-[18px] font-bold">{t('Extracto')}</h2>
        {lines.length === 0 ? (
          <Empty>{t('Todavía no tiene ventas a crédito ni abonos.')}</Empty>
        ) : (
          <div className="-mx-2 overflow-x-auto">
            <table className="w-full min-w-[620px] text-[14.5px]">
              <thead>
                <tr className="text-left text-[12.5px] text-muted-foreground">
                  <th className="px-2 py-2 font-medium">{t('Fecha')}</th>
                  <th className="px-2 py-2 font-medium">{t('Concepto')}</th>
                  <th className="px-2 py-2 text-right font-medium">{t('Cargo')}</th>
                  <th className="px-2 py-2 text-right font-medium">{t('Abono')}</th>
                  <th className="px-2 py-2 text-right font-medium">{t('Saldo')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {[...lines].reverse().map((l) => (
                  <tr key={l.id} className={l.voided ? 'text-muted-foreground line-through decoration-1' : ''}>
                    <td className="px-2 py-2.5 align-top whitespace-nowrap">{formatDateTime(l.createdAt, staff.timezone, lang)}</td>
                    <td className="px-2 py-2.5 align-top">
                      {l.kind === 'charge'
                        ? t('Venta a crédito · {note}', { note: l.note ?? '' })
                        : t('Abono en {method}', { method: t(PAY_LABEL[l.method ?? 'cash'] ?? l.method ?? '') })}
                      <span className="block text-[12.5px] text-muted-foreground no-underline">
                        {l.createdBy}
                        {l.reference ? ` · ${l.reference}` : ''}
                        {l.voided ? ` · ${t('Anulado: {reason}', { reason: l.voidReason ?? '' })}` : ''}
                      </span>
                      {canVoid && l.kind === 'payment' && !l.voided ? <VoidCreditPaymentForm entryId={l.id} customerId={c.id} /> : null}
                    </td>
                    <td className="px-2 py-2.5 text-right align-top tabular-nums">{l.kind === 'charge' ? formatCop(l.amount) : ''}</td>
                    <td className="px-2 py-2.5 text-right align-top tabular-nums">{l.kind === 'payment' ? formatCop(l.amount) : ''}</td>
                    <td className="px-2 py-2.5 text-right align-top font-semibold tabular-nums">{formatCop(l.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {points.lines.length ? (
        <section className={card}>
          <h2 className="font-display text-[18px] font-bold">{t('Puntos: {n}', { n: points.points })}</h2>
          <ul className="mt-2 divide-y divide-white/[0.06] text-[14.5px]">
            {[...points.lines].reverse().map((l) => (
              <li key={l.id} className={`flex justify-between gap-3 py-2 ${l.voided ? 'text-muted-foreground line-through' : ''}`}>
                <span>
                  {l.kind === 'earn' ? t('Ganó') : t('Canjeó')} {l.note ? `· ${l.note}` : ''}
                  <span className="block text-[12.5px] text-muted-foreground">
                    {formatDateTime(l.createdAt, staff.timezone, lang)} · {l.createdBy}
                  </span>
                </span>
                <span className={`tabular-nums ${l.points > 0 ? 'text-success' : 'text-[#ffb4b5]'}`}>
                  {l.points > 0 ? '+' : ''}
                  {l.points} · {t('quedan {n}', { n: l.balance })}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className={card}>
        <h2 className="mb-3 font-display text-[18px] font-bold">{t('Datos del cliente')}</h2>
        <CustomerForm canLimit={canLimit} customer={{ id: c.id, name: c.name, phone: c.phone, document: c.document, notes: c.notes, creditLimit: c.creditLimit }} />
      </section>
    </div>
  );
}
