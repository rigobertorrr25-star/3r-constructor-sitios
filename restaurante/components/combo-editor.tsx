'use client';

// Armar un combo (2 dic 2026): qué productos de la carta lleva y cuántos de cada uno. Muestra cómo se reparte el precio.
import { useState, useTransition } from 'react';
import { saveComboAction } from '@/app/actions';
import { orOffline } from '@/lib/offline';
import { formatCop } from '@/lib/format';
import { splitComboPrice } from '@/lib/combo-price';
import { Alert, card, inputClass, primaryButton, quietButton } from './ui';
import { useT, useTr } from './i18n';

type Option = { id: string; name: string; price: number; station: string };
type Line = { productId: string; quantity: string };

export function ComboEditor({ comboId, price, initial, options }: { comboId: string; price: number; initial: Line[]; options: Option[] }) {
  const t = useT();
  const trx = useTr();
  const [lines, setLines] = useState<Line[]>(initial.length ? initial : [{ productId: '', quantity: '1' }, { productId: '', quantity: '1' }]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const byId = new Map(options.map((o) => [o.id, o]));
  const qty = (v: string) => Math.max(1, Math.min(20, Number.parseInt(v, 10) || 1));
  const picked = lines.filter((l) => byId.has(l.productId));
  const separate = picked.reduce((s, l) => s + byId.get(l.productId)!.price * qty(l.quantity), 0);
  const shares = splitComboPrice(
    price,
    picked.map((l) => ({ price: byId.get(l.productId)!.price, quantity: qty(l.quantity) })),
  );
  const set = (i: number, patch: Partial<Line>) => (setSaved(false), setLines((prev) => prev.map((l, j) => (j === i ? { ...l, ...patch } : l))));
  const save = (next: Line[]) =>
    start(async () => {
      setError(null);
      const result = await orOffline(saveComboAction(comboId, next.filter((l) => l.productId).map((l) => ({ productId: l.productId, quantity: qty(l.quantity) }))));
      if (result) setError(result);
      else setSaved(true);
    });

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
      <section className={card}>
        <ul className="space-y-3">
          {lines.map((l, i) => (
            <li key={i} className="grid grid-cols-[1fr_96px_auto] items-end gap-2">
              <div>
                <label className="text-sm font-medium" htmlFor={`combo-product-${i}`}>
                  {t('Producto')}
                </label>
                <select id={`combo-product-${i}`} className={`${inputClass} mt-1.5`} value={l.productId} onChange={(e) => set(i, { productId: e.target.value })}>
                  <option value="">{t('Elige…')}</option>
                  {options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name} · {formatCop(o.price)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-sm font-medium" htmlFor={`combo-qty-${i}`}>
                  {t('Cantidad')}
                </label>
                <input id={`combo-qty-${i}`} className={`${inputClass} mt-1.5`} inputMode="numeric" value={l.quantity} onChange={(e) => set(i, { quantity: e.target.value.replace(/\D/g, '') })} />
              </div>
              <button type="button" className={`${quietButton} mb-1`} onClick={() => (setSaved(false), setLines((prev) => prev.filter((_, j) => j !== i)))} aria-label={t('Quitar')}>
                ✕
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className={`${quietButton} mt-4`} onClick={() => setLines((prev) => [...prev, { productId: '', quantity: '1' }])}>
          {t('+ Otro producto')}
        </button>
        {error ? (
          <div className="mt-4">
            <Alert>{trx(error)}</Alert>
          </div>
        ) : null}
        {saved ? (
          <div className="mt-4">
            <Alert tone="ok">{t('Combo guardado.')}</Alert>
          </div>
        ) : null}
        <div className="mt-5 flex flex-wrap gap-2">
          <button type="button" className={primaryButton} disabled={pending} onClick={() => save(lines)}>
            {pending ? t('Guardando…') : t('Guardar combo')}
          </button>
          {initial.length ? (
            <button type="button" className={quietButton} disabled={pending} onClick={() => (setLines([]), save([]))}>
              {t('Ya no es combo')}
            </button>
          ) : null}
        </div>
      </section>
      <aside className={`${card} space-y-2 text-[15px]`}>
        <p className="flex justify-between">
          <span className="text-muted-foreground">{t('Precio del combo')}</span> {formatCop(price)}
        </p>
        <p className="flex justify-between">
          <span className="text-muted-foreground">{t('Por separado')}</span> {formatCop(separate)}
        </p>
        {separate > price ? (
          <p className="flex justify-between font-semibold text-success">
            <span>{t('El cliente ahorra')}</span> {formatCop(separate - price)}
          </p>
        ) : null}
        {picked.length ? (
          <div className="border-t border-white/[0.08] pt-2">
            <p className="text-[13px] text-muted-foreground">{t('En la cuenta sale así:')}</p>
            <ul className="mt-1 space-y-0.5 text-[14px]">
              {picked.map((l, i) => (
                <li key={l.productId} className="flex justify-between gap-2">
                  <span>
                    {qty(l.quantity) > 1 ? `${qty(l.quantity)} ` : ''}
                    {byId.get(l.productId)!.name}
                  </span>
                  <span className="tabular-nums">{formatCop(shares[i])}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <p className="pt-2 text-[12.5px] text-muted-foreground">
          {t('Cada producto va a su estación (cocina o barra) y descuenta su propia receta del inventario.')}
        </p>
      </aside>
    </div>
  );
}
