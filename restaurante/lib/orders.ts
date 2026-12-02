// Módulo 02: la carta (categorías y productos) y los pedidos de cada mesa.
// Un "Enviar" crea una ronda y la parte en una comanda por estación (cocina y barra) para no mezclar la operación.
import { query, transaction, type Db } from './db';
import { combosFor, splitComboPrice } from './combos';
import { consumeForRound, returnForVoid } from './inventory';
import { AppError, audit, isUuid, requirePermission, type Actor } from './store';
import { enqueueRound, enqueueVoid } from './printing';
import { isNoLossVoid } from './void-reasons';
import { completeChoices, describeChoices, normalizeGroups, parseOptionGroups, type OptionGroup } from './product-options';

import { STATIONS, isStation, type Station } from './stations';

export { STATIONS, STATION_LABEL, isStation, type Station } from './stations';

const clean = (value: string) => value.replace(/\s+/g, ' ').trim();

function requireText(value: string, label: string, min: number, max: number) {
  const text = clean(value);
  if (text.length < min || text.length > max) throw new AppError('INVALID', `${label}: entre ${min} y ${max} caracteres.`);
  return text;
}

/** Precio en pesos enteros (acepta "12.500" o "12500"). */
export function parsePrice(value: string | number) {
  const digits = typeof value === 'number' ? value : Number(String(value).replace(/[.\s$]/g, ''));
  if (!Number.isInteger(digits) || digits < 0 || digits > 100_000_000) throw new AppError('INVALID', 'Escribe el precio en pesos, sin centavos.');
  return digits;
}

const duplicate = (error: unknown) => (error as { code?: string }).code === '23505';

// ───────── carta ─────────

export type MenuCategory = { id: string; name: string; nameEn: string | null; station: Station; sort: number; isActive: boolean };
export type MenuProduct = {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  /** Nombre y descripción en inglés (opcionales). */
  nameEn: string | null;
  descriptionEn: string | null;
  price: number;
  station: Station;
  isAvailable: boolean;
  isActive: boolean;
  sort: number;
  /** Versión de la foto del producto (para armar su dirección), o null si no tiene. */
  photo: number | null;
  /** Opciones para armar el plato (se escogen al pedirlo), o null. */
  optionGroups: OptionGroup[] | null;
};

/** La carta completa. Para tomar pedidos, `activeOnly` deja solo lo que está en la carta. */
export async function getMenu(businessId: string, { activeOnly = false } = {}) {
  const [categories, products] = await Promise.all([
    query<MenuCategory>(
      `SELECT id, name, name_en AS "nameEn", station, sort, is_active AS "isActive" FROM menu_categories
        WHERE business_id = $1 ${activeOnly ? 'AND is_active' : ''} ORDER BY sort, name`,
      [businessId],
    ),
    query<MenuProduct & { price: string }>(
      `SELECT p.id, p.category_id AS "categoryId", p.name, p.description, p.name_en AS "nameEn", p.description_en AS "descriptionEn", p.price, p.station, p.is_available AS "isAvailable",
              p.is_active AS "isActive", p.sort, p.option_groups AS "optionGroups", (extract(epoch FROM f.updated_at) * 1000)::bigint::float8 AS photo
         FROM menu_products p JOIN menu_categories c ON c.id = p.category_id
         LEFT JOIN product_photos f ON f.product_id = p.id
        WHERE p.business_id = $1 ${activeOnly ? 'AND p.is_active AND c.is_active' : ''} ORDER BY p.sort, p.name`,
      [businessId],
    ),
  ]);
  return { categories, products: products.map((p) => ({ ...p, price: Number(p.price), optionGroups: normalizeGroups(p.optionGroups) })) };
}

