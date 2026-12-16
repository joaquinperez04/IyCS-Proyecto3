import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getStudentActivity, isStudentActivity } from '../src/admin/student-activity.ts';

const activity = {
  students: 4, withTrainer: 3, withoutTrainer: 1, active: 1, inactive: 2, neverTrained: 1,
  atRisk: [{ id: 2, firstName: 'Ana', lastName: 'López', trainerName: null, lastWorkoutDate: '2026-11-01', daysWithoutTraining: 45 }],
};

test('US-029: consulta la actividad de los alumnos y valida que los totales cierren', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json(activity));
  assert.deepEqual(await getStudentActivity(t.signal), activity);
  assert.equal(mock.mock.calls[0].arguments[0], 'http://127.0.0.1:3000/users/attendance/students');
  for (const value of [{ ...activity, withTrainer: 2 }, { ...activity, active: 2 }, { ...activity, atRisk: [{ ...activity.atRisk[0], trainerName: '' }] }, { ...activity, extra: 1 }]) {
    assert.equal(isStudentActivity(value), false);
  }
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 403 }));
  await assert.rejects(getStudentActivity(t.signal), /permiso/);
});
