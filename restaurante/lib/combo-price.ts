// Reparto del precio de un combo entre sus productos (sin base de datos: lo usa también la pantalla).
/**
 * Reparte el precio del combo entre sus productos según lo que vale cada uno en la carta (precio × cantidad). Cada parte
 * es un entero; la de más valor recibe lo que sobre del redondeo, así la suma da justo el precio del combo. Si ninguno
 * tiene precio, se reparte por partes iguales.
 */
export function splitComboPrice(price: number, parts: { price: number; quantity: number }[]): number[] {
  if (!parts.length) return [];
  const weights = parts.map((p) => p.price * p.quantity);
  const total = weights.reduce((s, w) => s + w, 0);
  const share = total > 0 ? weights.map((w) => Math.floor((price * w) / total)) : parts.map(() => Math.floor(price / parts.length));
  const rest = price - share.reduce((s, v) => s + v, 0);
  const biggest = (total > 0 ? weights : share).reduce((best, w, i, all) => (w > all[best] ? i : best), 0);
  share[biggest] += rest;
  return share;
}
