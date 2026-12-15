import assert from 'node:assert/strict';
import { test } from 'node:test';
import { complianceLevel, formatCompliance, getComplianceSummary, getStudentCompliance, sortByAttention } from '../src/trainers/compliance.ts';
import { parseTrainerRoute, trainerHref } from '../src/trainers/trainer-navigation.ts';

const period = { days: 30, from: '2026-11-16', to: '2026-12-15' };
const summary = {
  period,
  students: [
    { studentId: 4, firstName: 'Ana', lastName: 'Paz', compliance: 92, workouts: 6 },
    { studentId: 5, firstName: 'Bruno', lastName: 'Sosa', compliance: null, workouts: 0 },
    { studentId: 6, firstName: 'Carla', lastName: 'Ruiz', compliance: 41, workouts: 2 },
  ],
};
const detail = {
  period,
  compliance: 75,
  workouts: [{
    workoutId: 30, workoutDate: '2026-12-14', routineName: 'Día A', status: 'completed', prescribedSets: 2, compliance: 75,
    exercises: [{ position: 1, exerciseName: 'Sentadilla', prescribedSets: 2, compliance: 75 }],
  }],
};

test('US-021: consulta el cumplimiento general y el de un alumno con el período elegido', async t => {
  const responses = [summary, detail];
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json(responses.shift()));
  assert.deepEqual(await getComplianceSummary(30, t.signal), summary);
  assert.deepEqual(await getStudentCompliance(4, 30, t.signal), detail);
  assert.deepEqual(mock.mock.calls.map(call => call.arguments[0]), [
    'http://127.0.0.1:3000/users/me/compliance?days=30',
    'http://127.0.0.1:3000/users/students/4/workouts/compliance?days=30',
  ]);
});

test('US-021: rechaza porcentajes fuera de rango, períodos distintos al pedido y datos incoherentes', async t => {
  for (const value of [
    { ...summary, period: { ...period, days: 7 } },
    { ...summary, students: [{ ...summary.students[0], compliance: 120 }] },
    { ...summary, students: [{ ...summary.students[0], compliance: null }] },
    { ...summary, students: [{ ...summary.students[0], compliance: 10.5 }] },
  ]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json(value));
    await assert.rejects(getComplianceSummary(30, t.signal), /respuesta del servidor no es válida/, JSON.stringify(value));
  }
  for (const value of [
    { ...detail, compliance: null }, { ...detail, workouts: [] }, { ...detail, workouts: [{ ...detail.workouts[0], status: 'in_progress' }] },
    { ...detail, workouts: [{ ...detail.workouts[0], exercises: [] }] },
  ]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json(value));
    await assert.rejects(getStudentCompliance(4, 30, t.signal), /respuesta del servidor no es válida/, JSON.stringify(value));
  }
  t.mock.method(globalThis, 'fetch', async () => Response.json({ period, compliance: null, workouts: [] }));
  assert.equal((await getStudentCompliance(4, 30, t.signal)).compliance, null);
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 403 }));
  await assert.rejects(getStudentCompliance(4, 30, t.signal), error => error.status === 403);
});

test('US-021: ordena para mostrar primero a quien necesita atención y clasifica el nivel', () => {
  assert.deepEqual(sortByAttention(summary.students).map(entry => entry.firstName), ['Bruno', 'Carla', 'Ana']);
  assert.deepEqual([92, 80, 79, 50, 49, null].map(complianceLevel), ['high', 'high', 'medium', 'medium', 'low', 'none']);
  assert.equal(formatCompliance(75), '75 %');
  assert.equal(formatCompliance(null), 'Sin entrenamientos');
});

test('US-021: el cumplimiento se abre general o por alumno', () => {
  for (const [hash, route] of [['#compliance', { screen: 'compliance' }], ['#compliance/4', { screen: 'compliance', studentId: 4 }]]) {
    assert.deepEqual(parseTrainerRoute(hash), route);
    assert.equal(trainerHref(route), hash);
  }
  for (const hash of ['#compliance/x', '#compliance/4/1']) assert.deepEqual(parseTrainerRoute(hash), { screen: 'students' });
});
