// Flujo completo del modo gimnasio contra una base real. Necesita TEST_DATABASE_URL (una base vacía, solo para pruebas).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { currentCode } from '../lib/codes';

const url = process.env.TEST_DATABASE_URL;

describe('modo gimnasio con base de datos', { skip: url ? false : 'sin TEST_DATABASE_URL' }, () => {
  let store: typeof import('../lib/store');
  let gym: typeof import('../lib/gym-store');
  let db: typeof import('../lib/db');
  const stamp = Date.now();
  let gymId: string, restaurantId: string, secret: string, slug: string;
  let anaId: string, anaCode: string, betoId: string, monthlyId: string, ticketId: string;
  const at = (iso: string) => new Date(iso);

  before(async () => {
    process.env.DATABASE_URL = url;
    db = await import('../lib/db');
    store = await import('../lib/store');
    gym = await import('../lib/gym-store');
  });

  after(async () => {
    await db.query("DELETE FROM businesses WHERE name LIKE 'Prueba %'");
    await db.closePool();
  });

  it('un negocio normal no tiene modo gimnasio y no se puede usar sin encenderlo', async () => {
    restaurantId = await store.createBusiness(`Prueba ${stamp} Restaurante`);
    assert.equal((await store.getBusiness(restaurantId))!.gymMode, false);
    await assert.rejects(gym.createMember(restaurantId, { name: 'Ana' }), { code: 'NOT_FOUND' });
    await assert.rejects(gym.listMembers(restaurantId), { code: 'NOT_FOUND' });
    const kiosk = (await store.getBusiness(restaurantId))!.kioskSecret;
    assert.equal(await gym.receptionBusiness(kiosk), null, 'la recepción no abre');
  });

  it('enciende el modo gimnasio y crea planes', async () => {
    gymId = await store.createBusiness(`Prueba ${stamp} Gym`);
    await gym.setGymMode(gymId, true);
    const business = (await store.getBusiness(gymId))!;
    assert.equal(business.gymMode, true);
    secret = business.kioskSecret;
    slug = business.slug;

    monthlyId = await gym.createPlan(gymId, { name: 'Mensual', durationDays: 30, priceCop: 120_000, visits: null });
    ticketId = await gym.createPlan(gymId, { name: 'Tiquetera 3', durationDays: 30, priceCop: 40_000, visits: 3 });
    await assert.rejects(gym.createPlan(gymId, { name: 'X', durationDays: 30, priceCop: 1, visits: null }), { code: 'INVALID' });
    await assert.rejects(gym.createPlan(gymId, { name: 'Malo', durationDays: 0, priceCop: 1, visits: null }), { code: 'INVALID' });
    await assert.rejects(gym.createPlan(gymId, { name: 'Malo', durationDays: 30, priceCop: null, visits: null }), { code: 'INVALID' });
    assert.deepEqual((await gym.listPlans(gymId)).map((p) => p.name), ['Tiquetera 3', 'Mensual']);
  });

  it('crea socios con código propio o automático, sin repetir', async () => {
    anaId = await gym.createMember(gymId, { name: ' Ana  Gómez ', phone: '300 123 4567', goal: 'muscle' });
    betoId = await gym.createMember(gymId, { name: 'Beto', accessCode: '1234' });
    const ana = (await gym.getMember(gymId, anaId))!;
    anaCode = ana.accessCode;
    assert.equal(ana.name, 'Ana Gómez');
    assert.match(anaCode, /^\d{5}$/);
    assert.equal(ana.state.status, 'none');
    assert.equal(ana.portalToken.length > 20, true);
    await assert.rejects(gym.createMember(gymId, { name: 'Otro', accessCode: '1234' }), { code: 'INVALID' }, 'código repetido');
    await assert.rejects(gym.createMember(gymId, { name: 'Otro', accessCode: '12' }), { code: 'INVALID' });
    await assert.rejects(gym.createMember(gymId, { name: 'Otro', goal: 'volar' }), { code: 'INVALID' });
    await assert.rejects(gym.createMember(gymId, { name: 'Otro', photo: 'data:text/html;base64,AAAA' }), { code: 'INVALID' });
    // El mismo código sí puede existir en otro gimnasio.
    const other = await store.createBusiness(`Prueba ${stamp} Otro gym`);
    await gym.setGymMode(other, true);
    await gym.createMember(other, { name: 'Beto bis', accessCode: '1234' });
  });

  it('vende membresía con pago, calcula vencimiento y saldo', async () => {
    await gym.addMembership(gymId, anaId, { planId: monthlyId, startsOn: '2026-12-01', payNow: 'nequi' });
    await gym.addMembership(gymId, betoId, { planId: ticketId, startsOn: '2026-12-01', priceCop: 35_000 });
    const ana = (await gym.getMember(gymId, anaId, '2026-12-02'))!;
    assert.equal(ana.memberships[0].endsOn, '2026-12-30');
    assert.equal(ana.state.status, 'ok');
    assert.equal(ana.balance, 0);
    assert.equal(ana.payments[0].method, 'nequi');
    const beto = (await gym.getMember(gymId, betoId, '2026-12-02'))!;
    assert.equal(beto.memberships[0].priceCop, 35_000, 'precio cambiado a mano');
    assert.equal(beto.balance, 35_000, 'debe todo');
    await gym.addPayment(gymId, betoId, { amount: 20_000, method: 'cash', paidOn: '2026-12-02', membershipId: beto.memberships[0].id }, '2026-12-02');
    assert.equal((await gym.getMember(gymId, betoId, '2026-12-02'))!.balance, 15_000, 'abono');
    await assert.rejects(gym.addPayment(gymId, betoId, { amount: 0, method: 'cash', paidOn: '2026-12-02' }, '2026-12-02'), { code: 'INVALID' });
    await assert.rejects(gym.addPayment(gymId, betoId, { amount: 1000, method: 'bitcoin', paidOn: '2026-12-02' }, '2026-12-02'), { code: 'INVALID' });
    await assert.rejects(gym.addPayment(gymId, betoId, { amount: 1000, method: 'cash', paidOn: '2026-12-09' }, '2026-12-02'), { code: 'INVALID' }, 'fecha futura');

    const list = await gym.listMembers(gymId, '2026-12-02');
    assert.deepEqual(list.map((m) => [m.name, m.state.status, m.balance]), [
      ['Ana Gómez', 'ok', 0],
      ['Beto', 'ok', 15_000],
    ]);
    const payments = await gym.listPayments(gymId, '2026-12-01', '2026-12-31');
    assert.equal(payments.reduce((s, p) => s + p.amount, 0), 20_000 + payments.find((p) => p.method === 'nequi')!.amount);
  });

  it('entrada en recepción: al día entra, el doble toque no cuenta dos veces', async () => {
    const first = await gym.receptionCheckIn(secret, anaCode, at('2026-12-02T12:00:00Z'));
    assert.equal(first.allowed, true);
    assert.equal(first.repeated, false);
    assert.equal(first.memberName, 'Ana Gómez');
    assert.equal(first.portalToken, undefined, 'la recepción no muestra el enlace del socio');
    const again = await gym.receptionCheckIn(secret, anaCode, at('2026-12-02T12:03:00Z'));
    assert.equal(again.repeated, true);
    await assert.rejects(gym.receptionCheckIn(secret, '99999', at('2026-12-02T12:05:00Z')), { code: 'MEMBER_CODE' });
    await assert.rejects(gym.receptionCheckIn('no-existe', anaCode), { code: 'NOT_FOUND' });
    const day = await gym.listCheckIns(gymId, '2026-12-02', '2026-12-02');
    assert.equal(day.length, 1);
  });

  it('plan por días: gasta entradas y al acabarlas la pantalla avisa', async () => {
    const r1 = await gym.receptionCheckIn(secret, '1234', at('2026-12-02T12:00:00Z'));
    assert.equal(r1.state.visitsLeft, 2);
    assert.equal(r1.balance, 15_000, 'recepción ve lo que debe');
    await gym.receptionCheckIn(secret, '1234', at('2026-12-03T12:00:00Z'));
    const r3 = await gym.receptionCheckIn(secret, '1234', at('2026-12-04T12:00:00Z'));
    assert.equal(r3.allowed, true);
    assert.equal(r3.state.visitsLeft, 0);
    const r4 = await gym.receptionCheckIn(secret, '1234', at('2026-12-05T12:00:00Z'));
    assert.equal(r4.allowed, false);
    assert.equal(r4.state.noVisits, true);
    const denied = await gym.listCheckIns(gymId, '2026-12-05', '2026-12-05');
    assert.equal(denied[0].allowed, false, 'el intento queda en el historial');
  });

  it('membresía vencida: no entra; al renovar sigue después de la anterior', async () => {
    const late = await gym.receptionCheckIn(secret, anaCode, at('2027-01-02T12:00:00Z'));
    assert.equal(late.allowed, false);
    assert.equal(late.state.status, 'expired');
    assert.equal(late.state.until, '2026-12-30');
    await gym.addMembership(gymId, anaId, { planId: monthlyId, startsOn: '2026-12-31', payNow: 'cash' });
    const ana = (await gym.getMember(gymId, anaId, '2026-12-28'))!;
    assert.equal(ana.state.until, '2027-01-29', 'cuenta hasta el final de la renovación');
    assert.equal(ana.state.status, 'ok');
  });

  it('entrada desde el celular: necesita el QR vigente y devuelve su página', async () => {
    const now = new Date('2026-12-06T13:00:00Z');
    const kiosk = currentCode(secret, slug, now.getTime()).code;
    const result = await gym.phoneCheckIn(slug, kiosk, anaCode, now);
    assert.equal(result.allowed, true);
    assert.ok(result.portalToken);
    await assert.rejects(gym.phoneCheckIn(slug, 'viejo', anaCode, now), { code: 'CODE_EXPIRED' });
    const restaurant = (await store.getBusiness(restaurantId))!;
    const rKiosk = currentCode(restaurant.kioskSecret, restaurant.slug, now.getTime()).code;
    await assert.rejects(gym.phoneCheckIn(restaurant.slug, rKiosk, anaCode, now), { code: 'NOT_FOUND' }, 'restaurante sin modo gimnasio');
  });

  it('rutinas: crear, asignar por día y verlas en la página del socio', async () => {
    const exercises = gym.cleanExercises([
      { name: 'Sentadilla', sets: '4', reps: '10-12', rest: '90', notes: '' },
      { name: '', sets: '', reps: '', rest: '', notes: '' },
      { name: 'Prensa', sets: '3', reps: '15', rest: '', notes: 'lento' },
    ]);
    assert.equal(exercises.length, 2);
    assert.throws(() => gym.cleanExercises([{ name: 'X', sets: '99', reps: '', rest: '', notes: '' }]), { code: 'INVALID' });
    assert.throws(() => gym.cleanExercises([]), { code: 'INVALID' });
    const legs = await gym.saveRoutine(gymId, null, { name: 'Pierna', exercises });
    const arms = await gym.saveRoutine(gymId, null, { name: 'Brazo', exercises: [{ name: 'Curl', sets: 3, reps: '12', rest: 60, notes: '' }] });
    await gym.assignRoutines(gymId, anaId, { 1: legs, 3: arms, 5: legs });
    const ana = (await gym.getMember(gymId, anaId))!;
    assert.deepEqual(ana.schedule, { 1: legs, 3: arms, 5: legs });
    assert.equal((await gym.listRoutines(gymId)).find((r) => r.id === legs)!.members, 1);

    // Lunes 7 de diciembre de 2026.
    const portal = (await gym.getMemberPortal(ana.portalToken, new Date('2026-12-07T15:00:00Z')))!;
    assert.equal(portal.todayWeekday, 1);
    assert.equal(portal.week[0].routine?.name, 'Pierna');
    assert.equal(portal.week[1].routine, null, 'martes descanso');
    assert.equal(portal.member.accessCode, anaCode);
    assert.equal(await gym.getMemberPortal('no-existe'), null);

    // Otra rutina de otro negocio no se puede asignar.
    await assert.rejects(gym.assignRoutines(gymId, anaId, { 2: '00000000-0000-0000-0000-000000000000' }), { code: 'NOT_FOUND' });
    await gym.deleteRoutine(gymId, arms);
    assert.deepEqual((await gym.getMember(gymId, anaId))!.schedule, { 1: legs, 5: legs });

    // Un enlace nuevo invalida el anterior.
    await gym.rotatePortal(gymId, anaId);
    assert.equal(await gym.getMemberPortal(ana.portalToken), null);
  });

  it('socio retirado no entra; jefes con permiso de gimnasio', async () => {
    const beto = (await gym.getMember(gymId, betoId))!;
    await gym.updateMember(gymId, betoId, { name: 'Beto', accessCode: beto.accessCode, isActive: false });
    await assert.rejects(gym.receptionCheckIn(secret, '1234'), { code: 'MEMBER_CODE' });

    const managerId = await store.createManager(gymId, { name: 'Recepción', password: `clave-${stamp}`, canGym: true }, 'admin-de-prueba');
    assert.equal((await store.getManager(managerId))!.canGym, true);
    await store.setManagerGym(gymId, managerId, false);
    assert.equal((await store.getManager(managerId))!.canGym, false);
    const viewerId = await store.createManager(restaurantId, { name: 'Jefe', password: `otra-${stamp}` }, 'admin-de-prueba');
    assert.equal((await store.getManager(viewerId))!.canGym, false, 'por defecto, solo lectura como siempre');
  });

  it('apagar el modo gimnasio esconde todo sin borrar nada', async () => {
    await gym.setGymMode(gymId, false);
    assert.equal(await gym.receptionBusiness(secret), null);
    await gym.setGymMode(gymId, true);
    assert.equal((await gym.listMembers(gymId)).length, 2);
  });
});
