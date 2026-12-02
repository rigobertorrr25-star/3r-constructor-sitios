/*
 * Herramientas gratis de 3rpaginas.com (/herramientas, 2 dic 2026). Todo se calcula en el navegador del visitante:
 * nada de lo que escribe se guarda ni se manda a un servidor.
 */

export type QrKind = 'url' | 'whatsapp' | 'wifi' | 'text';

export type QrFields = {
  url?: string;
  phone?: string;
  message?: string;
  ssid?: string;
  password?: string;
  security?: 'WPA' | 'WEP' | 'nopass';
  text?: string;
};

/** Deja solo los dígitos y pone el +57 de Colombia si el número no trae indicativo. */
export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10 && digits.startsWith('3')) return `57${digits}`;
  return digits;
}

/** Enlace de WhatsApp (wa.me) con mensaje opcional. Vacío si el número no sirve. */
export function whatsappUrl(phone: string, message = ''): string {
  const number = normalizePhone(phone);
  if (number.length < 8) return '';
  const text = message.trim();
  return `https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

/** Escapa los caracteres especiales del formato WIFI: de los QR. */
const wifiEscape = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');

/** Lo que va dentro del QR según el tipo. Vacío si falta lo necesario. */
export function buildQrText(kind: QrKind, f: QrFields): string {
  switch (kind) {
    case 'url': {
      const url = (f.url ?? '').trim();
      if (!url) return '';
      return /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
    }
    case 'whatsapp':
      return whatsappUrl(f.phone ?? '', f.message ?? '');
    case 'wifi': {
      const ssid = (f.ssid ?? '').trim();
      if (!ssid) return '';
      const security = f.security ?? 'WPA';
      const pass = security === 'nopass' ? '' : `P:${wifiEscape(f.password ?? '')};`;
      return `WIFI:T:${security};S:${wifiEscape(ssid)};${pass};`;
    }
    case 'text':
      return (f.text ?? '').trim();
  }
}

/** Lee un número escrito en pesos: «12.500», «$12500», «12,5» → número. */
export function parseMoney(raw: string): number {
  const clean = raw.replace(/[^\d,]/g, '').replace(',', '.');
  const n = Number(clean);
  return Number.isFinite(n) ? n : 0;
}

export const cop = (n: number) => `$${new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(Math.round(n))}`;

export type PriceInput = {
  /** Lo que te cuesta hacer o comprar una unidad. */
  cost: number;
  /** Ganancia deseada, en % del precio de venta (margen). */
  marginPct: number;
  /** Impuesto que se le suma al precio: 0, 8 (impoconsumo) o 19 (IVA). */
  taxPct: number;
  /** Redondear hacia arriba al múltiplo de: 50, 100, 500, 1000… (0 = sin redondear). */
  roundTo: number;
};

export type PriceResult = { beforeTax: number; tax: number; price: number; profit: number; realMarginPct: number } | null;

/**
 * Precio de venta para ganar un margen sobre el precio (no sobre el costo): con costo 6.000 y 40 %, el precio antes de
 * impuesto es 10.000 y se ganan 4.000. El impuesto se suma encima y el total se redondea hacia arriba.
 */
export function suggestPrice({ cost, marginPct, taxPct, roundTo }: PriceInput): PriceResult {
  if (!(cost > 0) || !(marginPct >= 0) || marginPct >= 100 || !(taxPct >= 0)) return null;
  const rawBefore = cost / (1 - marginPct / 100);
  const rawTotal = rawBefore * (1 + taxPct / 100);
  const price = roundTo > 0 ? Math.ceil(rawTotal / roundTo) * roundTo : Math.round(rawTotal);
  const beforeTax = price / (1 + taxPct / 100);
  const tax = price - beforeTax;
  const profit = beforeTax - cost;
  return { beforeTax, tax, price, profit, realMarginPct: (profit / beforeTax) * 100 };
}
