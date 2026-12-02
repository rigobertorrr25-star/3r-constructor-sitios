'use client';

import { useState } from 'react';
import { whatsappUrl } from '@/lib/tools';

const input =
  'w-full rounded-[14px] border border-white/[0.1] bg-white/[0.03] px-4 py-3 text-[15.5px] text-foreground placeholder:text-muted-foreground/70 focus-visible:border-primary/60 focus-visible:outline-none';
const label = 'mb-1.5 block text-[14px] font-medium text-foreground';

/** Arma el enlace wa.me para poner en la bio de Instagram, en Google o en un botón. */
export function WhatsAppTool() {
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('Hola, vi su página y quiero información');
  const [copied, setCopied] = useState(false);
  const link = whatsappUrl(phone, message);

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <div className="space-y-4">
        <div>
          <label className={label} htmlFor="wa-phone">
            Tu número de WhatsApp
          </label>
          <input id="wa-phone" className={input} inputMode="tel" placeholder="310 123 4567" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <p className="mt-1.5 text-[13px] text-muted-foreground">Si no pones el indicativo, usamos el de Colombia (+57).</p>
        </div>
        <div>
          <label className={label} htmlFor="wa-msg">
            Mensaje que le aparece escrito al cliente
          </label>
          <textarea id="wa-msg" className={`${input} min-h-[110px]`} value={message} onChange={(e) => setMessage(e.target.value)} />
        </div>
      </div>
      <div className="flex flex-col justify-center gap-4 rounded-[24px] border border-white/[0.08] bg-white/[0.02] p-6">
        <p className="text-[14px] text-muted-foreground">Tu enlace</p>
        <p className="break-all font-display text-[16px] text-foreground">{link || 'Escribe tu número para armarlo'}</p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={copy}
            disabled={!link}
            className="shine inline-flex items-center justify-center rounded-full bg-primary px-6 py-3 text-[15px] font-medium text-primary-foreground transition hover:shadow-[var(--shadow-glow)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {copied ? '¡Copiado!' : 'Copiar enlace'}
          </button>
          {link ? (
            <a
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.014] px-6 py-3 text-[15px] transition hover:bg-white/[0.06]"
            >
              Probarlo
            </a>
          ) : null}
        </div>
        <p className="text-[13px] text-muted-foreground">Pégalo en la bio de Instagram, en tu perfil de Google o en tus estados. ¿Lo quieres impreso? Usa el generador de QR, opción WhatsApp.</p>
      </div>
    </div>
  );
}
