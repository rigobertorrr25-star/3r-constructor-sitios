'use client';

import { useState } from 'react';
import { cop, parseMoney, suggestPrice } from '@/lib/tools';

const input =
  'w-full rounded-[14px] border border-white/[0.1] bg-white/[0.03] px-4 py-3 text-[15.5px] text-foreground placeholder:text-muted-foreground/70 focus-visible:border-primary/60 focus-visible:outline-none';
const label = 'mb-1.5 block text-[14px] font-medium text-foreground';

/** Calculadora del precio de venta a partir del costo y la ganancia que se quiere. */
export function PriceTool() {
  const [cost, setCost] = useState('');
  const [margin, setMargin] = useState('40');
  const [tax, setTax] = useState('0');
  const [roundTo, setRoundTo] = useState('500');
  const result = suggestPrice({ cost: parseMoney(cost), marginPct: Number(margin), taxPct: Number(tax), roundTo: Number(roundTo) });

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <div className="space-y-4">
        <div>
          <label className={label} htmlFor="p-cost">
            ¿Cuánto te cuesta una unidad?
          </label>
          <input id="p-cost" className={input} inputMode="numeric" placeholder="6.000" value={cost} onChange={(e) => setCost(e.target.value)} />
          <p className="mt-1.5 text-[13px] text-muted-foreground">Suma ingredientes o compra, empaque y lo que se lleva cada unidad.</p>
        </div>
        <div>
          <label className={label} htmlFor="p-margin">
            ¿Cuánto quieres ganar del precio? <span className="text-muted-foreground">({margin} %)</span>
          </label>
          <input id="p-margin" type="range" min={5} max={85} step={5} value={margin} onChange={(e) => setMargin(e.target.value)} className="w-full accent-[var(--primary)]" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="p-tax">
              Impuesto
            </label>
            <select id="p-tax" className={input} value={tax} onChange={(e) => setTax(e.target.value)}>
              <option value="0">Sin impuesto</option>
              <option value="8">Impoconsumo 8 %</option>
              <option value="19">IVA 19 %</option>
            </select>
          </div>
          <div>
            <label className={label} htmlFor="p-round">
              Redondear a
            </label>
            <select id="p-round" className={input} value={roundTo} onChange={(e) => setRoundTo(e.target.value)}>
              <option value="0">Sin redondear</option>
              <option value="100">$100</option>
              <option value="500">$500</option>
              <option value="1000">$1.000</option>
            </select>
          </div>
        </div>
        <p className="text-[13px] text-muted-foreground">Confirma con tu contador qué impuesto le aplica a tu negocio.</p>
      </div>

      <div className="flex flex-col justify-center rounded-[24px] border border-white/[0.08] bg-white/[0.02] p-6" aria-live="polite">
        {result ? (
          <>
            <p className="text-[14px] text-muted-foreground">Precio de venta sugerido</p>
            <p className="mt-1 font-display text-[48px] font-bold leading-none text-foreground">{cop(result.price)}</p>
            <dl className="mt-6 space-y-2 text-[15px]">
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">Te cuesta</dt>
                <dd className="text-foreground">{cop(parseMoney(cost))}</dd>
              </div>
              {result.tax > 0 ? (
                <div className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">Impuesto incluido</dt>
                  <dd className="text-foreground">{cop(result.tax)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-4 border-t border-white/[0.06] pt-2">
                <dt className="text-muted-foreground">Ganas por unidad</dt>
                <dd className="font-semibold text-foreground">
                  {cop(result.profit)} <span className="font-normal text-muted-foreground">({Math.round(result.realMarginPct)} %)</span>
                </dd>
              </div>
            </dl>
          </>
        ) : (
          <p className="text-[15px] text-muted-foreground">Escribe cuánto te cuesta una unidad y aquí ves el precio.</p>
        )}
      </div>
    </div>
  );
}
