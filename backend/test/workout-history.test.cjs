const assert = require('node:assert/strict');
const { test } = require('node:test');
const { startTrackingApp } = require('./helpers/tracking-app.cjs');

test('US-016: el caso de uso consulta el historial del alumno de la sesión', async () => {
  const { Workouts } = await import('../dist/workouts/application/workouts.js');
  const calls = [];
  const repository = { history: async (studentId) => { calls.push(studentId); return [{ id: 1 }]; }, progressSets: async () => [] };
  assert.deepEqual(await new Workouts(repository, {}, {}).history(7), [{ id: 1, personalRecords: 0 }]);
  assert.deepEqual(calls, [7]);
});

test('US-016: la presentación toma la identidad de la sesión y oculta fallos internos', async () => {
  const { WorkoutsController } = await import('../dist/workouts/presentation/workouts.controller.js');
  const calls = [];
  const controller = new WorkoutsController({ history: async (id) => { calls.push(id); return []; } });
  assert.deepEqual(await controller.history({ session: { userId: 4 } }), []);
  assert.deepEqual(calls, [4]);
  const failing = new WorkoutsController({ history: async () => { throw new Error('SQL interno'); } });
  await assert.rejects(failing.history({ session: { userId: 4 } }), (error) => error.getStatus() === 500 && !JSON.stringify(error.getResponse()).includes('SQL'));
});

test('US-016: HTTP y MySQL listan solo los entrenamientos cerrados propios, con su detalle y aun con el programa finalizado', { timeout: 60000 }, async (t) => {
  const { db, call, account, link, planning, exercise, workout } = await startTrackingApp(t, 'history');
  const student = await account('student'), other = await account('student'), trainer = await account('trainer'), admin = await account('admin');
  await link(student, trainer);
  const squat = await exercise('Sentadilla'), plank = await exercise('Plancha');
  const finished = await planning(student, { status: 'finished', startDate: '2026-01-01', endDate: '2026-02-28', finishedOn: '2026-03-01' });
  const theirs = await planning(other);

  // Sin entrenamientos: lista vacía.
  let response = await call('me/workouts/history', student.cookie);
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), []);

  const older = await workout(student, finished.program, {
    date: '2026-02-10', startedAt: '2026-02-10T13:00:00.000Z', endedAt: '2026-02-10T14:05:30.000Z', routineId: 1, routineName: 'Día A', comment: 'Dolencia de hombro',
    exercises: [
      { exerciseId: squat, name: 'Sentadilla', setCount: 3, recommendedRepetitions: 8, recommendedWeightKg: 60,
        sets: [{ repetitions: 8, weightKg: 60 }, { repetitions: 7, weightKg: 60 }, { status: 'not_done' }, { repetitions: 5, weightKg: 50 }] },
      { exerciseId: plank, name: 'Plancha', measurementType: 'duration', setCount: 1, recommendedDurationSeconds: 45, sets: [{ durationSeconds: 50 }], comment: 'Me costó' },
    ],
  });
  const newer = await workout(student, finished.program, {
    date: '2026-02-12', startedAt: '2026-02-12T13:00:00.000Z', endedAt: '2026-02-12T13:20:00.000Z', routineId: 2, routineName: 'Día B', routinePosition: 2,
    exercises: [{ exerciseId: squat, name: 'Sentadilla', setCount: 2, sets: [{ repetitions: 10, weightKg: 65 }, { status: 'not_done' }] }],
  });
  // En curso y de otro alumno: no aparecen.
  await workout(student, finished.program, { status: 'in_progress', routineId: 3, exercises: [{ exerciseId: squat, setCount: 1, sets: [{ status: 'pending' }] }] });
  await workout(other, theirs.program, { exercises: [{ exerciseId: squat, setCount: 1, sets: [{ repetitions: 1 }] }] });

  response = await call('me/workouts/history', student.cookie);
  assert.equal(response.status, 200);
  const history = await response.json();
  // Del más reciente al más antiguo, con fecha, rutina, estado, duración y series.
  assert.deepEqual(history.map((entry) => [entry.id, entry.workoutDate, entry.routineName, entry.routinePosition, entry.status]),
    [[newer, '2026-02-12', 'Día B', 2, 'completed'], [older, '2026-02-10', 'Día A', 1, 'completed']]);
  assert.deepEqual(history[1], {
    id: older, programId: finished.program, routineId: 1, routineName: 'Día A', routinePosition: 1, status: 'completed',
    workoutDate: '2026-02-10', startedAt: '2026-02-10T13:00:00.000Z', endedAt: '2026-02-10T14:05:30.000Z', durationSeconds: 3930,
    doneSets: 3, prescribedSets: 4, extraSets: 1, personalRecords: 0, comments: 2,
  });
  // US-008: el general y el de la plancha; el más nuevo no tiene comentarios.
  assert.equal(history[0].comments, 0);
  // PR: 65 kg supera los 60 kg del entrenamiento anterior; el primero no tenía marca previa.
  assert.equal(history[0].personalRecords, 1);
  assert.equal((await (await call(`me/workouts/${newer}`, student.cookie)).json()).exercises[0].previousBestWeightKg, 60);
  assert.deepEqual([history[0].doneSets, history[0].prescribedSets, history[0].extraSets, history[0].durationSeconds], [1, 2, 0, 1200]);

  // El detalle muestra ejercicios, series, repeticiones o duración, pesos y comentario, en solo lectura.
  const detail = await (await call(`me/workouts/${older}`, student.cookie)).json();
  assert.equal(detail.comment, 'Dolencia de hombro'); assert.equal(detail.durationSeconds, 3930);
  assert.deepEqual(detail.exercises[0].sets.map((set) => [set.status, set.repetitions, set.weightKg, set.extra]),
    [['done', 8, 60, false], ['done', 7, 60, false], ['not_done', null, null, false], ['done', 5, 50, true]]);
  assert.equal(detail.exercises[1].sets[0].durationSeconds, 50);
  assert.deepEqual(detail.exercises.map((exercise) => exercise.previousBestWeightKg), [null, null]);
  response = await call(`me/workouts/${older}/comment`, student.cookie, 'PUT', { comment: 'cambio' });
  assert.equal(response.status, 409); assert.equal((await response.json()).code, 'not-in-progress');

  // Permisos: sin sesión 401; entrenador y administrador no usan el historial propio; otro alumno no ve los ajenos.
  assert.equal((await call('me/workouts/history')).status, 401);
  for (const cookie of [trainer.cookie, admin.cookie]) assert.equal((await call('me/workouts/history', cookie)).status, 403);
  assert.equal((await (await call('me/workouts/history', other.cookie)).json()).length, 1);
  assert.equal((await call(`me/workouts/${older}`, other.cookie)).status, 404);

  // La planificación se elimina: el historial se conserva.
  await db.query('UPDATE training_programs SET deleted_at = NOW(3) WHERE plan_id = ?', [finished.plan]);
  await db.query('UPDATE training_plans SET deleted_at = NOW(3) WHERE id = ?', [finished.plan]);
  assert.deepEqual(await (await call('me/workouts/history', student.cookie)).json(), history);
});
