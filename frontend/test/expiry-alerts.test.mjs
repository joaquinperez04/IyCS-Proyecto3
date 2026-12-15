import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expiryAction, expiryLabel, getExpiryAlerts, isExpiryAlert } from '../src/trainers/expiry-alerts.ts';

const alert = {
  kind: 'expired', studentId: 4, firstName: 'Ana', lastName: 'Paz', planId: 2, programId: 3, programName: 'Bloque 1', endDate: '2026-12-12', days: 3,
};

test('US-023: consulta los avisos del entrenador de la sesión y los valida', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json([alert, { ...alert, kind: 'expiring', programId: 5, days: 0 }]));
  assert.equal((await getExpiryAlerts(t.signal)).length, 2);
  assert.equal(mock.mock.calls[0].arguments[0], 'http://127.0.0.1:3000/users/me/alerts');
  assert.equal(mock.mock.calls[0].arguments[1].credentials, 'include');
  for (const value of [{ ...alert, kind: 'other' }, { ...alert, days: 0 }, { ...alert, kind: 'expiring', days: -1 }, { ...alert, endDate: '12/12/2026' }, { ...alert, email: 'x' }]) {
    assert.equal(isExpiryAlert(value), false, JSON.stringify(value));
    t.mock.method(globalThis, 'fetch', async () => Response.json([value]));
    await assert.rejects(getExpiryAlerts(t.signal), /respuesta del servidor no es válida/);
  }
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 403 }));
  await assert.rejects(getExpiryAlerts(t.signal), error => error.status === 403);
});

test('US-023: redacta el aviso según los días y lo que corresponde hacer', () => {
  assert.equal(expiryLabel({ kind: 'expired', days: 1 }), 'Venció hace 1 día');
  assert.equal(expiryLabel({ kind: 'expired', days: 3 }), 'Venció hace 3 días');
  assert.equal(expiryLabel({ kind: 'expiring', days: 0 }), 'Vence hoy');
  assert.equal(expiryLabel({ kind: 'expiring', days: 1 }), 'Vence mañana');
  assert.equal(expiryLabel({ kind: 'expiring', days: 6 }), 'Vence en 6 días');
  assert.match(expiryAction({ kind: 'expired' }), /renovalo o finalizalo/);
  assert.match(expiryAction({ kind: 'expiring' }), /renovación/);
});