export async function saveCategory(
  actor: Actor,
  input: { id?: string | null; name: string; nameEn?: string; station: string; sort?: number; isActive?: boolean },
) {
  requirePermission(actor, 'menu.edit');
  const name = requireText(input.name, 'Nombre de la categoría', 2, 60);
  const nameEn = input.nameEn?.trim() ? requireText(input.nameEn, 'Nombre en inglés', 2, 60) : null;
  if (!isStation(input.station)) throw new AppError('INVALID', 'Elige si va a cocina o a barra.');
  const sort = Number.isInteger(input.sort) ? input.sort! : 0;
  return transaction(async (db) => {
    try {
      if (input.id) {
        if (!isUuid(input.id)) throw new AppError('NOT_FOUND', 'No encontramos esa categoría.');
        const res = await db.query(
          `UPDATE menu_categories SET name = $3, station = $4, sort = $5, is_active = $6, name_en = $7 WHERE id = $1 AND business_id = $2`,
          [input.id, actor.businessId, name, input.station, sort, input.isActive ?? true, nameEn],
        );
        if (!res.rowCount) throw new AppError('NOT_FOUND', 'No encontramos esa categoría.');
        // Al guardar, todos sus productos quedan donde va la categoría, aunque no haya cambiado (27 oct 2026: en Azul,
        // «Desayuno» decía cocina, sus productos seguían en barra y guardar la categoría no los movía).
        await db.query(`UPDATE menu_products SET station = $3 WHERE category_id = $1 AND business_id = $2 AND station <> $3`, [
          input.id,
          actor.businessId,
          input.station,
        ]);
        await audit(db, actor, { action: 'menu.category', entity: 'menu_category', entityId: input.id, summary: `Cambió la categoría ${name}` });
        return input.id;
      }
      const res = await db.query<{ id: string }>(
        `INSERT INTO menu_categories (business_id, name, station, sort, name_en)
         VALUES ($1, $2, $3, COALESCE(NULLIF($4, 0), (SELECT COALESCE(max(sort), 0) + 10 FROM menu_categories WHERE business_id = $1)), $5)
         RETURNING id`,
        [actor.businessId, name, input.station, sort, nameEn],
      );
      await audit(db, actor, { action: 'menu.category', entity: 'menu_category', entityId: res.rows[0].id, summary: `Creó la categoría ${name}` });
      return res.rows[0].id;
    } catch (error) {
      if (duplicate(error)) throw new AppError('CONFLICT', `Ya hay una categoría ${name}.`);
      throw error;
    }
  });
}

export async function saveProduct(
  actor: Actor,
  input: {
    id?: string | null;
    categoryId: string;
    name: string;
    description?: string;
    nameEn?: string;
    descriptionEn?: string;
    price: string | number;
    station?: string;
    isActive?: boolean;
    /** Opciones para armar el plato, una línea por grupo. Sin el campo, no se tocan. */
    options?: string;
  },
) {
  requirePermission(actor, 'menu.edit');
  const parsed = input.options === undefined ? null : parseOptionGroups(input.options);
  if (parsed?.error) throw new AppError('INVALID', parsed.error);
  const optionGroups = parsed ? JSON.stringify(parsed.groups.length ? parsed.groups : null) : undefined;
  const name = requireText(input.name, 'Nombre del producto', 2, 80);
  const description = input.description?.trim() ? requireText(input.description, 'Descripción', 2, 200) : null;
  const nameEn = input.nameEn?.trim() ? requireText(input.nameEn, 'Nombre en inglés', 2, 80) : null;
  const descriptionEn = input.descriptionEn?.trim() ? requireText(input.descriptionEn, 'Descripción en inglés', 2, 200) : null;
  const price = parsePrice(input.price);
  if (!isUuid(input.categoryId)) throw new AppError('INVALID', 'Elige una categoría.');
  return transaction(async (db) => {
    const category = (
      await db.query<{ station: Station; name: string }>(`SELECT station, name FROM menu_categories WHERE id = $1 AND business_id = $2`, [
        input.categoryId,
        actor.businessId,
      ])
    ).rows[0];
    if (!category) throw new AppError('INVALID', 'Elige una categoría.');
    // Sin estación propia, el producto va a la de su categoría.
    const station = input.station && isStation(input.station) ? input.station : category.station;
    if (input.id) {
      if (!isUuid(input.id)) throw new AppError('NOT_FOUND', 'No encontramos ese producto.');
      const before = (
        await db.query<{ name: string; price: string; isActive: boolean }>(
          `SELECT name, price, is_active AS "isActive" FROM menu_products WHERE id = $1 AND business_id = $2 FOR UPDATE`,
          [input.id, actor.businessId],
        )
      ).rows[0];
      if (!before) throw new AppError('NOT_FOUND', 'No encontramos ese producto.');
      await db.query(
        `UPDATE menu_products SET category_id = $3, name = $4, description = $5, price = $6, station = $7, is_active = $8, name_en = $9, description_en = $10,
                option_groups = CASE WHEN $11::boolean THEN $12::jsonb ELSE option_groups END
          WHERE id = $1 AND business_id = $2`,
        [input.id, actor.businessId, input.categoryId, name, description, price, station, input.isActive ?? true, nameEn, descriptionEn, optionGroups !== undefined, optionGroups ?? null],
      );
      const oldPrice = Number(before.price);
      // Los cambios de precio quedan siempre en la auditoría.
      await audit(db, actor, {
        action: oldPrice !== price ? 'menu.price' : 'menu.product',
        entity: 'menu_product',
        entityId: input.id,
        summary:
          oldPrice !== price
            ? `Cambió el precio de ${name}: de $${oldPrice.toLocaleString('es-CO')} a $${price.toLocaleString('es-CO')}`
            : `Cambió el producto ${name}${before.isActive !== (input.isActive ?? true) ? ((input.isActive ?? true) ? ' (lo volvió a la carta)' : ' (lo quitó de la carta)') : ''}`,
        data: { before: { name: before.name, price: oldPrice, isActive: before.isActive }, after: { name, price, isActive: input.isActive ?? true } },
      });
      return input.id;
    }
    const res = await db.query<{ id: string }>(
      `INSERT INTO menu_products (business_id, category_id, name, description, price, station, sort, name_en, description_en, option_groups)
       VALUES ($1, $2, $3, $4, $5, $6, (SELECT COALESCE(max(sort), 0) + 10 FROM menu_products WHERE category_id = $2), $7, $8, $9::jsonb) RETURNING id`,
      [actor.businessId, input.categoryId, name, description, price, station, nameEn, descriptionEn, optionGroups ?? null],
    );
    await audit(db, actor, {
      action: 'menu.product',
      entity: 'menu_product',
      entityId: res.rows[0].id,
      summary: `Agregó ${name} a ${category.name} por $${price.toLocaleString('es-CO')}`,
    });
    return res.rows[0].id;
  });
}

