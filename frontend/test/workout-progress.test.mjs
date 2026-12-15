import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatKg, getWorkoutProgress, isExerciseProgress, progressChange, progressHeadline } from '../src/workouts/progress.ts';
import { parseStudentRoute, studentHref } from '../src/plans/student-navigation.ts';

const session = (data = {}) => ({
  workoutId: 1, workoutDate: '2026-12-01', sets: 3, repetitions: 24, maxWeightKg: 60, estimatedOneRepMaxKg: 80, volumeKg: 1440, maxDurationSeconds: null, ...data,
});
const squat = {
  exerciseId: 10, exerciseName: 'Sentadilla', measurementType: 'repetitions', bestWeightKg: 70, bestEstimatedOneRepMaxKg: 87.5,
  bestVolumeKg: 1440, bestDurationSeconds: null,
  sessions: [session(), session({ workoutId: 2, workoutDate: '2026-12-08', maxWeightKg: 70, estimatedOneRepMaxKg: 87.5, volumeKg: 1260 })],
};

test('US-017: consulta el progreso propio y valida cada ejercicio', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json([squat]));
  assert.deepEqual(await getWorkoutProgress(t.signal), [squat]);
  assert.equal(mock.mock.calls[0].arguments[0], 'http://127.0.0.1:3000/users/me/workouts/progress');
  assert.equal(mock.mock.calls[0].arguments[1].credentials, 'include');
  for (const value of [
    { ...squat, sessions: [] }, { ...squat, measurementType: 'weight' }, { ...squat, bestWeightKg: -1 },
    { ...squat, sessions: [session({ sets: 0 })] }, { ...squat, sessions: [session({ workoutDate: '1/12/2026' })] }, { ...squat, studentId: 4 },
  ]) {
    assert.equal(isExerciseProgress(value), false, JSON.stringify(value));
    t.mock.method(globalThis, 'fetch', async () => Response.json([value]));
    await assert.rejects(getWorkoutProgress(t.signal), /respuesta del servidor no es válida/);
  }
});

test('US-017: resume la marca principal y su variación desde el primer entrenamiento', () => {
  assert.match(progressHeadline(squat), /^1RM estimado 87,5 kg · Peso máximo 70 kg$/);
  assert.deepEqual(progressChange(squat), { value: 7.5, label: '+7,5 kg desde el primer entrenamiento' });
  assert.equal(progressChange({ ...squat, sessions: [session()] }), null);

  const plank = {
    ...squat, exerciseName: 'Plancha', measurementType: 'duration', bestWeightKg: null, bestEstimatedOneRepMaxKg: null, bestVolumeKg: 0, bestDurationSeconds: 60,
    sessions: [session({ maxWeightKg: null, estimatedOneRepMaxKg: null, volumeKg: 0, maxDurationSeconds: 60 }), session({ workoutId: 2, maxWeightKg: null, estimatedOneRepMaxKg: null, volumeKg: 0, maxDurationSeconds: 45 })],
  };
  assert.equal(progressHeadline(plank), 'Mejor tiempo 1:00 min');
  assert.deepEqual(progressChange(plank), { value: -15, label: '−15 s desde el primer entrenamiento' });

  const pullUps = { ...squat, bestWeightKg: null, bestEstimatedOneRepMaxKg: null, bestVolumeKg: 0, sessions: [session({ repetitions: 12, maxWeightKg: null, estimatedOneRepMaxKg: null }), session({ workoutId: 2, repetitions: 12, maxWeightKg: null, estimatedOneRepMaxKg: null })] };
  assert.equal(progressHeadline(pullUps), 'Mejor sesión 12 repeticiones');
  assert.equal(progressChange(pullUps).label, '±0 repeticiones desde el primer entrenamiento');
  assert.equal(formatKg(null), '—');
});

test('US-017: el progreso se abre como listado o como evolución de un ejercicio', () => {
  assert.deepEqual(parseStudentRoute('#my-progress'), { screen: 'progress' });
  assert.deepEqual(parseStudentRoute('#my-progress/10'), { screen: 'progress', exerciseId: 10 });
  for (const hash of ['#my-progress', '#my-progress/10']) assert.equal(studentHref(parseStudentRoute(hash)), hash);
  for (const hash of ['#my-progress/0', '#my-progress/a', '#my-progress/10/2']) assert.deepEqual(parseStudentRoute(hash), { screen: 'home' });
});
