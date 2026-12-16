import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatWorkoutDate, getWorkoutHistory, isWorkoutSummary } from '../src/workouts/workouts.ts';
import { parseStudentRoute, studentHref } from '../src/plans/student-navigation.ts';

const summary = {
  id: 30, programId: 4, routineId: 5, routineName: 'Día A', routinePosition: 1, status: 'completed', workoutDate: '2026-12-14',
  startedAt: '2026-12-14T15:00:00.000Z', endedAt: '2026-12-14T16:00:00.000Z', durationSeconds: 3600, doneSets: 3, prescribedSets: 4, extraSets: 1, personalRecords: 2, comments: 1,
};

test('US-016: consulta el historial propio sin enviar identidades', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json([summary, { ...summary, id: 29 }]));
  assert.deepEqual((await getWorkoutHistory(t.signal)).map(entry => entry.id), [30, 29]);
  const [url, options] = mock.mock.calls[0].arguments;
  assert.equal(url, 'http://127.0.0.1:3000/users/me/workouts/history');
  assert.equal(options.method, 'GET'); assert.equal(options.credentials, 'include'); assert.equal(options.body, undefined);
  t.mock.method(globalThis, 'fetch', async () => Response.json([]));
  assert.deepEqual(await getWorkoutHistory(t.signal), []);
});

test('US-016: rechaza respuestas con entrenamientos en curso, datos incompletos o adicionales', async t => {
  for (const value of [
    { ...summary, status: 'in_progress' }, { ...summary, doneSets: 5 }, { ...summary, durationSeconds: -1 }, { ...summary, workoutDate: '14/12/2026' },
    { ...summary, studentId: 2 }, (({ extraSets, ...rest }) => rest)(summary),
  ]) {
    assert.equal(isWorkoutSummary(value), false, JSON.stringify(value));
    t.mock.method(globalThis, 'fetch', async () => Response.json([value]));
    await assert.rejects(getWorkoutHistory(t.signal), /respuesta del servidor no es válida/);
  }
  t.mock.method(globalThis, 'fetch', async () => Response.json({ entries: [] }));
  await assert.rejects(getWorkoutHistory(t.signal), /respuesta del servidor no es válida/);
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 403 }));
  await assert.rejects(getWorkoutHistory(t.signal), error => error.status === 403);
});

test('US-016: el historial se abre como listado o como detalle de un entrenamiento', () => {
  assert.deepEqual(parseStudentRoute('#my-workouts'), { screen: 'workouts' });
  assert.deepEqual(parseStudentRoute('#my-workouts/30'), { screen: 'workouts', workoutId: 30 });
  for (const hash of ['#my-workouts', '#my-workouts/30']) assert.equal(studentHref(parseStudentRoute(hash)), hash);
  for (const hash of ['#my-workouts/', '#my-workouts/0', '#my-workouts/x', '#my-workouts/30/1']) assert.deepEqual(parseStudentRoute(hash), { screen: 'home' }, hash);
  assert.equal(formatWorkoutDate('2026-12-14'), '14/12/2026');
  assert.equal(formatWorkoutDate('x'), '');
});