/** Agotado / disponible. Lo pueden marcar también meseros y cajeros: son los primeros en enterarse. */
export async function setProductAvailable(actor: Actor, productId: string, available: boolean) {
  requirePermission(actor, 'orders.take');
  if (!isUuid(productId)) throw new AppError('NOT_FOUND', 'No encontramos ese producto.');
  await transaction(async (db) => {
    const res = await db.query<{ name: string }>(
      `UPDATE menu_products SET is_available = $3 WHERE id = $1 AND business_id = $2 RETURNING name`,
      [productId, actor.businessId, available],
    );
    if (!res.rows[0]) throw new AppError('NOT_FOUND', 'No encontramos ese producto.');
    await audit(db, actor, {
      action: 'menu.available',
      entity: 'menu_product',
      entityId: productId,
      summary: available ? `Volvió a haber ${res.rows[0].name}` : `Marcó ${res.rows[0].name} como agotado`,
    });
  });
}

// ───────── pedidos ─────────

/** `choices`: lo escogido de cada grupo de opciones del producto (en el mismo orden), si las tiene. */
export type CartLine = { productId: string; quantity: number; notes?: string; choices?: string[][] };

export type SessionInfo = { id: string; tableId: string; tableNumber: string; zone: string; status: string; guests: number; openedAt: Date; openedBy: string };

async function lockOpenSession(db: Db, actor: Actor, sessionId: string) {
  if (!isUuid(sessionId)) throw new AppError('NOT_FOUND', 'Esa mesa ya no está abierta.');
  const session = (
    await db.query<{ id: string; status: string; number: string }>(
      `SELECT ts.id, ts.status, t.number FROM table_sessions ts JOIN dining_tables t ON t.id = ts.table_id
        WHERE ts.id = $1 AND ts.location_id = $2 AND ts.business_id = $3 FOR UPDATE OF ts`,
      [sessionId, actor.locationId, actor.businessId],
    )
  ).rows[0];
  if (!session || session.status === 'closed') throw new AppError('NOT_FOUND', 'Esa mesa ya no está abierta.');
  return session;
}

/**
 * Envía el carrito: crea la ronda, una comanda por estación y los ítems con nombre y precio copiados de la carta.
 * Si llega otra vez el mismo `clientKey` (doble toque, reintento), devuelve la ronda que ya existe sin duplicar nada.
 */
