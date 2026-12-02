// Combos (2 dic 2026): un producto que agrupa otros de la carta. Necesita TEST_DATABASE_URL para la parte con base.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { splitComboPrice } from '../lib/combo-price';

const url = process.env.TEST_DATABASE_URL;

describe('reparto del precio de un combo', () => {
  it('reparte según el precio de cada producto y suma justo el combo', () => {
    const shares = splitComboPrice(35000, [
      { price: 30000, quantity: 1 },
      { price: 8000, quantity: 1 },
      { price: 4000, quantity: 2 },
    ]);
    assert.equal(shares.reduce((s, v) => s + v, 0), 35000);
    // 30.000 + 8.000 + 2 × 4.000 = 46.000 por separado: cada uno lleva su parte de 35.000.
    assert.deepEqual(shares, [22828, 6086, 6086]);
    assert.deepEqual(splitComboPrice(10001, [{ price: 0, quantity: 1 }, { price: 0, quantity: 1 }]), [5001, 5000]);
  });
});

describe('combos', { skip: url ? false : 'sin TEST_DATABASE_URL' }, () => {
  let store: typeof import('../lib/store');
  let orders: typeof import('../lib/orders');
  let combos: typeof import('../lib/combos');
  let inv: typeof import('../lib/inventory');
  let kds: typeof import('../lib/kds');
  let db: typeof import('../lib/db');
  type Actor = import('../lib/store').Actor;
  let owner: Actor, waiter: Actor;
  let burger: string, beer: string, fries: string, combo: string, t1: string;
  let bread: string, beerItem: string, potato: string;
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1e6)}`;

  const login = async (slug: string, code: string, pin: string) => {
    const r = await store.loginStaff({ slug, code, pin });
    if (r.kind !== 'ok') throw new Error('sin sesión');
    return (await store.getStaffSession(r.staffId, r.locationId, r.epoch))!;
  };
  const stock = async (id: string) => (await inv.listItems(owner)).find((i) => i.id === id)!.stock;

  before(async () => {
    process.env.DATABASE_URL = url;
    db = await import('../lib/db');
    store = await import('../lib/store');
    orders = await import('../lib/orders');
    combos = await import('../lib/combos');
    inv = await import('../lib/inventory');
    kds = await import('../lib/kds');
    const a = await store.createBusiness({ name: `Prueba ${stamp} Combos`, locationName: 'Centro', ownerName: 'Dueña', ownerPin: '2580' });
    owner = await login(a.slug, '0001', '2580');
    await store.createStaff(owner, { name: 'Mesero', role: 'waiter', locationId: null, pin: '1357' });
    waiter = await login(a.slug, '0002', '1357');
    const food = await orders.saveCategory(owner, { name: 'Platos', station: 'kitchen' });
    burger = await orders.saveProduct(owner, { categoryId: food, name: 'Hamburguesa', price: 30000 });
    fries = await orders.saveProduct(owner, { categoryId: food, name: 'Papas', price: 4000 });
    beer = await orders.saveProduct(owner, { categoryId: food, name: 'Cerveza', price: 8000, station: 'bar' });
    combo = await orders.saveProduct(owner, { categoryId: food, name: 'Combo Burger', price: 35000 });
    t1 = await store.createTable(owner, { zone: 'Salón', number: '1', capacity: 4, shape: 'square' });
    bread = await inv.saveItem(owner, { name: 'Pan', unit: 'und', minStock: 0 });
    beerItem = await inv.saveItem(owner, { name: 'Cerveza', unit: 'und', minStock: 0 });
    potato = await inv.saveItem(owner, { name: 'Papa', unit: 'g', minStock: 0 });
    await inv.registerPurchase(owner, { itemId: bread, quantity: 10, total: 10000 });
    await inv.registerPurchase(owner, { itemId: beerItem, quantity: 10, total: 30000 });
    await inv.registerPurchase(owner, { itemId: potato, quantity: 5000, total: 10000 });
    await inv.saveRecipe(owner, burger, [{ itemId: bread, quantity: 1 }]);
    await inv.saveRecipe(owner, beer, [{ itemId: beerItem, quantity: 1 }]);
    await inv.saveRecipe(owner, fries, [{ itemId: potato, quantity: 150 }]);
  });

  after(async () => {
    const found = await db.query<{ id: string }>('SELECT id FROM businesses WHERE name LIKE $1', [`Prueba ${stamp} %`]);
    for (const row of found) await store.purgeBusiness(row.id);
    await db.closePool();
  });

  it('armar un combo: solo dueño o administrador, sin combos adentro ni repetidos', async () => {
    await assert.rejects(combos.saveCombo(waiter, combo, [{ productId: burger, quantity: 1 }]), { code: 'FORBIDDEN' });
    await assert.rejects(combos.saveCombo(owner, combo, [{ productId: combo, quantity: 1 }, { productId: beer, quantity: 1 }]), { code: 'INVALID' });
    await assert.rejects(combos.saveCombo(owner, combo, [{ productId: burger, quantity: 1 }, { productId: burger, quantity: 2 }]), { code: 'INVALID' });
    await combos.saveCombo(owner, combo, [
      { productId: burger, quantity: 1 },
      { productId: beer, quantity: 1 },
      { productId: fries, quantity: 2 },
    ]);
    await assert.rejects(combos.saveCombo(owner, burger, [{ productId: beer, quantity: 2 }]), { code: 'CONFLICT' }, 'la hamburguesa va dentro de un combo');
    const lines = await combos.getCombo(owner, combo);
    assert.deepEqual(lines.map((l) => [l.name, l.quantity]), [['Hamburguesa', 1], ['Cerveza', 1], ['Papas', 2]]);
    const costs = await inv.productCosts(owner.businessId);
    assert.equal(Math.round(costs.get(combo)!), 1000 + 3000 + 2 * 150 * 2);
  });

  it('pedir un combo: cada producto a su estación, el precio repartido y el inventario de cada uno', async () => {
    const s = await store.openTable(waiter, t1, { guests: 2 });
    await orders.sendOrder(waiter, s, [{ productId: combo, quantity: 2, notes: 'Sin cebolla' }], randomUUID());
    const items = await db.query<{ name: string; unit_price: string; quantity: number; units_per: number; ticket: string; notes: string }>(
      `SELECT i.name, i.unit_price, i.quantity, i.units_per, t.station AS ticket, i.notes FROM order_items i JOIN station_tickets t ON t.id = i.ticket_id WHERE i.session_id = $1 ORDER BY i.unit_price DESC, i.name`,
      [s],
    );
    assert.deepEqual(
      items.map((i) => [i.name, i.ticket, i.quantity, i.units_per]),
      [
        ['Combo Burger · Hamburguesa', 'kitchen', 2, 1],
        ['Combo Burger · 2 Papas', 'kitchen', 2, 2],
        ['Combo Burger · Cerveza', 'bar', 2, 1],
      ],
    );
    assert.equal(items.reduce((sum, i) => sum + Number(i.unit_price) * i.quantity, 0), 70000, 'la cuenta suma 2 combos');
    assert.ok(items.every((i) => i.notes === 'Sin cebolla'));
    assert.equal(await stock(bread), 8);
    assert.equal(await stock(beerItem), 8);
    assert.equal(await stock(potato), 5000 - 2 * 2 * 150);
    const bar = await kds.listTickets(owner, 'bar');
    assert.ok(bar.some((tk) => tk.items.some((i) => i.name === 'Combo Burger · Cerveza')));
  });

  it('si un producto del combo está agotado, no se deja pedir', async () => {
    await orders.setProductAvailable(waiter, beer, false);
    const s = (await store.listTables(waiter)).find((x) => x.id === t1)!.session!.id;
    await assert.rejects(orders.sendOrder(waiter, s, [{ productId: combo, quantity: 1 }], randomUUID()), { code: 'CONFLICT' });
    await orders.setProductAvailable(waiter, beer, true);
  });
});
