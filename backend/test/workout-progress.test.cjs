const assert = require('node:assert/strict');
const { test } = require('node:test');
const { startTrackingApp } = require('./helpers/tracking-app.cjs');

const set = (data) => ({
  workoutId: 1, workoutDate: '2026-12-01', startedAt: '2026-12-01T15:00:00.000Z', exerciseId: 10, exerciseName: 'Sentadilla',
  measurementType: 'repetitions', repetitions: null, durationSeconds: null, weightKg: null, ...data,
});

test('US-017: el 1RM estimado usa Epley y con 1 repetición es el peso levantado', async () => {
  const { estimateOneRepMax } = await import('../dist/workouts/domain/workout-progress.js');
  assert.equal(estimateOneRepMax(1, 100), 100);
  assert.equal(estimateOneRepMax(10, 60), 80);
  assert.equal(estimateOneRepMax(8, 62.5), 79.17);
  for (const [repetitions, weight] of [[null, 60], [0, 60], [8, null], [8, 0]]) assert.equal(estimateOneRepMax(repetitions, weight), null);
});

test('US-017: agrupa las series realizadas por ejercicio y entrenamiento, con marcas y volumen', async () => {
  const { buildProgress } = await import('../dist/workouts/domain/workout-progress.js');
  const progress = buildProgress([
    // Entrenamiento más reciente primero: el orden de entrada no importa.
    set({ workoutId: 2, workoutDate: '2026-12-03', startedAt: '2026-12-03T15:00:00.000Z', exerciseName: 'Sentadilla trasera', repetitions: 5, weightKg: 70 }),
    set({ workoutId: 2, workoutDate: '2026-12-03', startedAt: '2026-12-03T15:00:00.000Z', exerciseName: 'Sentadilla trasera', repetitions: 1, weightKg: 85 }),
    set({ repetitions: 10, weightKg: 60 }), set({ repetitions: 8, weightKg: 60 }),
    set({ exerciseId: 20, exerciseName: 'Plancha', measurementType: 'duration', durationSeconds: 40 }),
    set({ exerciseId: 20, exerciseName: 'Plancha', measurementType: 'duration', durationSeconds: 55 }),
    set({ exerciseId: 30, exerciseName: 'Dominadas', repetitions: 6 }),
  ]);
  // Por nombre: el de la sentadilla es el del entrenamiento más reciente.
  assert.deepEqual(progress.map((entry) => entry.exerciseName), ['Dominadas', 'Plancha', 'Sentadilla trasera']);
  const [pullUps, plank, squat] = progress;
  assert.deepEqual(squat.sessions, [
    { workoutId: 1, workoutDate: '2026-12-01', sets: 2, repetitions: 18, maxWeightKg: 60, estimatedOneRepMaxKg: 80, volumeKg: 1080, maxDurationSeconds: null },
    { workoutId: 2, workoutDate: '2026-12-03', sets: 2, repetitions: 6, maxWeightKg: 85, estimatedOneRepMaxKg: 85, volumeKg: 435, maxDurationSeconds: null },
  ]);
  assert.deepEqual([squat.bestWeightKg, squat.bestEstimatedOneRepMaxKg, squat.bestVolumeKg, squat.bestDurationSeconds], [85, 85, 1080, null]);
  assert.deepEqual([plank.measurementType, plank.bestDurationSeconds, plank.bestWeightKg, plank.bestVolumeKg], ['duration', 55, null, 0]);
  // Sin peso no hay 1RM ni volumen, pero sí repeticiones.
  assert.deepEqual([pullUps.sessions[0].repetitions, pullUps.bestEstimatedOneRepMaxKg, pullUps.bestVolumeKg], [6, null, 0]);
  assert.deepEqual(buildProgress([]), []);
});

test('US-017: el caso de uso y la presentación usan al alumno de la sesión', async () => {
  const { Workouts } = await import('../dist/workouts/application/workouts.js');
  const { WorkoutsController } = await import('../dist/workouts/presentation/workouts.controller.js');
  const calls = [];
  const workouts = new Workouts({ progressSets: async (id) => { calls.push(id); return [set({ repetitions: 1, weightKg: 50 })]; } }, {}, {});
  const result = await new WorkoutsController(workouts).progress({ session: { userId: 3 } });
  assert.deepEqual(calls, [3]); assert.equal(result[0].bestEstimatedOneRepMaxKg, 50);
  const failing = new WorkoutsController({ progress: async () => { throw new Error('SQL interno'); } });
  await assert.rejects(failing.progress({ session: { userId: 3 } }), (error) => error.getStatus() === 500);
});

