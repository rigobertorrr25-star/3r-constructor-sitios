// Lista de lotes con su vencimiento (componente del servidor: recibe el traductor ya armado). 2 dic 2026.
import { formatQuantity } from '@/lib/units';
import { shortDate } from '@/lib/periods';
import type { Lot } from '@/lib/lots';
import { tr, type Lang, type T } from '@/lib/i18n';
import { DiscardLotButton } from './lot-forms';

export function LotList({ lots, t, lang, canDiscard, showItem = true }: { lots: Lot[]; t: T; lang: Lang; canDiscard: boolean; showItem?: boolean }) {
  return (
    <ul className="divide-y divide-white/[0.06]">
      {lots.map((l) => {
        const expired = l.daysLeft < 0;
        const tone = expired ? 'text-[#ffb4b5]' : l.daysLeft <= 3 ? 'text-warning' : 'text-muted-foreground';
        return (
          <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-[14.5px]">
            <span>
              {showItem ? <span className="font-semibold">{l.itemName}</span> : null}
              {showItem ? ' · ' : ''}
              {t('quedan {quantity}', { quantity: tr(lang, formatQuantity(l.remaining, l.unit, l.bottleSize)) })}
              {l.lotCode ? <span className="text-muted-foreground"> · {t('lote {code}', { code: l.lotCode })}</span> : null}
              <span className={`block text-[13px] ${tone}`}>
                {expired
                  ? l.daysLeft === -1
                    ? t('Se venció el {date} (ayer)', { date: shortDate(l.expiresOn, lang) })
                    : t('Se venció el {date} (hace {n} días)', { date: shortDate(l.expiresOn, lang), n: -l.daysLeft })
                  : l.daysLeft === 0
                    ? t('Se vence hoy')
                    : l.daysLeft === 1
                      ? t('Vence el {date} (mañana)', { date: shortDate(l.expiresOn, lang) })
                      : t('Vence el {date} (en {n} días)', { date: shortDate(l.expiresOn, lang), n: l.daysLeft })}
              </span>
            </span>
            {canDiscard && expired ? <DiscardLotButton lotId={l.id} /> : null}
          </li>
        );
      })}
    </ul>
  );
}
