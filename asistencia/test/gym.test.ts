import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  accountStatement,
  canEnter,
  daysBetween,
  formatCop,
  membershipState,
  parseCop,
  planEndDate,
  renewalStart,
  weekdayOf,
  whatsappNumber,
  type MembershipLike,
} from '../lib/gym';

const m = (id: string, startsOn: string, endsOn: string, visits: number | null = null, used = 0): MembershipLike => ({
  id,
  planName: `Plan ${id}`,
  startsOn,
  endsOn,
  visits,
  used,
});

describe('membresías del gimnasio', () => {
  it('sin membresías: sin plan', () => {
    const state = membershipState([], '2026-12-02');
    assert.equal(state.status, 'none');
    assert.equal(canEnter(state.status), false);
  });

  it('al día, por vencer, vence hoy y vencida', () => {
    const monthly = [m('a', '2026-12-01', '2026-12-30')];
    assert.equal(membershipState(monthly, '2026-12-02').status, 'ok');
    assert.equal(membershipState(monthly, '2026-12-02').daysLeft, 28);
    assert.equal(membershipState(monthly, '2026-12-25').status, 'expiring', '5 días');
    assert.equal(membershipState(monthly, '2026-12-24').status, 'ok', '6 días');
    const lastDay = membershipState(monthly, '2026-12-30');
    assert.equal(lastDay.status, 'expiring');
    assert.equal(lastDay.daysLeft, 0);
    assert.ok(canEnter(lastDay.status), 'el último día todavía entra');
    const expired = membershipState(monthly, '2026-12-31');
    assert.equal(expired.status, 'expired');
    assert.equal(expired.daysLeft, -1);
    assert.equal(expired.until, '2026-12-30');
    assert.equal(canEnter(expired.status), false);
  });

  it('si renovó antes de vencer, cuenta hasta el final de la renovación', () => {
    const list = [m('a', '2026-12-01', '2026-12-30'), m('b', '2026-12-31', '2027-01-29')];
    const state = membershipState(list, '2026-12-28');
    assert.equal(state.status, 'ok');
    assert.equal(state.until, '2027-01-29');
    assert.equal(state.currentId, 'a', 'gasta primero la que vence antes');
    assert.equal(membershipState(list, '2026-12-31').currentId, 'b');
  });

  it('plan por días: cuenta entradas y vence al gastarlas', () => {
    assert.equal(membershipState([m('a', '2026-12-01', '2026-12-30', 12, 3)], '2026-12-02').visitsLeft, 9);
    assert.equal(membershipState([m('a', '2026-12-01', '2026-12-30', 12, 10)], '2026-12-02').status, 'expiring', 'quedan 2');
    const spent = membershipState([m('a', '2026-12-01', '2026-12-30', 12, 12)], '2026-12-02');
    assert.equal(spent.status, 'expired');
    assert.equal(spent.noVisits, true);
    assert.equal(spent.visitsLeft, 0);
  });

  it('pagó una que empieza después: pendiente', () => {
    const state = membershipState([m('a', '2026-12-10', '2027-01-08')], '2026-12-02');
    assert.equal(state.status, 'pending');
    assert.equal(state.startsOn, '2026-12-10');
    assert.equal(canEnter(state.status), false);
  });

  it('fechas de plan y renovación', () => {
    assert.equal(planEndDate('2026-12-01', 30), '2026-12-30');
    assert.equal(planEndDate('2026-12-01', 1), '2026-12-01', 'pase de un día');
    assert.equal(renewalStart([], '2026-12-02'), '2026-12-02');
    assert.equal(renewalStart([{ endsOn: '2026-12-10' }], '2026-12-02'), '2026-12-11', 'renueva antes de vencer');
    assert.equal(renewalStart([{ endsOn: '2026-11-10' }], '2026-12-02'), '2026-12-02', 'ya vencida: desde hoy');
    assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1);
    assert.equal(weekdayOf('2026-12-07'), 1, 'lunes');
    assert.equal(weekdayOf('2026-12-06'), 7, 'domingo');
  });
});

describe('estado de cuenta y plata', () => {
  it('cargos y pagos con saldo', () => {
    const result = accountStatement(
      [
        { id: 'c1', day: '2026-11-01', amount: 120_000, label: 'Mensual' },
        { id: 'c2', day: '2026-12-01', amount: 120_000, label: 'Mensual' },
      ],
      [
        { id: 'p1', day: '2026-11-01', amount: 120_000, method: 'cash' },
        { id: 'p2', day: '2026-12-01', amount: 50_000, method: 'nequi' },
      ],
    );
    assert.deepEqual(
      result.entries.map((e) => [e.id, e.balance]),
      [
        ['c1', 120_000],
        ['p1', 0],
        ['c2', 120_000],
        ['p2', 70_000],
      ],
    );
    assert.equal(result.balance, 70_000);
    assert.equal(result.charged, 240_000);
    assert.equal(result.paid, 170_000);
  });

  it('pesos en formato colombiano', () => {
    assert.equal(formatCop(120000), '$ 120.000');
    assert.equal(formatCop(0), '$ 0');
    assert.equal(formatCop(-5000), '−$ 5.000');
    assert.equal(parseCop('120.000'), 120000);
    assert.equal(parseCop('$ 1,200,000'), 1200000);
    assert.equal(parseCop('abc'), null);
    assert.equal(parseCop(''), null);
  });

  it('celular para WhatsApp', () => {
    assert.equal(whatsappNumber('300 123 4567'), '573001234567');
    assert.equal(whatsappNumber('+57 300 123 4567'), '573001234567');
    assert.equal(whatsappNumber('6051234'), null);
    assert.equal(whatsappNumber(null), null);
  });
});
