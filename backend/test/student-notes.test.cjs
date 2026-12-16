const assert = require('node:assert/strict');
const { test } = require('node:test');
const { startTrackingApp } = require('./helpers/tracking-app.cjs');

test('US-026: el texto de la nota se recorta y tiene entre 1 y 1000 caracteres', async () => {
  const { validateNoteText, InvalidStudentNoteError } = await import('../dist/plans/domain/student-note.js');
  assert.equal(validateNoteText('  Dolor de rodilla  '), 'Dolor de rodilla');
  assert.equal(validateNoteText('💪'.repeat(1000)).length, 2000);
  for (const text of ['', '   ', 'a'.repeat(1001)]) assert.throws(() => validateNoteText(text), InvalidStudentNoteError);
});

test('US-026: el controlador solo acepta text y oculta fallos internos', async () => {
  const { StudentNotesController } = await import('../dist/plans/presentation/student-notes.controller.js');
  const { PlanAccessError } = await import('../dist/plans/application/training-plans.js');
  const calls = [], req = { session: { userId: 7 } };
  const controller = new StudentNotesController({ create: async (...args) => { calls.push(args); return {}; } });
  for (const body of [null, [], {}, { text: 1 }, { text: 'a', trainerId: 1 }]) assert.throws(() => controller.create('3', body, req), (error) => error.getStatus() === 400);
  assert.throws(() => controller.create('x', { text: 'a' }, req), (error) => error.getStatus() === 400);
  await controller.create('3', { text: 'Hola' }, req);
  assert.deepEqual(calls, [[7, 3, 'Hola']]);
  await assert.rejects(new StudentNotesController({ list: async () => { throw new PlanAccessError(); } }).list('3', req), (error) => error.getStatus() === 403);
  await assert.rejects(new StudentNotesController({ list: async () => { throw new Error('SQL'); } }).list('3', req),
    (error) => error.getStatus() === 500 && !JSON.stringify(error.getResponse()).includes('SQL'));
});

test('US-026: HTTP y MySQL guardan notas privadas del par entrenador-alumno', { timeout: 60000 }, async (t) => {
  const { db, call, account, link } = await startTrackingApp(t, 'notes');
  const trainer = await account('trainer'), other = await account('trainer'), student = await account('student', 'Ana');
  await link(student, trainer);
  const path = `students/${student.id}/notes`;

  let response = await call(path, trainer.cookie, 'POST', { text: '  Lesión de hombro  ' });
  assert.equal(response.status, 201);
  const first = await response.json();
  assert.equal(first.text, 'Lesión de hombro'); assert.equal(first.updatedAt, null);
  const second = await (await call(path, trainer.cookie, 'POST', { text: 'Quiere bajar de peso' })).json();
  assert.equal((await call(path, trainer.cookie, 'POST', { text: ' ' })).status, 400);

  // La más nueva primero; guardar sin cambios no la marca como editada.
  assert.deepEqual((await (await call(path, trainer.cookie)).json()).map((note) => note.id), [second.id, first.id]);
  assert.equal((await (await call(`${path}/${first.id}`, trainer.cookie, 'PUT', { text: 'Lesión de hombro' })).json()).updatedAt, null);
  const edited = await (await call(`${path}/${first.id}`, trainer.cookie, 'PUT', { text: 'Lesión de hombro derecho' })).json();
  assert.equal(edited.text, 'Lesión de hombro derecho'); assert.ok(edited.updatedAt);

  // Otro entrenador, el alumno y quien no inició sesión no acceden.
  assert.equal((await call(path, other.cookie)).status, 403);
  assert.equal((await call(`${path}/${first.id}`, other.cookie, 'DELETE')).status, 403);
  assert.equal((await call(path, student.cookie)).status, 403);
  assert.equal((await call(path)).status, 401);

  assert.equal((await call(`${path}/${second.id}`, trainer.cookie, 'DELETE')).status, 204);
  assert.equal((await call(`${path}/${second.id}`, trainer.cookie, 'DELETE')).status, 404);
  assert.equal((await call(`${path}/${second.id}`, trainer.cookie, 'PUT', { text: 'x' })).status, 404);

  // Al desvincularse las notas se conservan pero no se acceden; con otro entrenador tampoco se ven.
  await db.query('DELETE FROM trainer_assignments WHERE student_id = ?', [student.id]);
  assert.equal((await call(path, trainer.cookie)).status, 403);
  await link(student, other);
  assert.deepEqual(await (await call(path, other.cookie)).json(), []);
  await db.query('DELETE FROM trainer_assignments WHERE student_id = ?', [student.id]);
  await link(student, trainer);
  assert.deepEqual((await (await call(path, trainer.cookie)).json()).map((note) => note.text), ['Lesión de hombro derecho']);
});
