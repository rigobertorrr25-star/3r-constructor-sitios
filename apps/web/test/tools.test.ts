import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildQrText, normalizePhone, parseMoney, suggestPrice, whatsappUrl } from '../lib/tools';

test('normalizePhone pone el +57 a un celular colombiano', () => {
  assert.equal(normalizePhone('310 123 4567'), '573101234567');
  assert.equal(normalizePhone('+57 310-123-4567'), '573101234567');
  assert.equal(normalizePhone('+1 (305) 555 1234'), '13055551234');
  assert.equal(normalizePhone('abc'), '');
});

test('whatsappUrl arma el enlace con el mensaje codificado', () => {
  assert.equal(whatsappUrl('3101234567', 'Hola, ¿tienen mesa?'), 'https://wa.me/573101234567?text=Hola%2C%20%C2%BFtienen%20mesa%3F');
  assert.equal(whatsappUrl('3101234567'), 'https://wa.me/573101234567');
  assert.equal(whatsappUrl('123'), '');
});

test('buildQrText: enlace sin https lo completa', () => {
  assert.equal(buildQrText('url', { url: 'tunegocio.com/menu' }), 'https://tunegocio.com/menu');
  assert.equal(buildQrText('url', { url: 'https://a.co' }), 'https://a.co');
  assert.equal(buildQrText('url', { url: '  ' }), '');
});

test('buildQrText: Wi-Fi escapa los caracteres especiales', () => {
  assert.equal(buildQrText('wifi', { ssid: 'Mi;Red', password: 'a:b', security: 'WPA' }), 'WIFI:T:WPA;S:Mi\\;Red;P:a\\:b;;');
  assert.equal(buildQrText('wifi', { ssid: 'Libre', security: 'nopass' }), 'WIFI:T:nopass;S:Libre;;');
  assert.equal(buildQrText('wifi', { ssid: '' }), '');
});

test('parseMoney lee pesos escritos de varias formas', () => {
  assert.equal(parseMoney('12.500'), 12500);
  assert.equal(parseMoney('$ 6000'), 6000);
  assert.equal(parseMoney(''), 0);
});

test('suggestPrice: margen sobre el precio, impuesto encima y redondeo', () => {
  const r = suggestPrice({ cost: 6000, marginPct: 40, taxPct: 0, roundTo: 0 });
  assert.ok(r);
  assert.equal(r.price, 10000);
  assert.equal(Math.round(r.profit), 4000);
  const t = suggestPrice({ cost: 6000, marginPct: 40, taxPct: 8, roundTo: 500 });
  assert.ok(t);
  assert.equal(t.price, 11000); // 10.800 redondeado a 11.000
  assert.ok(t.realMarginPct >= 40);
  assert.equal(suggestPrice({ cost: 0, marginPct: 40, taxPct: 0, roundTo: 0 }), null);
  assert.equal(suggestPrice({ cost: 100, marginPct: 100, taxPct: 0, roundTo: 0 }), null);
});
