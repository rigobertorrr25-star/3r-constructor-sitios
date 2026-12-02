// Nequi y Bre-B como medios de pago propios y el pago mixto de una cuenta (2 dic 2026). Necesita TEST_DATABASE_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';

const url = process.env.TEST_DATABASE_URL;

describe('Nequi, Bre-B y pago mixto', { skip: url ? false : 'sin TEST_DATABASE_URL' }, () => {
  let store: typeof import('../lib/store');
  let orders: typeof import('../lib/orders');
  let cash: typeof import('../lib/cash');
  let db: typeof import('../lib/db');
  type Actor = import('../lib/store').Actor;
  let owner: Actor, waiter: Actor, cashier: Actor;
  let burger: string, t1: string;
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1e6)}`;

  const login = async (slug: string, code: string, pin: string) => {
    const r = await store.loginStaff({ slug, code, pin });
    if (r.kind !== 'ok') throw new Error('sin sesión');
    return (await store.getStaffSession(r.staffId, r.locationId, r.epoch))!;
  };

  before(async () => {
    process.env.DATABASE_URL = url;
    db = await import('../lib/db');
    store = await import('../lib/store');
    orders = await import('../lib/orders');
    cash = await import('../lib/cash');
    const a = await store.createBusiness({ name: `Prueba ${stamp} Medios`, locationName: 'Centro', ownerName: 'Dueña', ownerPin: '2580' });
    owner = await login(a.slug, '0001', '2580');
    await store.createStaff(owner, { name: 'Mesero', role: 'waiter', locationId: null, pin: '1357' });
    await store.createStaff(owner, { name: 'Cajera', role: 'cashier', locationId: null, pin: '2468' });
    waiter = await login(a.slug, '0002', '1357');
    cashier = await login(a.slug, '0003', '2468');
    const food = await orders.saveCategory(owner, { name: 'Platos', station: 'kitchen' });
    burger = await orders.saveProduct(owner, { categoryId: food, name: 'Hamburguesa', price: 30000 });
    t1 = await store.createTable(owner, { zone: 'Salón', number: '1', capacity: 4, shape: 'square' });
  });

  after(async () => {
    const rows = await db.query<{ id: string }>('SELECT id FROM businesses WHERE name LIKE $1', [`Prueba ${stamp} %`]);
    for (const row of rows) await store.purgeBusiness(row.id);
    await db.closePool();
  });

  it('una cuenta se paga con efectivo + Nequi + Bre-B y el cuadre los separa', async () => {
    await cash.openShift(cashier, 50000);
    const s = await store.openTable(waiter, t1, { guests: 3 });
    await orders.sendOrder(waiter, s, [{ productId: burger, quantity: 3 }], randomUUID());
    await cash.pay(cashier, s, { method: 'cash', amount: 30000, received: 30000, clientKey: randomUUID() });
    await cash.pay(cashier, s, { method: 'nequi', amount: 30000, tip: 3000, reference: 'Nequi 3001234567', clientKey: randomUUID() });
    const last = await cash.pay(cashier, s, { method: 'breb', amount: 30000, clientKey: randomUUID() });
    assert.equal(last.closed, true, 'al completar la cuenta con el tercer medio, la mesa se cierra');

    const shift = (await cash.getOpenShift(cashier))!;
    const sum = (await cash.shiftSummary(cashier, shift.id))!;
    assert.equal(sum.byMethod.cash.amount, 30000);
    assert.equal(sum.byMethod.nequi.amount, 30000);
    assert.equal(sum.byMethod.nequi.tip, 3000);
    assert.equal(sum.byMethod.breb.amount, 30000);
    assert.equal(sum.sales, 90000);
    // Con la propina adentro, la de Nequi todavía no ha salido de la caja: solo cuenta el efectivo.
    assert.equal(sum.expectedCash, 50000 + 30000);
    assert.equal(sum.tipToDeliver, 3000);
    assert.deepEqual(cash.shownMethods(sum.byMethod), ['cash', 'card', 'transfer', 'nequi', 'breb']);
    assert.equal(cash.nonCashTip(sum.byMethod), 3000);
  });

  it('un cobro marcado en efectivo se puede pasar a Nequi; se puede cambiar el medio a Bre-B', async () => {
    const s = await store.openTable(waiter, t1, { guests: 1 });
    await orders.sendOrder(waiter, s, [{ productId: burger, quantity: 1 }], randomUUID());
    const p = await cash.pay(cashier, s, { method: 'cash', amount: 30000, clientKey: randomUUID() });
    await cash.moveCashPayment(cashier, p.paymentId, { method: 'nequi', amount: 30000 });
    await cash.changePaymentMethod(owner, p.paymentId, 'breb');
    const c = (await cash.getCheckout(cashier, s))!;
    assert.equal(c.payments[0].method, 'breb');
    await assert.rejects(cash.changePaymentMethod(owner, p.paymentId, 'cheque'), { code: 'INVALID' });
  });
});