export async function sendOrder(actor: Actor, sessionId: string, lines: CartLine[], clientKey: string) {
  requirePermission(actor, 'orders.take');
  if (!isUuid(clientKey)) throw new AppError('INVALID', 'Pedido sin identificador. Recarga la página.');
  if (!Array.isArray(lines) || lines.length === 0) throw new AppError('INVALID', 'El pedido está vacío.');
  if (lines.length > 80) throw new AppError('INVALID', 'Demasiados productos en un solo envío.');
  const clean = lines.map((l) => {
    if (!isUuid(l.productId)) throw new AppError('INVALID', 'Hay un producto que no existe.');
    if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 99) throw new AppError('INVALID', 'Cantidad: de 1 a 99.');
    const notes = l.notes?.replace(/\s+/g, ' ').trim().slice(0, 140) || null;
    return { productId: l.productId, quantity: l.quantity, notes, choices: l.choices };
  });

  const existing = await query<{ id: string; number: number }>(`SELECT id, number FROM order_rounds WHERE business_id = $1 AND client_key = $2`, [
    actor.businessId,
    clientKey,
  ]);
  if (existing[0]) return { roundId: existing[0].id, number: existing[0].number, duplicate: true };

  try {
    return await transaction(async (db) => {
      const session = await lockOpenSession(db, actor, sessionId);
      const ids = [...new Set(clean.map((l) => l.productId))];
      const products = (
        await db.query<{ id: string; name: string; price: string; station: Station; isAvailable: boolean; optionGroups: OptionGroup[] | null }>(
          `SELECT p.id, p.name, p.price, p.station, p.is_available AS "isAvailable", p.option_groups AS "optionGroups"
             FROM menu_products p JOIN menu_categories c ON c.id = p.category_id
            WHERE p.id = ANY($1::uuid[]) AND p.business_id = $2 AND p.is_active AND c.is_active`,
          [ids, actor.businessId],
        )
      ).rows;
      const byId = new Map(products.map((p) => [p.id, p]));
      for (const id of ids) {
        const product = byId.get(id);
        if (!product) throw new AppError('CONFLICT', 'Un producto del pedido ya no está en la carta. Recarga la página.');
        if (!product.isAvailable) throw new AppError('CONFLICT', `${product.name} está agotado. Quítalo del pedido.`);
      }
      // Lo escogido para armar el plato va adelante de la nota, para que salga en la comanda y en la cuenta.
      for (const line of clean) {
        const groups = normalizeGroups(byId.get(line.productId)!.optionGroups);
        if (!groups?.length) continue;
        const picked = completeChoices(groups, line.choices);
        if (!picked) throw new AppError('INVALID', `Escoge las opciones de ${byId.get(line.productId)!.name}.`);
        line.notes = [describeChoices(groups, picked), line.notes].filter(Boolean).join(' — ').slice(0, 300);
      }
      const number =
        (await db.query<{ n: number }>(`SELECT COALESCE(max(number), 0) + 1 AS n FROM order_rounds WHERE session_id = $1`, [sessionId])).rows[0].n;
      const round = (
        await db.query<{ id: string }>(
          `INSERT INTO order_rounds (business_id, location_id, session_id, number, client_key, sent_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [actor.businessId, actor.locationId, sessionId, number, clientKey, actor.id],
        )
      ).rows[0];
      // Combos (2 dic 2026): cada combo se parte en sus productos, cada uno a su estación y con su parte del precio.
      const combos = await combosFor(db, actor.businessId, ids);
      type Out = { productId: string; name: string; station: Station; price: number; quantity: number; unitsPer: number; comboId: string | null; notes: string | null };
      const out: Out[] = [];
      for (const line of clean) {
        const product = byId.get(line.productId)!;
        const parts = combos.get(product.id);
        if (!parts?.length) {
          out.push({ productId: product.id, name: product.name, station: product.station, price: Number(product.price), quantity: line.quantity, unitsPer: 1, comboId: null, notes: line.notes });
          continue;
        }
        const gone = parts.find((x) => !x.isAvailable);
        if (gone) throw new AppError('CONFLICT', `${gone.name} (del combo ${product.name}) está agotado. Quítalo del pedido.`);
        const shares = splitComboPrice(Number(product.price), parts);
        parts.forEach((x, i) =>
          out.push({
            productId: x.productId,
            name: `${product.name} · ${x.quantity > 1 ? `${x.quantity} ` : ''}${x.name}`.slice(0, 80),
            station: x.station,
            price: shares[i],
            quantity: line.quantity,
            unitsPer: x.quantity,
            comboId: product.id,
            notes: line.notes,
          }),
        );
      }
      const tickets = new Map<Station, string>();
      for (const station of STATIONS) {
        if (!out.some((l) => l.station === station)) continue;
        const ticket = (
          await db.query<{ id: string }>(
            `INSERT INTO station_tickets (business_id, location_id, round_id, station) VALUES ($1, $2, $3, $4) RETURNING id`,
            [actor.businessId, actor.locationId, round.id, station],
          )
        ).rows[0];
        tickets.set(station, ticket.id);
      }
      let total = 0;
      for (const line of out) {
        total += line.price * line.quantity;
        await db.query(
          `INSERT INTO order_items (business_id, session_id, round_id, ticket_id, product_id, name, unit_price, quantity, notes, combo_id, units_per)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [actor.businessId, sessionId, round.id, tickets.get(line.station), line.productId, line.name, line.price, line.quantity, line.notes, line.comboId, line.unitsPer],
        );
      }
      // Cada venta descuenta del inventario lo que diga la receta de cada producto.
      await consumeForRound(db, actor, round.id);
      // Comanda impresa para cada estación que tenga impresora (si la sede no tiene, se ve solo en pantalla).
      await enqueueRound(db, actor, round.id);
      // Pedir más con la cuenta pedida la vuelve a dejar abierta.
      if (session.status === 'bill') await db.query(`UPDATE table_sessions SET status = 'open', bill_at = NULL WHERE id = $1`, [sessionId]);
      const count = clean.reduce((n, l) => n + l.quantity, 0);
      await audit(db, actor, {
        action: 'order.send',
        entity: 'order_round',
        entityId: round.id,
        summary: `Envió la ronda ${number} de la mesa ${session.number}: ${count} ${count === 1 ? 'producto' : 'productos'} por $${total.toLocaleString('es-CO')}`,
        data: { sessionId, stations: [...tickets.keys()] },
      });
      return { roundId: round.id, number, duplicate: false };
    });
  } catch (error) {
    // Dos envíos del mismo carrito al mismo tiempo: el segundo choca con client_key y devuelve el primero.
    if (duplicate(error)) {
      const again = await query<{ id: string; number: number }>(`SELECT id, number FROM order_rounds WHERE business_id = $1 AND client_key = $2`, [
        actor.businessId,
        clientKey,
      ]);
      if (again[0]) return { roundId: again[0].id, number: again[0].number, duplicate: true };
    }
    throw error;
  }
}

