// Puntos de fidelidad (2 dic 2026): ganar al pagar, canjear como descuento y devolver al quitarlo. Necesita TEST_DATABASE_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';

const url = process.env.TEST_DATABASE_URL;

describe('puntos de fidelidad', { skip: url ? false : 'sin TEST_DATABASE_URL' }, () => {
  let store: typeof import('../lib/store');
  let orders: typeof import('../lib/orders');
  let cash: typeof import('../lib/cash');
  let loyalty: typeof import('../lib/loyalty');
  let db: typeof import('../lib/db');
  type Actor = import('../lib/store').Actor;
  let owner: Actor, waiter: Actor, cashier: Actor;
  let burger: string, t1: string;
  let ana: string;
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1e6)}`;

  const login = async (slug: string, code: string, pin: string) => {
    const r = await store.loginStaff({ slug, code, pin });
    if (r.kind !== 'ok') throw new Error('sin sesión');
    return (await store.getStaffSession(r.staffId, r.locationId, r.epoch))!;
  };
  const order = async (quantity: number) => {
    const s = await store.openTable(waiter, t1, { guests: 2 });
    await orders.sendOrder(waiter, s, [{ productId: burger, quantity }], randomUUID());
    return s;
  };

  before(async () => {
    process.env.DATABASE_URL = url;
    db = await import('../lib/db');
    store = await import('../lib/store');
    orders = await import('../lib/orders');
    cash = await import('../lib/cash');
    loyalty = await import('../lib/loyalty');
    const a = await store.createBusiness({ name: `Prueba ${stamp} Puntos`, locationName: 'Centro', ownerName: 'Dueña', ownerPin: '2580' });
    owner = await login(a.slug, '0001', '2580');
    await store.createStaff(owner, { name: 'Mesero', role: 'waiter', locationId: null, pin: '1357' });
    await store.createStaff(owner, { name: 'Cajera', role: 'cashier', locationId: null, pin: '2468' });
    waiter = await login(a.slug, '0002', '1357');
    cashier = await login(a.slug, '0003', '2468');
    const food = await orders.saveCategory(owner, { name: 'Platos', station: 'kitchen' });
    burger = await orders.saveProduct(owner, { categoryId: food, name: 'Hamburguesa', price: 30000 });
    t1 = await store.createTable(owner, { zone: 'Salón', number: '1', capacity: 4, shape: 'square' });
    await cash.openShift(cashier, 0);
  });

  after(async () => {
    const found = await db.query<{ id: string }>('SELECT id FROM businesses WHERE name LIKE $1', [`Prueba ${stamp} %`]);
    for (const row of found) await store.purgeBusiness(row.id);
    await db.closePool();
  });

  it('la configuración la cambia el dueño', async () => {
    await assert.rejects(loyalty.saveLoyaltySettings(cashier, { every: 1000, value: 100 }), { code: 'FORBIDDEN' });
    await loyalty.saveLoyaltySettings(owner, { every: 1000, value: 100 });
    assert.deepEqual(await loyalty.loyaltySettings(owner.businessId), { every: 1000, value: 100 });
  });

  it('se anota el cliente por teléfono y gana puntos al pagar (sin la propina)', async () => {
    const s = await order(2);
    await assert.rejects(loyalty.setSessionCustomer(cashier, s, { phone: '3001112233' }), { code: 'INVALID' }, 'cliente nuevo sin nombre');
    const c = (await loyalty.setSessionCustomer(cashier, s, { phone: '300 111 2233', name: 'Ana' }))!;
    ana = c.id;
    await cash.pay(cashier, s, { method: 'cash', amount: 60000, tip: 6000, clientKey: randomUUID() });
    const info = (await loyalty.sessionLoyalty(cashier, s))!;
    assert.equal(info.earned, 60);
    assert.equal(info.customer!.points, 60);
  });

  it('canjear puntos es un descuento; quitarlo devuelve los puntos; reversar el pago quita los ganados', async () => {
    const s = await order(1);
    await loyalty.setSessionCustomer(cashier, s, { phone: '3001112233' });
    await assert.rejects(loyalty.redeemPoints(cashier, s, 61), { code: 'INVALID' }, 'no tiene tantos');
    const r = await loyalty.redeemPoints(cashier, s, 50);
    assert.equal(r.amount, 5000);
    let c = (await cash.getCheckout(cashier, s))!;
    assert.equal(c.balance, 25000);
    assert.equal((await loyalty.sessionLoyalty(cashier, s))!.customer!.points, 10);
    await cash.voidDiscount(cashier, r.discountId);
    assert.equal((await loyalty.sessionLoyalty(cashier, s))!.customer!.points, 60, 'quitar el descuento devuelve los puntos');
    await loyalty.redeemPoints(cashier, s, 20);
    c = (await cash.getCheckout(cashier, s))!;
    const p = await cash.pay(cashier, s, { method: 'cash', amount: c.balance, clientKey: randomUUID() });
    // 60 − 20 canjeados + 28 ganados (28.000 pagados).
    assert.equal((await loyalty.sessionLoyalty(cashier, s))!.customer!.points, 68);
    await cash.reversePayment(owner, p.paymentId, 'Se cobró dos veces');
    assert.equal((await loyalty.sessionLoyalty(cashier, s))!.customer!.points, 40, 'al reversar se anulan los 28 ganados');
    const history = await loyalty.customerPoints(cashier, ana);
    assert.equal(history.points, 40);
    assert.deepEqual(
      history.lines.map((l) => [l.kind, l.points, l.voided]),
      [
        ['earn', 60, false],
        ['redeem', -50, true],
        ['redeem', -20, false],
        ['earn', 28, true],
      ],
    );
  });

  it('canjear puntos que cubren toda la cuenta la cierra', async () => {
    const s = (await store.listTables(waiter)).find((x) => x.id === t1)!.session!.id;
    await cash.pay(cashier, s, { method: 'cash', amount: 3000, clientKey: randomUUID() });
    const c = (await cash.getCheckout(cashier, s))!;
    assert.equal(c.balance, 25000);
    await loyalty.saveLoyaltySettings(owner, { every: 1000, value: 1000 });
    await assert.rejects(loyalty.redeemPoints(cashier, s, 26), { code: 'INVALID' });
    await loyalty.redeemPoints(cashier, s, 25);
    assert.equal((await cash.getCheckout(cashier, s))!.session.status, 'closed');
  });
});
