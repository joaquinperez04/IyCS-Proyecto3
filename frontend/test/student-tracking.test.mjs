import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getStudentProgress, getStudentWorkout, getStudentWorkouts } from '../src/trainers/student-tracking.ts';
import { parseTrainerRoute, trainerHref } from '../src/trainers/trainer-navigation.ts';

const summary = {
  id: 30, programId: 4, routineId: 5, routineName: 'Día A', routinePosition: 1, status: 'completed', workoutDate: '2026-12-14',
  startedAt: '2026-12-14T15:00:00.000Z', endedAt: '2026-12-14T16:00:00.000Z', durationSeconds: 3600, doneSets: 1, prescribedSets: 1, extraSets: 0, personalRecords: 0, comments: 0,
};
const workout = {
  id: 30, programId: 4, routineId: 5, routineName: 'Día A', routineDescription: null, routinePosition: 1, status: 'completed',
  workoutDate: '2026-12-14', startedAt: '2026-12-14T15:00:00.000Z', endedAt: '2026-12-14T16:00:00.000Z', durationSeconds: 3600, comment: null,
  exercises: [{
    id: 1, position: 1, exerciseId: 10, exerciseName: 'Sentadilla', target: 'quads', equipment: 'barbell', instructions: 'Instrucciones', previousBestWeightKg: null, measurementType: 'repetitions', setCount: 1, recommendedRepetitions: 8,
    recommendedDurationSeconds: null, recommendedWeightKg: 60, restSeconds: null, recommendedRir: null, comment: null,
    sets: [{ id: 1, setNumber: 1, extra: false, status: 'done', repetitions: 8, durationSeconds: null, weightKg: 60 }],
  }],
};
const progress = {
  exerciseId: 10, exerciseName: 'Sentadilla', measurementType: 'repetitions', bestWeightKg: 60, bestEstimatedOneRepMaxKg: 76, bestVolumeKg: 480, bestDurationSeconds: null,
  sessions: [{ workoutId: 30, workoutDate: '2026-12-14', sets: 1, repetitions: 8, maxWeightKg: 60, estimatedOneRepMaxKg: 76, volumeKg: 480, maxDurationSeconds: null }],
};

test('US-008: el entrenador consulta entrenamientos, detalle y progreso de un alumno vinculado', async t => {
  const responses = [[summary], workout, [progress]];
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json(responses.shift()));
  assert.deepEqual(await getStudentWorkouts(7, t.signal), [summary]);
  assert.equal((await getStudentWorkout(7, 30, t.signal)).id, 30);
  assert.deepEqual(await getStudentProgress(7, t.signal), [progress]);
  assert.deepEqual(mock.mock.calls.map(call => call.arguments[0]), [
    'http://127.0.0.1:3000/users/students/7/workouts',
    'http://127.0.0.1:3000/users/students/7/workouts/30',
    'http://127.0.0.1:3000/users/students/7/workouts/progress',
  ]);
  assert.ok(mock.mock.calls.every(call => call.arguments[1].method === 'GET' && call.arguments[1].credentials === 'include'));
});

test('US-008: muestra mensajes propios y rechaza respuestas incoherentes', async t => {
  for (const [status, pattern] of [[403, /Puede que ya no esté vinculado/], [404, /ya no está disponible/], [401, /sesión venció/], [500, /Intentá nuevamente/]]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'texto del servidor' }, { status }));
    await assert.rejects(getStudentWorkouts(7, t.signal), error => pattern.test(error.message) && error.status === status && !error.message.includes('servidor'));
  }
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('network'); });
  await assert.rejects(getStudentProgress(7, t.signal), /Revisá la conexión/);
  // Un entrenamiento en curso o distinto del pedido no se acepta.
  for (const value of [{ ...workout, status: 'in_progress', endedAt: null, durationSeconds: null }, { ...workout, id: 31 }]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json(value));
    await assert.rejects(getStudentWorkout(7, 30, t.signal), /respuesta del servidor no es válida/);
  }
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => Response.json([]));
  await assert.rejects(getStudentWorkouts(0, t.signal), /alumno válido/);
  await assert.rejects(getStudentWorkout(7, -1, t.signal), /entrenamiento válido/);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test('US-008: las pantallas de seguimiento conservan su dirección', () => {
  for (const [hash, route] of [
    ['#workouts/7', { screen: 'workouts', studentId: 7 }],
    ['#workouts/7/30', { screen: 'workouts', studentId: 7, workoutId: 30 }],
    ['#progress/7', { screen: 'progress', studentId: 7 }],
    ['#progress/7/10', { screen: 'progress', studentId: 7, exerciseId: 10 }],
  ]) {
    assert.deepEqual(parseTrainerRoute(hash), route);
    assert.equal(trainerHref(route), hash);
  }
  for (const hash of ['#workouts', '#workouts/x', '#workouts/7/0', '#progress/7/10/1']) assert.deepEqual(parseTrainerRoute(hash), { screen: 'students' }, hash);
});
