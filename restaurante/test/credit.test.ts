// Crédito a clientes («fiado», 2 dic 2026): cupo, cobrar a crédito, abonos, saldo y extracto. Necesita TEST_DATABASE_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';

const url = process.env.TEST_DATABASE_URL;

describe('crédito a clientes', { skip: url ? false : 'sin TEST_DATABASE_URL' }, () => {
  let store: typeof import('../lib/store');
  let orders: typeof import('../lib/orders');
  let cash: typeof import('../lib/cash');
  let customers: typeof import('../lib/customers');
  let db: typeof import('../lib/db');
  type Actor = import('../lib/store').Actor;
  let owner: Actor, waiter: Actor, cashier: Actor;
  let burger: string, t1: string, t2: string;
  let ana: string;
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1e6)}`;

  const login = async (slug: string, code: string, pin: string) => {
    const r = await store.loginStaff({ slug, code, pin });
    if (r.kind !== 'ok') throw new Error('sin sesión');
    return (await store.getStaffSession(r.staffId, r.locationId, r.epoch))!;
  };
  const order = async (table: string, quantity: number) => {
    const s = await store.openTable(waiter, table, { guests: 2 });
    await orders.sendOrder(waiter, s, [{ productId: burger, quantity }], randomUUID());
    return s;
  };

  before(async () => {
    process.env.DATABASE_URL = url;
    db = await import('../lib/db');
    store = await import('../lib/store');
    orders = await import('../lib/orders');
    cash = await import('../lib/cash');
    customers = await import('../lib/customers');
    const a = await store.createBusiness({ name: `Prueba ${stamp} Credito`, locationName: 'Centro', ownerName: 'Dueña', ownerPin: '2580' });
    owner = await login(a.slug, '0001', '2580');
    await store.createStaff(owner, { name: 'Mesero', role: 'waiter', locationId: null, pin: '1357' });
    await store.createStaff(owner, { name: 'Cajera', role: 'cashier', locationId: null, pin: '2468' });
    waiter = await login(a.slug, '0002', '1357');
    cashier = await login(a.slug, '0003', '2468');
    const food = await orders.saveCategory(owner, { name: 'Platos', station: 'kitchen' });
    burger = await orders.saveProduct(owner, { categoryId: food, name: 'Hamburguesa', price: 30000 });
    t1 = await store.createTable(owner, { zone: 'Salón', number: '1', capacity: 4, shape: 'square' });
    t2 = await store.createTable(owner, { zone: 'Salón', number: '2', capacity: 4, shape: 'square' });
    await cash.openShift(cashier, 0);
  });

  after(async () => {
    const rows = await db.query<{ id: string }>('SELECT id FROM businesses WHERE name LIKE $1', [`Prueba ${stamp} %`]);
    for (const row of rows) await store.purgeBusiness(row.id);
    await db.closePool();
  });

  it('el cupo lo pone el dueño o el administrador; la cajera crea clientes sin cupo', async () => {
    await assert.rejects(customers.saveCustomer(cashier, { name: 'Ana', phone: '310 000 0001', creditLimit: 100000 }), { code: 'FORBIDDEN' });
    ana = await customers.saveCustomer(cashier, { name: 'Ana', phone: '310 000 0001' });
    await assert.rejects(customers.saveCustomer(cashier, { id: ana, name: 'Ana', phone: '3100000001', creditLimit: 100000 }), { code: 'FORBIDDEN' });
    await customers.saveCustomer(owner, { id: ana, name: 'Ana Pérez', phone: '3100000001', creditLimit: 100000 });
    await assert.rejects(customers.saveCustomer(cashier, { name: 'Otra', phone: '3100000001' }), { code: 'CONFLICT' }, 'teléfono repetido');
    await assert.rejects(customers.saveCustomer(waiter, { name: 'Mesero no', phone: '3100000009' }), { code: 'FORBIDDEN' });
    const c = (await customers.getCustomer(cashier, ana))!;
    assert.equal(c.creditLimit, 100000);
    assert.equal(c.available, 100000);
  });

  it('cobrar a crédito: queda en su deuda, respeta el cupo y no toca el efectivo', async () => {
    const s1 = await order(t1, 2);
    await assert.rejects(cash.pay(cashier, s1, { method: 'credit', amount: 60000, clientKey: randomUUID() }), { code: 'INVALID' }, 'sin cliente');
    await assert.rejects(cash.pay(cashier, s1, { method: 'credit', amount: 60000, tip: 6000, customerId: ana, clientKey: randomUUID() }), { code: 'INVALID' }, 'sin propina');
    const p = await cash.pay(cashier, s1, { method: 'credit', amount: 60000, customerId: ana, clientKey: randomUUID() });
    assert.equal(p.closed, true);
    const checkout = (await cash.getCheckout(cashier, s1))!;
    assert.equal(checkout.payments[0].customerName, 'Ana Pérez');

    const s2 = await order(t2, 2);
    await assert.rejects(cash.pay(cashier, s2, { method: 'credit', amount: 60000, customerId: ana, clientKey: randomUUID() }), { code: 'CONFLICT' }, 'pasa del cupo');
    // Pago mixto: una parte a crédito (lo que le queda de cupo) y el resto en efectivo.
    await cash.pay(cashier, s2, { method: 'credit', amount: 40000, customerId: ana, clientKey: randomUUID() });
    await cash.pay(cashier, s2, { method: 'cash', amount: 20000, clientKey: randomUUID() });

    const c = (await customers.getCustomer(cashier, ana))!;
    assert.equal(c.balance, 100000);
    assert.equal(c.available, 0);
    const shift = (await cash.getOpenShift(cashier))!;
    const sum = (await cash.shiftSummary(cashier, shift.id))!;
    assert.equal(sum.byMethod.credit.amount, 100000);
    assert.equal(sum.sales, 120000, 'lo vendido a crédito es venta');
    assert.equal(sum.expectedCash, 20000, 'pero no es efectivo');
    assert.deepEqual(await customers.receivables(cashier), { total: 100000, customers: 1 });
    await assert.rejects(cash.changePaymentMethod(owner, checkout.payments[0].id, 'cash'), { code: 'CONFLICT' });
  });

  it('abonos: en efectivo entran a la caja; no más de lo que debe; el extracto lleva el saldo', async () => {
    await assert.rejects(customers.addCreditPayment(cashier, ana, { amount: 150000, method: 'cash' }), { code: 'INVALID' });
    await assert.rejects(customers.addCreditPayment(waiter, ana, { amount: 1000, method: 'cash' }), { code: 'FORBIDDEN' });
    await customers.addCreditPayment(cashier, ana, { amount: 30000, method: 'cash' });
    const nequi = await customers.addCreditPayment(cashier, ana, { amount: 20000, method: 'nequi', reference: 'N-1' });
    const shift = (await cash.getOpenShift(cashier))!;
    let sum = (await cash.shiftSummary(cashier, shift.id))!;
    assert.equal(sum.movementsIn, 30000);
    assert.equal(sum.expectedCash, 50000);
    assert.equal(sum.sales, 120000, 'un abono no es venta nueva');

    await assert.rejects(customers.voidCreditPayment(cashier, nequi, 'Error'), { code: 'FORBIDDEN' });
    await customers.voidCreditPayment(owner, nequi, 'No llegó a Nequi');
    const st = (await customers.customerStatement(cashier, ana))!;
    assert.deepEqual(
      st.lines.map((l) => [l.kind, l.amount, l.balance, l.voided]),
      [
        ['charge', 60000, 60000, false],
        ['charge', 40000, 100000, false],
        ['payment', 30000, 70000, false],
        ['payment', 20000, 70000, true],
      ],
    );
    assert.equal(st.customer.balance, 70000);

    // Anular un abono en efectivo saca la entrada de la caja.
    const cashEntry = st.lines[2].id;
    await customers.voidCreditPayment(owner, cashEntry, 'Mal anotado');
    sum = (await cash.shiftSummary(cashier, shift.id))!;
    assert.equal(sum.movementsIn, 0);
    assert.equal((await customers.getCustomer(cashier, ana))!.balance, 100000);
  });

  it('reversar un cobro a crédito borra esa deuda', async () => {
    const s = await order(t1, 1);
    await customers.saveCustomer(owner, { id: ana, name: 'Ana Pérez', phone: '3100000001', creditLimit: 200000 });
    const p = await cash.pay(cashier, s, { method: 'credit', amount: 30000, customerId: ana, clientKey: randomUUID() });
    assert.equal((await customers.getCustomer(cashier, ana))!.balance, 130000);
    await cash.reversePayment(owner, p.paymentId, 'Era otro cliente');
    assert.equal((await customers.getCustomer(cashier, ana))!.balance, 100000);
    const list = await customers.listCustomers(cashier, { filter: '0001' });
    assert.equal(list.length, 1);
    assert.equal((await customers.creditCustomers(cashier))[0].available, 100000);
  });
});