/** Anula un producto ya enviado (no lo borra). Dueño, administrador o jefe de servicio, siempre con motivo. */
/**
 * Anula un producto ya enviado. `prepared` lo dice quien anula (la comanda se marca entera en la pantalla de cocina o
 * barra, así que su estado no basta): si no se había preparado, los insumos vuelven al inventario. Sin decirlo, se
 * toma el estado de la comanda.
 */
export async function voidItem(actor: Actor, itemId: string, reason: string, prepared?: boolean) {
  requirePermission(actor, 'orders.void');
  const why = requireText(reason, 'Motivo', 3, 300);
  if (!isUuid(itemId)) throw new AppError('NOT_FOUND', 'No encontramos ese producto.');
  await transaction(async (db) => {
    const item = (
      await db.query<{ id: string; sessionId: string; name: string; quantity: number; unitPrice: string; voidedAt: Date | null; ticketStatus: string }>(
        `SELECT i.id, i.session_id AS "sessionId", i.name, i.quantity, i.unit_price AS "unitPrice", i.voided_at AS "voidedAt", st.status AS "ticketStatus"
           FROM order_items i JOIN station_tickets st ON st.id = i.ticket_id
          WHERE i.id = $1 AND i.business_id = $2 AND st.location_id = $3 FOR UPDATE OF i`,
        [itemId, actor.businessId, actor.locationId],
      )
    ).rows[0];
    if (!item) throw new AppError('NOT_FOUND', 'No encontramos ese producto.');
    if (item.voidedAt) throw new AppError('CONFLICT', 'Ese producto ya estaba anulado.');
    const session = await lockOpenSession(db, actor, item.sessionId);
    await db.query(`UPDATE order_items SET voided_at = now(), voided_by = $2, void_reason = $3 WHERE id = $1`, [itemId, actor.id, why]);
    // El motivo decide (6 nov 2026): equivocación o cambio → no se preparó, los insumos vuelven y no es pérdida;
    // otro motivo → se preparó (los insumos quedan gastados) y el valor queda como pérdida del día.
    const noLoss = isNoLossVoid(why);
    const wasPrepared = !noLoss;
    void prepared;
    if (!wasPrepared) await returnForVoid(db, actor, itemId);
    if (!noLoss) {
      await db.query(`INSERT INTO losses (business_id, location_id, description, amount, created_by) VALUES ($1, $2, $3, $4, $5)`, [
        actor.businessId,
        actor.locationId,
        `Anulación: ${item.quantity} × ${item.name} (mesa ${session.number}): ${why}`.slice(0, 200),
        Number(item.unitPrice) * item.quantity,
        actor.id,
      ]);
    }
    // La estación recibe un papel de «ANULADO» para no prepararlo (o dejarlo de lado).
    await enqueueVoid(db, actor, itemId, why);
    const amount = Number(item.unitPrice) * item.quantity;
    await audit(db, actor, {
      action: 'order.void',
      entity: 'order_item',
      entityId: itemId,
      summary: `Anuló ${item.quantity} × ${item.name} ($${amount.toLocaleString('es-CO')}) de la mesa ${session.number}${noLoss ? ' (no se preparó: los insumos volvieron)' : ' (quedó como pérdida)'}`,
      reason: why,
      data: { sessionId: item.sessionId, amount, ticketStatus: item.ticketStatus, prepared: wasPrepared },
    });
  });
}

