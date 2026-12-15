const assert = require('node:assert/strict');
const { test } = require('node:test');
const { startTrackingApp } = require('./helpers/tracking-app.cjs');

const program = (data) => ({ studentId: 1, firstName: 'Ana', lastName: 'Paz', planId: 2, programId: 3, programName: 'Bloque', endDate: '2026-12-15', ...data });

test('US-023: cada estrategia decide su aviso de vencimiento', async () => {
  const { ExpiredProgramRule, ExpiringSoonRule } = await import('../dist/notifications/domain/expiry-alert.js');
  const expired = new ExpiredProgramRule(), soon = new ExpiringSoonRule(7);
  assert.deepEqual(expired.evaluate(program({ endDate: '2026-12-10' }), '2026-12-15'), { kind: 'expired', ...program({ endDate: '2026-12-10' }), days: 5 });
  assert.equal(expired.evaluate(program({ endDate: '2026-12-15' }), '2026-12-15'), null);
  assert.equal(soon.evaluate(program({ endDate: '2026-12-15' }), '2026-12-15').days, 0);
  assert.equal(soon.evaluate(program({ endDate: '2026-12-22' }), '2026-12-15').days, 7);
  assert.equal(soon.evaluate(program({ endDate: '2026-12-23' }), '2026-12-15'), null);
  assert.equal(soon.evaluate(program({ endDate: '2026-12-14' }), '2026-12-15'), null);
});

test('US-023: el caso de uso aplica la primera regla que corresponde y ordena por urgencia', async () => {
  const { ExpiryAlerts } = await import('../dist/notifications/application/expiry-alerts.js');
  const { ExpiredProgramRule, ExpiringSoonRule, ExpiryRule } = await import('../dist/notifications/domain/expiry-alert.js');
  const programs = [
    program({ programId: 1, endDate: '2026-12-20' }), program({ programId: 2, endDate: '2026-12-01' }), program({ programId: 3, endDate: '2027-03-01' }),
    program({ programId: 4, endDate: '2026-12-14' }), program({ programId: 5, endDate: '2026-12-16' }),
  ];
  const calls = [];
  const repository = { findForTrainer: async (id) => { calls.push(id); return programs; } };
  const clock = { today: () => '2026-12-15' };
  const alerts = await new ExpiryAlerts(repository, [new ExpiredProgramRule(), new ExpiringSoonRule(7)], clock).list(9);
  assert.deepEqual(calls, [9]);
  assert.deepEqual(alerts.map((entry) => [entry.programId, entry.kind, entry.days]), [[2, 'expired', 14], [4, 'expired', 1], [5, 'expiring', 1], [1, 'expiring', 5]]);

  // Abierto/cerrado: una regla nueva se suma sin cambiar el caso de uso.
  class LongProgramRule extends ExpiryRule {
    evaluate(entry, today) { return entry.endDate > '2027-01-01' ? { kind: 'expiring', ...entry, days: 99 } : null; }
  }
  const extended = await new ExpiryAlerts(repository, [new LongProgramRule()], clock).list(9);
  assert.deepEqual(extended.map((entry) => entry.programId), [3]);
  assert.deepEqual(await new ExpiryAlerts(repository, [], clock).list(9), []);
});

test('US-023: la presentación usa al entrenador de la sesión y oculta fallos internos', async () => {
  const { AlertsController } = await import('../dist/notifications/presentation/alerts.controller.js');
  const calls = [];
  assert.deepEqual(await new AlertsController({ list: async (id) => { calls.push(id); return []; } }).list({ session: { userId: 9 } }), []);
  assert.deepEqual(calls, [9]);
  await assert.rejects(new AlertsController({ list: async () => { throw new Error('SQL'); } }).list({ session: { userId: 9 } }),
    (error) => error.getStatus() === 500 && !JSON.stringify(error.getResponse()).includes('SQL'));
});

test('US-023: HTTP y MySQL avisan al entrenador vinculado por programas activos vencidos o por vencer', { timeout: 60000 }, async (t) => {
  const { db, today, call, account, link, planning } = await startTrackingApp(t, 'alerts');
  const { addDays } = await import('../dist/shared/clock.js');
  const trainer = await account('trainer'), other = await account('trainer');
  const ana = await account('student', 'Ana'), bruno = await account('student', 'Bruno', undefined, { login: false });
  const carla = await account('student', 'Carla', undefined, { login: false }), dario = await account('student', 'Darío', undefined, { login: false });
  for (const student of [ana, bruno, carla]) await link(student, trainer);
  await link(dario, other);
  const expired = await planning(ana, { name: 'Vencido', startDate: addDays(today, -60), endDate: addDays(today, -3) });
  const soon = await planning(bruno, { name: 'Por vencer', startDate: addDays(today, -20), endDate: addDays(today, 2) });
  await planning(carla, { name: 'Lejano', startDate: addDays(today, -5), endDate: addDays(today, 60) });
  await planning(dario, { name: 'Ajeno', startDate: addDays(today, -60), endDate: addDays(today, -1) });

  let response = await call('me/alerts', trainer.cookie);
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), [
    { kind: 'expired', studentId: ana.id, firstName: 'Ana', lastName: 'Seguimiento', planId: expired.plan, programId: expired.program, programName: 'Vencido', endDate: addDays(today, -3), days: 3 },
    { kind: 'expiring', studentId: bruno.id, firstName: 'Bruno', lastName: 'Seguimiento', planId: soon.plan, programId: soon.program, programName: 'Por vencer', endDate: addDays(today, 2), days: 2 },
  ]);

  // Al finalizar el programa, o si el alumno se desvincula, el aviso desaparece.
  await db.query("UPDATE training_programs SET status = 'finished', finished_at = NOW(3), finished_on = ? WHERE id = ?", [today, expired.program]);
  await db.query('DELETE FROM trainer_assignments WHERE student_id = ?', [bruno.id]);
  assert.deepEqual(await (await call('me/alerts', trainer.cookie)).json(), []);

  assert.equal((await call('me/alerts', ana.cookie)).status, 403);
  assert.equal((await call('me/alerts')).status, 401);
});