test('US-017: HTTP y MySQL calculan el progreso con las series realizadas de entrenamientos cerrados', { timeout: 60000 }, async (t) => {
  const { call, account, planning, exercise, workout } = await startTrackingApp(t, 'progress');
  const student = await account('student'), other = await account('student'), trainer = await account('trainer');
  const squat = await exercise('Sentadilla'), plank = await exercise('Plancha');
  const { program } = await planning(student), theirs = await planning(other);

  assert.deepEqual(await (await call('me/workouts/progress', student.cookie)).json(), []);

  const first = await workout(student, program, {
    date: '2026-12-01', startedAt: '2026-12-01T15:00:00.000Z',
    exercises: [
      { exerciseId: squat, name: 'Sentadilla', setCount: 2, sets: [{ repetitions: 10, weightKg: 60 }, { repetitions: 8, weightKg: 62.5 }, { repetitions: 3, weightKg: 70 }] },
      { exerciseId: plank, name: 'Plancha', measurementType: 'duration', setCount: 2, sets: [{ durationSeconds: 45 }, { status: 'not_done' }] },
    ],
  });
  const second = await workout(student, program, {
    date: '2026-12-03', startedAt: '2026-12-03T15:00:00.000Z',
    exercises: [{ exerciseId: squat, name: 'Sentadilla', setCount: 2, sets: [{ repetitions: 1, weightKg: 90 }, { status: 'not_done' }] }],
  });
  // En curso y ajeno: no cuentan.
  await workout(student, program, { status: 'in_progress', exercises: [{ exerciseId: squat, setCount: 1, sets: [{ repetitions: 1, weightKg: 200 }] }] });
  await workout(other, theirs.program, { exercises: [{ exerciseId: squat, setCount: 1, sets: [{ repetitions: 1, weightKg: 300 }] }] });

  const response = await call('me/workouts/progress', student.cookie);
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
  const [plankProgress, squatProgress] = await response.json();
  assert.deepEqual(plankProgress, {
    exerciseId: plank, exerciseName: 'Plancha', measurementType: 'duration', bestWeightKg: null, bestEstimatedOneRepMaxKg: null,
    bestVolumeKg: 0, bestDurationSeconds: 45,
    sessions: [{ workoutId: first, workoutDate: '2026-12-01', sets: 1, repetitions: 0, maxWeightKg: null, estimatedOneRepMaxKg: null, volumeKg: 0, maxDurationSeconds: 45 }],
  });
  // La serie adicional también es peso levantado: entra en marcas y volumen.
  assert.deepEqual(squatProgress.sessions.map((session) => [session.workoutId, session.sets, session.maxWeightKg, session.estimatedOneRepMaxKg, session.volumeKg]),
    [[first, 3, 70, 80, 1310], [second, 1, 90, 90, 90]]);
  assert.deepEqual([squatProgress.bestWeightKg, squatProgress.bestEstimatedOneRepMaxKg, squatProgress.bestVolumeKg], [90, 90, 1310]);

  assert.equal((await call('me/workouts/progress')).status, 401);
  assert.equal((await call('me/workouts/progress', trainer.cookie)).status, 403);
});

test('PR: superar el mayor peso anterior del ejercicio; la primera vez y las repeticiones no cuentan', async () => {
  const { personalRecordCounts } = await import('../dist/workouts/domain/workout-progress.js');
  const set = (workoutId, day, exerciseId, weightKg, repetitions = 5) => ({ workoutId, workoutDate: `2026-12-0${day}`, startedAt: `2026-12-0${day}T15:00:00.000Z`,
    exerciseId, exerciseName: 'E' + exerciseId, measurementType: 'repetitions', repetitions, durationSeconds: null, weightKg });
  const counts = personalRecordCounts([
    // Desordenadas a propósito: se ordenan por inicio.
    set(3, 3, 1, 62.5), set(3, 3, 2, 40), set(3, 3, 1, 50, 12),
    set(1, 1, 1, 60), set(1, 1, 2, 40), set(1, 1, 3, null),
    set(2, 2, 1, 60, 10), set(2, 2, 2, 42.5), set(2, 2, 3, 10),
    set(4, 4, 1, 62.5), set(4, 4, 3, 12.5), set(4, 4, 2, 45),
  ]);
  // 1: primera vez de todo. 2: igualar no es PR (60), subir sí (42,5); el 3 es su primera vez con peso. 3: 62,5 supera 60.
  // 4: igualar 62,5 no; 12,5 supera 10 y 45 supera 42,5.
  assert.deepEqual(Object.fromEntries(counts), { 2: 1, 3: 1, 4: 2 });
});