export type OrderItemView = {
  id: string;
  name: string;
  unitPrice: number;
  quantity: number;
  notes: string | null;
  station: Station;
  ticketStatus: string;
  voidedAt: Date | null;
  voidReason: string | null;
};
export type RoundView = { id: string; number: number; sentAt: Date; sentBy: string; items: OrderItemView[] };

/** La cuenta de una mesa abierta: sus rondas, lo que se pidió y el total (sin lo anulado). */
export async function getSessionOrder(actor: Actor, sessionId: string) {
  requirePermission(actor, 'orders.take');
  if (!isUuid(sessionId)) return null;
  const session = (
    await query<SessionInfo>(
      `SELECT ts.id, ts.table_id AS "tableId", t.number AS "tableNumber", t.zone, ts.status, ts.guests, ts.opened_at AS "openedAt", s.name AS "openedBy"
         FROM table_sessions ts JOIN dining_tables t ON t.id = ts.table_id JOIN staff s ON s.id = ts.opened_by
        WHERE ts.id = $1 AND ts.location_id = $2 AND ts.business_id = $3`,
      [sessionId, actor.locationId, actor.businessId],
    )
  )[0];
  if (!session) return null;
  const rows = await query<OrderItemView & { roundId: string; number: number; sentAt: Date; sentBy: string; unitPrice: string }>(
    `SELECT i.id, i.name, i.unit_price AS "unitPrice", i.quantity, i.notes, st.station, st.status AS "ticketStatus",
            i.voided_at AS "voidedAt", i.void_reason AS "voidReason",
            r.id AS "roundId", r.number, r.sent_at AS "sentAt", s.name AS "sentBy"
       FROM order_items i
       JOIN order_rounds r ON r.id = i.round_id
       JOIN station_tickets st ON st.id = i.ticket_id
       JOIN staff s ON s.id = r.sent_by
      WHERE i.session_id = $1 AND i.business_id = $2
      ORDER BY r.number, st.station, i.name`,
    [sessionId, actor.businessId],
  );
  const rounds: RoundView[] = [];
  for (const row of rows) {
    let round = rounds.find((r) => r.id === row.roundId);
    if (!round) rounds.push((round = { id: row.roundId, number: row.number, sentAt: row.sentAt, sentBy: row.sentBy, items: [] }));
    const { roundId: _r, number: _n, sentAt: _s, sentBy: _b, ...item } = row;
    round.items.push({ ...item, unitPrice: Number(item.unitPrice) });
  }
  const total = rows.filter((r) => !r.voidedAt).reduce((sum, r) => sum + Number(r.unitPrice) * r.quantity, 0);
  return { session, rounds, total };
}

/** Total consumido (sin anulados) de varias cuentas a la vez, para el plano de mesas. */
export async function sessionTotals(businessId: string, sessionIds: string[]) {
  if (sessionIds.length === 0) return new Map<string, number>();
  const rows = await query<{ sessionId: string; total: string }>(
    `SELECT session_id AS "sessionId", COALESCE(sum(unit_price * quantity), 0) AS total
       FROM order_items WHERE business_id = $1 AND session_id = ANY($2::uuid[]) AND voided_at IS NULL GROUP BY session_id`,
    [businessId, sessionIds],
  );
  return new Map(rows.map((r) => [r.sessionId, Number(r.total)]));
}

/**
 * Carta → «¿A dónde va cada categoría?»: cambia de una vez la estación de varias categorías, y sus productos se van con
 * ellas (los que ya iban a otra estación que la de su categoría se quedan como están).
 */
