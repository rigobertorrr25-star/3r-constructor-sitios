// Descargas para Excel (2 dic 2026): ventas, ventas por producto, cajas, gastos e inventario. Necesita TEST_DATABASE_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { toCsv } from '../lib/csv';

const url = process.env.TEST_DATABASE_URL;

describe('CSV', () => {
  it('separa con punto y coma, protege fórmulas y trae BOM', () => {
    const csv = toCsv(['Nombre', 'Valor'], [['=SUMA(A1)', -5000], ['Ana; "la del 5"', 12000]]);
    assert.ok(csv.startsWith('﻿Nombre;Valor\r\n'));
    assert.ok(csv.includes("'=SUMA(A1);-5000"));
    assert.ok(csv.includes('"Ana; ""la del 5""";12000'));
    assert.ok(toCsv(['Fecha'], [], 'en').includes('Date'));
  });
});

describe('descargas para Excel', { skip: url ? false : 'sin TEST_DATABASE_URL' }, () => {
  let store: typeof import('../lib/store');
  let orders: typeof import('../lib/orders');
  let cash: typeof import('../lib/cash');
  let fin: typeof import('../lib/finance');
  let inv: typeof import('../lib/inventory');
  let exp: typeof import('../lib/exports');
  let db: typeof import('../lib/db');
  type Session = NonNullable<Awaited<ReturnType<typeof import('../lib/store').getStaffSession>>>;
  let owner: Session, waiter: Session, cashier: Session;
  let today: string;
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
  const rows = (csv: string) => csv.replace(/^﻿/, '').trim().split('\r\n').map((l) => l.split(';'));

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
    fin = await import('../lib/finance');
    inv = await import('../lib/inventory');
    exp = await import('../lib/exports');
    const a = await store.createBusiness({ name: `Prueba ${stamp} Excel`, locationName: 'Centro', ownerName: 'Dueña', ownerPin: '2580' });
    owner = await login(a.slug, '0001', '2580');
    await store.createStaff(owner, { name: 'Mesero', role: 'waiter', locationId: null, pin: '1357' });
    await store.createStaff(owner, { name: 'Cajera', role: 'cashier', locationId: null, pin: '2468' });
    waiter = await login(a.slug, '0002', '1357');
    cashier = await login(a.slug, '0003', '2468');
    today = fin.todayIn(owner.timezone);
    const food = await orders.saveCategory(owner, { name: 'Platos', station: 'kitchen' });
    const burger = await orders.saveProduct(owner, { categoryId: food, name: 'Hamburguesa', price: 30000 });
    const t1 = await store.createTable(owner, { zone: 'Salón', number: '7', capacity: 4, shape: 'square' });
    await cash.openShift(cashier, 100000);
    const s = await store.openTable(waiter, t1, { guests: 2 });
    await orders.sendOrder(waiter, s, [{ productId: burger, quantity: 2 }], randomUUID());
    await cash.pay(cashier, s, { method: 'cash', amount: 30000, tip: 3000, clientKey: randomUUID() });
    await cash.pay(cashier, s, { method: 'nequi', amount: 30000, reference: 'N-77', clientKey: randomUUID() });
    await fin.addExpense(owner, { category: 'rent', description: 'Arriendo', amount: 500000, spentOn: today });
    const rice = await inv.saveItem(owner, { name: 'Arroz', unit: 'g', minStock: 5000 });
    await inv.registerPurchase(owner, { itemId: rice, quantity: 2000, total: 8000 });
  });

  after(async () => {
    const found = await db.query<{ id: string }>('SELECT id FROM businesses WHERE name LIKE $1', [`Prueba ${stamp} %`]);
    for (const row of found) await store.purgeBusiness(row.id);
    await db.closePool();
  });

  it('ventas: un renglón por cobro con medio, venta y propina', async () => {
    const r = rows(await exp.financeCsv(owner, 'ventas', { from: today, to: today }, owner.timezone, 'es'));
    assert.equal(r.length, 3);
    assert.deepEqual(r[1].slice(2, 7), ['Mesa 7', 'Efectivo', '30000', '3000', '33000']);
    assert.deepEqual(r[2].slice(3, 5), ['Nequi', '30000']);
    assert.equal(r[2][8], 'N-77');
    const en = rows(await exp.financeCsv(owner, 'ventas', { from: today, to: today }, owner.timezone, 'en'));
    assert.equal(en[0][0], 'Date');
    assert.equal(en[1][3], 'Cash');
  });

  it('ventas por producto, cajas y gastos', async () => {
    const products = rows(await exp.financeCsv(owner, 'productos', { from: today, to: today }, owner.timezone, 'es'));
    assert.deepEqual(products[1], ['Platos', 'Hamburguesa', '2', '60000']);
    const shifts = rows(await exp.financeCsv(owner, 'cajas', { from: today, to: today }, owner.timezone, 'es'));
    const head = shifts[0];
    const col = (name: string) => shifts[1][head.indexOf(name)];
    assert.equal(col('Base'), '100000');
    assert.equal(col('Efectivo'), '30000');
    assert.equal(col('Nequi'), '30000');
    assert.equal(col('Venta'), '60000');
    assert.equal(col('Propina'), '3000');
    assert.equal(col('Cerró'), 'Sigue abierta');
    const expenses = rows(await exp.financeCsv(owner, 'gastos', { from: today, to: today }, owner.timezone, 'es'));
    assert.equal(expenses[1][4], 'Arriendo');
    assert.equal(expenses[1][7], '500000');
    await assert.rejects(exp.financeCsv(cashier, 'ventas', { from: today, to: today }, owner.timezone, 'es'), { code: 'FORBIDDEN' });
    await assert.rejects(exp.financeCsv(owner, 'otra', { from: today, to: today }, owner.timezone, 'es'), { code: 'INVALID' });
  });

  it('inventario: costo y valor solo para dueño y administrador', async () => {
    const r = rows(await exp.inventoryCsv(owner, 'es'));
    assert.deepEqual(r[1], ['Arroz', 'Cocina', 'g', '2000', '5000', '3000', '4', '8000']);
    await store.createStaff(owner, { name: 'Cocinero', role: 'kitchen', locationId: null, pin: '9753' });
    const cook = await login(owner.businessSlug, '0004', '9753');
    const k = rows(await exp.inventoryCsv(cook, 'es'));
    assert.equal(k[0].includes('Costo por unidad'), false);
  });
});
