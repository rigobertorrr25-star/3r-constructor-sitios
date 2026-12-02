// Descargas para Excel (2 dic 2026): CSV separado por punto y coma, con BOM para que Excel en español lea las tildes,
// y los números sin puntos de miles para que Excel los sume. Los encabezados se escriben en español y se traducen.
import { tr, type Lang } from './i18n';

export type CsvValue = string | number | null | undefined;

const cell = (v: CsvValue) => {
  const s = v === null || v === undefined ? '' : String(v);
  // Una celda que empieza con = + - @ la tomaría Excel como fórmula: se protege (los números negativos no).
  const safe = /^[=+@]/.test(s) || (/^-/.test(s) && !/^-\d+(\.\d+)?$/.test(s)) ? `'${s}` : s;
  return /[;"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** Arma el CSV. `head` en español: con `lang = 'en'` se traduce con el diccionario. */
export function toCsv(head: string[], rows: CsvValue[][], lang: Lang = 'es') {
  const header = head.map((h) => (lang === 'en' ? tr(lang, h) : h));
  return `﻿${[header.map(cell).join(';'), ...rows.map((r) => r.map(cell).join(';'))].join('\r\n')}\r\n`;
}

/** Respuesta de descarga con el nombre de archivo (sin caracteres raros). */
export function csvResponse(filename: string, body: string) {
  // Sin tildes ni eñes (algunos navegadores las dañan en el nombre): «Ana Pérez» → «Ana-Perez».
  const safe = filename.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '-');
  return new Response(body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${safe}"`,
      'Cache-Control': 'no-store',
    },
  });
}

/** Fecha y hora para el CSV en la zona del negocio: «2026-12-02 19:45». */
export function csvDateTime(date: Date | string, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(date));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
}
