'use client';

// «Dar de baja» lo que queda de un lote vencido (2 dic 2026): sale del inventario como merma.
import { useState, useTransition } from 'react';
import { discardLotAction } from '@/app/actions';
import { orOffline } from '@/lib/offline';
import { quietButton } from './ui';
import { useT, useTr } from './i18n';

export function DiscardLotButton({ lotId }: { lotId: string }) {
  const t = useT();
  const trx = useTr();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  return (
    <span className="flex flex-col items-end gap-1">
      {confirm ? (
        <span className="flex gap-1.5">
          <button
            type="button"
            disabled={pending}
            className={`${quietButton} !border-[#ff8a8a]/60 text-[#ffb4b5]`}
            onClick={() =>
              start(async () => {
                setError(await orOffline(discardLotAction(lotId)));
                setConfirm(false);
              })
            }
          >
            {pending ? t('Guardando…') : t('Sí, se botó')}
          </button>
          <button type="button" className={quietButton} onClick={() => setConfirm(false)}>
            {t('Cancelar')}
          </button>
        </span>
      ) : (
        <button type="button" className={quietButton} onClick={() => setConfirm(true)}>
          {t('Dar de baja')}
        </button>
      )}
      {error ? <span className="text-[12px] text-[#ffb4b5]">{trx(error)}</span> : null}
    </span>
  );
}