export async function setCategoryStations(actor: Actor, changes: { id: string; station: string }[]) {
  requirePermission(actor, 'menu.edit');
  for (const c of changes) {
    if (!isUuid(c.id)) throw new AppError('NOT_FOUND', 'No encontramos esa categoría.');
    if (!isStation(c.station)) throw new AppError('INVALID', 'Elige si va a cocina o a barra.');
  }
  return transaction(async (db) => {
    let moved = 0;
    for (const c of changes) {
      const before = (
        await db.query<{ name: string; station: string }>(`SELECT name, station FROM menu_categories WHERE id = $1 AND business_id = $2 FOR UPDATE`, [c.id, actor.businessId])
      ).rows[0];
      if (!before) throw new AppError('NOT_FOUND', 'No encontramos esa categoría.');
      // Todos sus productos quedan en la estación escogida, aunque la categoría ya estuviera ahí: una carta importada
      // a barra pudo quedar con la categoría en cocina y los productos todavía en barra.
      const products = await db.query(`UPDATE menu_products SET station = $3 WHERE category_id = $1 AND business_id = $2 AND station <> $3`, [
        c.id,
        actor.businessId,
        c.station,
      ]);
      if (before.station === c.station && !products.rowCount) continue;
      await db.query(`UPDATE menu_categories SET station = $3 WHERE id = $1 AND business_id = $2`, [c.id, actor.businessId, c.station]);
      await audit(db, actor, {
        action: 'menu.category',
        entity: 'menu_category',
        entityId: c.id,
        summary: `${before.name} ahora va a ${c.station === 'kitchen' ? 'cocina' : 'barra'}`,
      });
      moved++;
    }
    return moved;
  });
}

/** Mesas a las que se puede pasar un producto (las activas de la sede, menos la propia), con si están ocupadas. */
export async function tablesForMove(actor: Actor, fromTableId: string) {
  requirePermission(actor, 'tables.open');
  return query<{ id: string; number: string; zone: string; busy: boolean }>(
    `SELECT t.id, t.number, t.zone,
            EXISTS (SELECT 1 FROM table_sessions ts WHERE ts.table_id = t.id AND ts.status <> 'closed' AND EXISTS (SELECT 1 FROM order_rounds r WHERE r.session_id = ts.id)) AS busy
       FROM dining_tables t
      WHERE t.location_id = $1 AND t.business_id = $2 AND t.is_active AND NOT t.is_blocked AND t.id <> $3
      ORDER BY t.zone, length(t.number), t.number`,
    [actor.locationId, actor.businessId, isUuid(fromTableId) ? fromTableId : '00000000-0000-0000-0000-000000000000'],
  );
}

/**
 * Pasa un producto ya pedido (o parte de él) a otra mesa (6 nov 2026, pedido de Rigoberto: «mandar un producto de la
 * mesa 1 a la mesa 2»). Si la otra mesa está libre, se abre. En la mesa de destino queda como una ronda «Pasado de la
 * mesa N»; no se vuelve a mandar a cocina ni a barra (ya se pidió) y el inventario no cambia. Si la mesa de origen se
 * queda sin productos, se cierra sola. No se deja si la mesa de origen ya tiene abonos (se descuadraría lo pagado).
 */
