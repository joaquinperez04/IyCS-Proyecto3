const assert = require('node:assert/strict');
const { test } = require('node:test');
const { startTrackingApp } = require('./helpers/tracking-app.cjs');

const student = (studentId, programStart, lastWorkoutDate) => ({ studentId, firstName: 'A' + studentId, lastName: 'B', programStart, lastWorkoutDate });

test('US-024: sin programa vigente o 7 días sin entrenar desde el último entrenamiento o el inicio del programa', async () => {
  const { buildFollowUp } = await import('../dist/notifications/domain/follow-up.js');
  const today = '2026-12-15';
  const result = buildFollowUp(2, [
    student(1, null, '2026-12-14'),            // Sin programa: solo ese aviso, aunque entrene.
    student(2, '2026-11-01', '2026-12-08'),    // 7 días: inactivo.
    student(3, '2026-11-01', '2026-12-09'),    // 6 días: no.
    student(4, '2026-12-12', null),            // Programa recién empezado y sin entrenar: todavía no.
    student(5, '2026-11-20', null),            // Nunca entrenó desde que empezó el programa.
    student(6, '2026-12-10', '2026-11-01'),    // Último entrenamiento viejo, pero el programa empezó hace 5 días: no.
  ], today);
  assert.equal(result.pendingRequests, 2);
  assert.deepEqual(result.withoutProgram, [{ studentId: 1, firstName: 'A1', lastName: 'B' }]);
  assert.deepEqual(result.inactive.map((entry) => [entry.studentId, entry.days, entry.lastWorkoutDate]), [[5, 25, null], [2, 7, '2026-12-08']]);
});

test('US-024: el caso de uso consulta con la fecha del gimnasio y la presentación oculta fallos internos', async () => {
  const { FollowUpAlerts } = await import('../dist/notifications/application/follow-up-alerts.js');
  const { AlertsController } = await import('../dist/notifications/presentation/alerts.controller.js');
  const calls = [];
  const alerts = new FollowUpAlerts({ findForTrainer: async (...args) => { calls.push(args); return { pendingRequests: 0, students: [] }; } }, { today: () => '2026-12-15' });
  assert.deepEqual(await new AlertsController({}, alerts).followUpAlerts({ session: { userId: 9 } }), { pendingRequests: 0, withoutProgram: [], inactive: [] });
  assert.deepEqual(calls, [[9, '2026-12-15']]);
  await assert.rejects(new AlertsController({}, { get: async () => { throw new Error('SQL'); } }).followUpAlerts({ session: { userId: 9 } }),
    (error) => error.getStatus() === 500 && !JSON.stringify(error.getResponse()).includes('SQL'));
});

test('US-024: HTTP y MySQL avisan solo sobre los alumnos vinculados al entrenador', { timeout: 60000 }, async (t) => {
  const { db, today, call, account, link, planning, workout } = await startTrackingApp(t, 'followup');
  const { addDays } = await import('../dist/shared/clock.js');
  const trainer = await account('trainer'), other = await account('trainer');
  const ana = await account('student', 'Ana'), bruno = await account('student', 'Bruno', undefined, { login: false });
  const carla = await account('student', 'Carla', undefined, { login: false }), dario = await account('student', 'Darío', undefined, { login: false });
  const eva = await account('student', 'Eva', undefined, { login: false }), pedido = await account('student', 'Pedido', undefined, { login: false });
  for (const entry of [ana, bruno, carla, eva]) await link(entry, trainer);
  await link(dario, other);
  // Ana entrena seguido; Bruno no entrena hace 10 días; Carla no tiene plan; Eva tiene un programa inactivo cuya fecha ya llegó.
  const anaPlan = await planning(ana, { startDate: addDays(today, -30) });
  await workout(ana, anaPlan.program, { date: addDays(today, -2) });
  const brunoPlan = await planning(bruno, { startDate: addDays(today, -30) });
  await workout(bruno, brunoPlan.program, { date: addDays(today, -10) });
  await planning(eva, { status: 'inactive', startDate: addDays(today, -1) });
  await planning(dario, { startDate: addDays(today, -30) });
  await db.query("INSERT INTO trainer_requests (student_id, trainer_id, status) VALUES (?, ?, 'pending')", [pedido.id, trainer.id]);

  const response = await call('me/alerts/follow-up', trainer.cookie);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    pendingRequests: 1,
    withoutProgram: [{ studentId: carla.id, firstName: 'Carla', lastName: 'Seguimiento' }],
    inactive: [{ studentId: bruno.id, firstName: 'Bruno', lastName: 'Seguimiento', lastWorkoutDate: addDays(today, -10), days: 10 }],
  });

  // «Mis alumnos» muestra el fin del programa activo y el último entrenamiento de cada alumno.
  const students = await (await call('students', trainer.cookie)).json();
  const byId = (entry) => students.find((student) => student.id === entry.id);
  assert.deepEqual([byId(bruno).activeProgramEnd, byId(bruno).lastWorkoutDate], ['2097-12-31', addDays(today, -10)]);
  assert.deepEqual([byId(carla).activeProgramEnd, byId(carla).lastWorkoutDate], [null, null]);
  assert.deepEqual([byId(eva).activeProgramEnd, byId(eva).lastWorkoutDate], [null, null]);

  assert.equal((await call('me/alerts/follow-up', ana.cookie)).status, 403);
  assert.equal((await call('me/alerts/follow-up')).status, 401);
});
