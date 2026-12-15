const assert = require('node:assert/strict');
const { test } = require('node:test');
const { startTrackingApp } = require('./helpers/tracking-app.cjs');

function tracking(StudentTracking, { trainerId = 9, workout = { id: 5, status: 'completed' } } = {}) {
  const calls = [];
  const workouts = {
    history: async (studentId) => { calls.push(['history', studentId]); return [{ id: 5 }]; },
    find: async (studentId, id) => { calls.push(['find', studentId, id]); return workout; },
    progressSets: async (studentId) => { calls.push(['progressSets', studentId]); return []; },
  };
  const assignments = { findAssignment: async (studentId) => trainerId === null ? null : { studentId, trainerId } };
  return { service: new StudentTracking(workouts, assignments), calls };
}

test('US-008: el entrenador vinculado consulta entrenamientos, detalle cerrado y progreso del alumno', async () => {
  const { StudentTracking } = await import('../dist/workouts/application/student-tracking.js');
  const { service, calls } = tracking(StudentTracking);
  assert.deepEqual(await service.history(9, 4), [{ id: 5, personalRecords: 0 }]);
  assert.deepEqual(await service.get(9, 4, 5), { id: 5, status: 'completed' });
  assert.deepEqual(await service.progress(9, 4), []);
  assert.deepEqual(calls, [['history', 4], ['progressSets', 4], ['find', 4, 5], ['progressSets', 4]]);
});

test('US-008: sin vínculo no hay acceso, y el entrenamiento en curso no se muestra', async () => {
  const { StudentTracking, TrackingAccessError } = await import('../dist/workouts/application/student-tracking.js');
  const { WorkoutNotFoundError } = await import('../dist/workouts/domain/workout.js');
  for (const trainerId of [null, 8]) {
    const { service, calls } = tracking(StudentTracking, { trainerId });
    for (const action of [() => service.history(9, 4), () => service.get(9, 4, 5), () => service.progress(9, 4)]) {
      await assert.rejects(action(), TrackingAccessError);
    }
    assert.deepEqual(calls, []);
  }
  for (const workout of [null, { id: 5, status: 'in_progress' }]) {
    await assert.rejects(tracking(StudentTracking, { workout }).service.get(9, 4, 5), WorkoutNotFoundError);
  }
});

test('US-008: la presentación toma al entrenador de la sesión y traduce los errores', async () => {
  const { StudentWorkoutsController } = await import('../dist/workouts/presentation/student-workouts.controller.js');
  const { TrackingAccessError } = await import('../dist/workouts/application/student-tracking.js');
  const { WorkoutNotFoundError } = await import('../dist/workouts/domain/workout.js');
  const calls = [];
  const controller = new StudentWorkoutsController({
    history: async (...args) => { calls.push(args); return []; },
    progress: async (...args) => { calls.push(args); return []; },
    get: async (...args) => { calls.push(args); return {}; },
  });
  const request = { session: { userId: 9 } };
  await controller.history('4', request); await controller.progress('4', request); await controller.get('4', '5', request);
  assert.deepEqual(calls, [[9, 4], [9, 4], [9, 4, 5]]);
  assert.throws(() => controller.history('x', request), (error) => error.getStatus() === 400);
  for (const [error, status] of [[new TrackingAccessError(), 403], [new WorkoutNotFoundError(), 404], [new Error('SQL'), 500]]) {
    const failing = new StudentWorkoutsController({ history: async () => { throw error; } });
    await assert.rejects(failing.history('4', request), (thrown) => thrown.getStatus() === status && !JSON.stringify(thrown.getResponse()).includes('SQL'));
  }
});

test('US-008: HTTP y MySQL restringen el seguimiento al entrenador vinculado', { timeout: 60000 }, async (t) => {
  const { db, call, account, link, planning, exercise, workout } = await startTrackingApp(t, 'tracking');
  const student = await account('student'), trainer = await account('trainer'), stranger = await account('trainer'), admin = await account('admin');
  await link(student, trainer);
  const squat = await exercise('Sentadilla');
  const { program } = await planning(student);
  const closed = await workout(student, program, {
    date: '2026-12-01', startedAt: '2026-12-01T15:00:00.000Z', comment: 'Bien',
    exercises: [{ exerciseId: squat, name: 'Sentadilla', setCount: 1, sets: [{ repetitions: 5, weightKg: 80 }] }],
  });
  const running = await workout(student, program, { status: 'in_progress', routineId: 2, exercises: [{ exerciseId: squat, setCount: 1, sets: [{ status: 'pending' }] }] });
  const base = `students/${student.id}/workouts`;

  let response = await call(base, trainer.cookie);
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual((await response.json()).map((entry) => [entry.id, entry.status, entry.doneSets]), [[closed, 'completed', 1]]);
  response = await call(`${base}/${closed}`, trainer.cookie);
  assert.equal(response.status, 200);
  const detail = await response.json();
  assert.equal(detail.comment, 'Bien'); assert.equal(detail.exercises[0].sets[0].weightKg, 80);
  assert.equal((await call(`${base}/${running}`, trainer.cookie)).status, 404);
  const progress = await (await call(`${base}/progress`, trainer.cookie)).json();
  assert.deepEqual([progress[0].exerciseId, progress[0].bestWeightKg, progress[0].bestEstimatedOneRepMaxKg], [squat, 80, 93.33]);

  // Otro entrenador, alumno, administrador y sin sesión no acceden.
  for (const path of [base, `${base}/${closed}`, `${base}/progress`]) {
    assert.equal((await call(path, stranger.cookie)).status, 403, path);
    assert.equal((await call(path, student.cookie)).status, 403, path);
    assert.equal((await call(path, admin.cookie)).status, 403, path);
    assert.equal((await call(path)).status, 401, path);
  }
  assert.equal((await call(`students/abc/workouts`, trainer.cookie)).status, 400);

  // Al desvincularse, el entrenador pierde el acceso.
  await db.query('DELETE FROM trainer_assignments WHERE student_id = ?', [student.id]);
  assert.equal((await call(base, trainer.cookie)).status, 403);
});
