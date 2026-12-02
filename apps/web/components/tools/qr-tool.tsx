'use client';

import QRCode from 'qrcode';
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildQrText, type QrKind } from '@/lib/tools';

const KINDS: { kind: QrKind; label: string }[] = [
  { kind: 'url', label: 'Enlace' },
  { kind: 'whatsapp', label: 'WhatsApp' },
  { kind: 'wifi', label: 'Wi-Fi' },
  { kind: 'text', label: 'Texto' },
];

const input =
  'w-full rounded-[14px] border border-white/[0.1] bg-white/[0.03] px-4 py-3 text-[15.5px] text-foreground placeholder:text-muted-foreground/70 focus-visible:border-primary/60 focus-visible:outline-none';
const label = 'mb-1.5 block text-[14px] font-medium text-foreground';

/** Generador de QR que funciona todo en el navegador: nada se manda a ningún servidor. */
export function QrTool() {
  const [kind, setKind] = useState<QrKind>('url');
  const [url, setUrl] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [ssid, setSsid] = useState('');
  const [password, setPassword] = useState('');
  const [security, setSecurity] = useState<'WPA' | 'WEP' | 'nopass'>('WPA');
  const [text, setText] = useState('');
  const [color, setColor] = useState('#0b1020');
  const [error, setError] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);

  const content = useMemo(
    () => buildQrText(kind, { url, phone, message, ssid, password, security, text }),
    [kind, url, phone, message, ssid, password, security, text],
  );

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    if (!content) {
      el.getContext('2d')?.clearRect(0, 0, el.width, el.height);
      setError('');
      return;
    }
    QRCode.toCanvas(el, content, { width: 320, margin: 2, errorCorrectionLevel: 'M', color: { dark: color, light: '#ffffff' } })
      .then(() => setError(''))
      .catch(() => setError('El texto es muy largo para un QR. Acórtalo un poco.'));
  }, [content, color]);

  const download = async () => {
    if (!content) return;
    const dataUrl = await QRCode.toDataURL(content, { width: 1200, margin: 2, errorCorrectionLevel: 'M', color: { dark: color, light: '#ffffff' } });
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `qr-${kind}.png`;
    a.click();
  };

  return (
    <div className="grid gap-8 lg:grid-cols-[1.2fr_1fr]">
      <div>
        <div role="tablist" aria-label="Tipo de QR" className="flex flex-wrap gap-2">
          {KINDS.map((k) => (
            <button
              key={k.kind}
              type="button"
              role="tab"
              aria-selected={kind === k.kind}
              onClick={() => setKind(k.kind)}
              className={`rounded-full border px-4 py-2 text-[14.5px] transition ${
                kind === k.kind ? 'border-primary/60 bg-primary/15 text-foreground' : 'border-white/[0.08] text-muted-foreground hover:text-foreground'
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>

        <div className="mt-6 space-y-4">
          {kind === 'url' ? (
            <div>
              <label className={label} htmlFor="qr-url">
                Dirección
              </label>
              <input id="qr-url" className={input} inputMode="url" placeholder="tunegocio.com/menu" value={url} onChange={(e) => setUrl(e.target.value)} />
            </div>
          ) : null}
          {kind === 'whatsapp' ? (
            <>
              <div>
                <label className={label} htmlFor="qr-phone">
                  Número de WhatsApp
                </label>
                <input id="qr-phone" className={input} inputMode="tel" placeholder="310 123 4567" value={phone} onChange={(e) => setPhone(e.target.value)} />
                <p className="mt-1.5 text-[13px] text-muted-foreground">Si no pones el indicativo, usamos el de Colombia (+57).</p>
              </div>
              <div>
                <label className={label} htmlFor="qr-msg">
                  Mensaje que ya va escrito (opcional)
                </label>
                <textarea id="qr-msg" className={`${input} min-h-[90px]`} placeholder="Hola, quiero hacer un pedido" value={message} onChange={(e) => setMessage(e.target.value)} />
              </div>
            </>
          ) : null}
          {kind === 'wifi' ? (
            <>
              <div>
                <label className={label} htmlFor="qr-ssid">
                  Nombre de la red
                </label>
                <input id="qr-ssid" className={input} placeholder="MiNegocio-Clientes" value={ssid} onChange={(e) => setSsid(e.target.value)} />
              </div>
              <div>
                <label className={label} htmlFor="qr-pass">
                  Contraseña
                </label>
                <input id="qr-pass" className={input} value={password} onChange={(e) => setPassword(e.target.value)} disabled={security === 'nopass'} />
              </div>
              <div>
                <label className={label} htmlFor="qr-sec">
                  Seguridad
                </label>
                <select id="qr-sec" className={input} value={security} onChange={(e) => setSecurity(e.target.value as typeof security)}>
                  <option value="WPA">WPA / WPA2 (la más común)</option>
                  <option value="WEP">WEP</option>
                  <option value="nopass">Sin contraseña</option>
                </select>
              </div>
              <p className="text-[13px] text-muted-foreground">El cliente escanea y su celular se conecta solo, sin escribir la clave.</p>
            </>
          ) : null}
          {kind === 'text' ? (
            <div>
              <label className={label} htmlFor="qr-text">
                Texto
              </label>
              <textarea id="qr-text" className={`${input} min-h-[110px]`} value={text} onChange={(e) => setText(e.target.value)} />
            </div>
          ) : null}
          <div className="flex items-center gap-3">
            <label className="text-[14px] font-medium text-foreground" htmlFor="qr-color">
              Color del QR
            </label>
            <input id="qr-color" type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-14 cursor-pointer rounded-md border border-white/[0.1] bg-transparent" />
            <span className="text-[13px] text-muted-foreground">Usa un color oscuro para que se lea bien.</span>
          </div>
        </div>
      </div>

      <div className="flex flex-col items-center gap-4">
        <div className="relative flex size-[280px] items-center justify-center overflow-hidden rounded-[24px] bg-white sm:size-[320px]">
          <canvas ref={canvas} aria-label="Vista previa del código QR" className={`size-full ${content ? '' : 'opacity-0'}`} />
          {!content ? <p className="absolute px-8 text-center text-[14.5px] text-[#4b5563]">Escribe los datos y aquí aparece tu QR</p> : null}
        </div>
        {error ? (
          <p role="alert" className="text-[14px] text-destructive">
            {error}
          </p>
        ) : null}
        <button
          type="button"
          onClick={download}
          disabled={!content || Boolean(error)}
          className="shine inline-flex items-center justify-center gap-2 rounded-full bg-primary px-6 py-3 text-[15px] font-medium text-primary-foreground transition hover:shadow-[var(--shadow-glow)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          Descargar en alta calidad (PNG)
        </button>
        <p className="max-w-[320px] text-center text-[13px] text-muted-foreground">Gratis y sin marca de agua. Pruébalo con tu celular antes de imprimirlo.</p>
      </div>
    </div>
  );
}
