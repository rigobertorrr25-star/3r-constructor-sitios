// Lotes y fecha de vencimiento (2 dic 2026). Necesita TEST_DATABASE_URL.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

const url = process.env.TEST_DATABASE_URL;

describe('lotes y vencimiento', { skip: url ? false : 'sin TEST_DATABASE_URL' }, () => {
  let store: typeof import('../lib/store');
  let inv: typeof import('../lib/inventory');
  let lots: typeof import('../lib/lots');
  let fin: typeof import('../lib/finance');
  let db: typeof import('../lib/db');
  type Session = NonNullable<Awaited<ReturnType<typeof import('../lib/store').getStaffSession>>>;
  let owner: Session, bartender: Session;
  let milk: string, cream: string;
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
  const day = (offset: number) => fin.addDays(fin.todayIn(owner.timezone), offset);

  const login = async (slug: string, code: string, pin: string) => {
    const r = await store.loginStaff({ slug, code, pin });
    if (r.kind !== 'ok') throw new Error('sin sesión');
    return (await store.getStaffSession(r.staffId, r.locationId, r.epoch))!;
  };

  before(async () => {
    process.env.DATABASE_URL = url;
    db = await import('../lib/db');
    store = await import('../lib/store');
    inv = await import('../lib/inventory');
    lots = await import('../lib/lots');
    fin = await import('../lib/finance');
    const a = await store.createBusiness({ name: `Prueba ${stamp} Lotes`, locationName: 'Centro', ownerName: 'Dueña', ownerPin: '2580' });
    owner = await login(a.slug, '0001', '2580');
    await store.createStaff(owner, { name: 'Barra', role: 'bar', locationId: null, pin: '1357' });
    bartender = await login(a.slug, '0002', '1357');
    milk = await inv.saveItem(owner, { name: 'Leche', unit: 'ml', minStock: 0 });
    cream = await inv.saveItem(owner, { name: 'Crema', unit: 'ml', minStock: 0 });
  });

  after(async () => {
    const found = await db.query<{ id: string }>('SELECT id FROM businesses WHERE name LIKE $1', [`Prueba ${stamp} %`]);
    for (const row of found) await store.purgeBusiness(row.id);
    await db.closePool();
  });

  it('una compra guarda su lote y su vencimiento; el lote necesita fecha', async () => {
    await assert.rejects(inv.registerPurchase(owner, { itemId: milk, quantity: 1000, total: 4000, lotCode: 'L-1' }), { code: 'INVALID' });
    await assert.rejects(inv.registerPurchase(owner, { itemId: milk, quantity: 1000, total: 4000, expiresOn: '2026-02-30' }), { code: 'INVALID' });
    await inv.registerPurchase(owner, { itemId: milk, quantity: 1000, total: 4000, lotCode: 'L-1', expiresOn: day(-2) });
    await inv.registerPurchase(owner, { itemId: milk, quantity: 1000, total: 4000, lotCode: 'L-2', expiresOn: day(3) });
    await inv.registerPurchase(owner, { itemId: milk, quantity: 1000, total: 4000, expiresOn: day(40) });
    await inv.registerPurchase(owner, { itemId: cream, quantity: 500, total: 6000 });
    const all = await lots.listLots(owner, milk);
    assert.deepEqual(
      all.map((l) => [l.lotCode, l.remaining, l.daysLeft]),
      [
        ['L-1', 1000, -2],
        ['L-2', 1000, 3],
        [null, 1000, 40],
      ],
    );
  });

  it('lo que se gasta sale primero del lote más viejo; el aviso muestra lo que se vence en 7 días', async () => {
    await inv.registerWaste(owner, { itemId: milk, quantity: 1500, reason: 'Se usó para pruebas' });
    const all = await lots.listLots(owner, milk);
    assert.deepEqual(
      all.map((l) => [l.lotCode, l.remaining]),
      [
        ['L-2', 500],
        [null, 1000],
      ],
      'el L-1 ya se gastó y del L-2 quedan 500',
    );
    const soon = await lots.expiringLots(owner);
    assert.deepEqual(soon.map((l) => l.lotCode), ['L-2']);
  });

  it('dar de baja un lote vencido lo saca como merma; uno vigente no', async () => {
    await inv.registerPurchase(owner, { itemId: cream, quantity: 300, total: 3000, lotCode: 'C-9', expiresOn: day(-1) });
    const expired = (await lots.expiringLots(owner)).find((l) => l.lotCode === 'C-9')!;
    assert.equal(expired.remaining, 300);
    const l2 = (await lots.expiringLots(owner)).find((l) => l.lotCode === 'L-2')!;
    await assert.rejects(lots.discardLot(bartender, l2.id), { code: 'CONFLICT' }, 'todavía no se vence');
    await lots.discardLot(bartender, expired.id);
    assert.equal((await lots.expiringLots(owner)).some((l) => l.lotCode === 'C-9'), false);
    const cr = (await inv.listItems(owner)).find((i) => i.id === cream)!;
    assert.equal(cr.stock, 500);
    await assert.rejects(lots.discardLot(bartender, expired.id), { code: 'CONFLICT' });
  });
});