export async function moveItem(actor: Actor, itemId: string, toTableId: string, quantity?: number) {
  requirePermission(actor, 'tables.open');
  if (!isUuid(itemId)) throw new AppError('NOT_FOUND', 'No encontramos ese producto.');
  if (!isUuid(toTableId)) throw new AppError('INVALID', 'Escoge la mesa a la que va.');
  return transaction(async (db) => {
    const item = (
      await db.query<{ id: string; sessionId: string; name: string; quantity: number; voidedAt: Date | null; notes: string | null }>(
        `SELECT i.id, i.session_id AS "sessionId", i.name, i.quantity, i.voided_at AS "voidedAt", i.notes
           FROM order_items i JOIN order_rounds r ON r.id = i.round_id
          WHERE i.id = $1 AND i.business_id = $2 AND r.location_id = $3 FOR UPDATE OF i`,
        [itemId, actor.businessId, actor.locationId],
      )
    ).rows[0];
    if (!item) throw new AppError('NOT_FOUND', 'No encontramos ese producto.');
    if (item.voidedAt) throw new AppError('CONFLICT', 'Ese producto está anulado.');
    const qty = quantity ?? item.quantity;
    if (!Number.isInteger(qty) || qty < 1 || qty > item.quantity) throw new AppError('INVALID', `Cantidad: de 1 a ${item.quantity}.`);
    const from = (
      await db.query<{ id: string; tableId: string; number: string; status: string }>(
        `SELECT ts.id, ts.table_id AS "tableId", t.number, ts.status FROM table_sessions ts JOIN dining_tables t ON t.id = ts.table_id
          WHERE ts.id = $1 AND ts.location_id = $2 FOR UPDATE OF ts`,
        [item.sessionId, actor.locationId],
      )
    ).rows[0];
    if (!from || from.status === 'closed') throw new AppError('CONFLICT', 'Esa mesa ya está cerrada.');
    const paid = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM payments WHERE session_id = $1 AND reversed_at IS NULL`, [from.id])).rows[0].n;
    if (paid) throw new AppError('CONFLICT', `La mesa ${from.number} ya tiene abonos: cóbrale primero lo que falta o reversa el abono.`);
    const table = (
      await db.query<{ id: string; number: string; isBlocked: boolean }>(
        `SELECT id, number, is_blocked AS "isBlocked" FROM dining_tables WHERE id = $1 AND location_id = $2 AND business_id = $3 AND is_active FOR UPDATE`,
        [toTableId, actor.locationId, actor.businessId],
      )
    ).rows[0];
    if (!table) throw new AppError('NOT_FOUND', 'No encontramos esa mesa en tu sede.');
    if (table.id === from.tableId) throw new AppError('INVALID', 'Escoge otra mesa.');
    if (table.isBlocked) throw new AppError('CONFLICT', `La mesa ${table.number} está bloqueada.`);
    // La cuenta de la otra mesa (la abierta, aunque esté vacía), o una nueva si está libre.
    let toSession = (
      await db.query<{ id: string }>(`SELECT id FROM table_sessions WHERE table_id = $1 AND status <> 'closed' ORDER BY opened_at DESC LIMIT 1 FOR UPDATE`, [table.id])
    ).rows[0]?.id;
    if (!toSession) {
      toSession = (
        await db.query<{ id: string }>(
          `INSERT INTO table_sessions (business_id, location_id, table_id, guests, opened_by) VALUES ($1, $2, $3, 1, $4) RETURNING id`,
          [actor.businessId, actor.locationId, table.id, actor.id],
        )
      ).rows[0].id;
      await audit(db, actor, { action: 'table.open', entity: 'table_session', entityId: toSession, summary: `Abrió la mesa ${table.number} al pasarle un producto de la mesa ${from.number}` });
    }
    const next = (await db.query<{ n: number }>(`SELECT COALESCE(max(number), 0)::int + 1 AS n FROM order_rounds WHERE session_id = $1`, [toSession])).rows[0].n;
    const round = (
      await db.query<{ id: string }>(
        `INSERT INTO order_rounds (business_id, location_id, session_id, number, client_key, sent_by) VALUES ($1, $2, $3, $4, gen_random_uuid(), $5) RETURNING id`,
        [actor.businessId, actor.locationId, toSession, next, actor.id],
      )
    ).rows[0].id;
    const note = [`Pasado de la mesa ${from.number}`, item.notes].filter(Boolean).join(' · ').slice(0, 300);
    if (qty === item.quantity) {
      await db.query(`UPDATE order_items SET session_id = $2, round_id = $3, notes = $4 WHERE id = $1`, [item.id, toSession, round, note]);
    } else {
      await db.query(`UPDATE order_items SET quantity = quantity - $2 WHERE id = $1`, [item.id, qty]);
      await db.query(
        `INSERT INTO order_items (business_id, session_id, round_id, ticket_id, product_id, name, unit_price, quantity, notes, combo_id, units_per)
         SELECT business_id, $2, $3, ticket_id, product_id, name, unit_price, $4, $5, combo_id, units_per FROM order_items WHERE id = $1`,
        [item.id, toSession, round, qty, note],
      );
    }
    // Si la mesa de origen quedó sin nada, se cierra (no es una mesa cerrada sin cobrar: todo se pasó a otra).
    const left = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM order_items WHERE session_id = $1 AND voided_at IS NULL`, [from.id])).rows[0].n;
    if (!left) await db.query(`UPDATE table_sessions SET status = 'closed', closed_at = now(), closed_by = $2 WHERE id = $1`, [from.id, actor.id]);
    await audit(db, actor, {
      action: 'order.move',
      entity: 'order_item',
      entityId: item.id,
      summary: `Pasó ${qty} × ${item.name} de la mesa ${from.number} a la mesa ${table.number}${left ? '' : ` (la mesa ${from.number} quedó vacía y se cerró)`}`,
      data: { from: from.id, to: toSession, quantity: qty },
    });
    return { toSession, closedFrom: !left };
  });
}
