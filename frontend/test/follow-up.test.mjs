import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getFollowUp, inactiveLabel, isFollowUp } from '../src/trainers/follow-up.ts';
import { parseTrainerRoute, trainerHref } from '../src/trainers/trainer-navigation.ts';

const followUp = {
  pendingRequests: 2,
  withoutProgram: [{ studentId: 3, firstName: 'Carla', lastName: 'Paz' }],
  inactive: [{ studentId: 4, firstName: 'Bruno', lastName: 'Sol', lastWorkoutDate: '2026-12-05', days: 10 }],
};

test('US-024: valida los avisos de seguimiento y rechaza respuestas inesperadas', async t => {
  assert.equal(isFollowUp(followUp), true);
  assert.equal(isFollowUp({ ...followUp, pendingRequests: -1 }), false);
  assert.equal(isFollowUp({ ...followUp, inactive: [{ ...followUp.inactive[0], days: 0 }] }), false);
  assert.equal(isFollowUp({ ...followUp, inactive: [{ ...followUp.inactive[0], lastWorkoutDate: 'ayer' }] }), false);
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json(followUp));
  assert.deepEqual(await getFollowUp(t.signal), followUp);
  assert.equal(mock.mock.calls[0].arguments[0], 'http://127.0.0.1:3000/users/me/alerts/follow-up');
});

test('US-024: texto del aviso de inactividad', () => {
  assert.equal(inactiveLabel({ lastWorkoutDate: '2026-12-05', days: 10 }), 'Sin entrenar hace 10 días');
  assert.equal(inactiveLabel({ lastWorkoutDate: null, days: 8 }), 'No entrenó en 8 días de programa');
});

test('US-025: el catálogo de consulta del entrenador tiene su propia ruta', () => {
  assert.deepEqual(parseTrainerRoute('#exercises'), { screen: 'exercises' });
  assert.equal(trainerHref({ screen: 'exercises' }), '#exercises');
  assert.deepEqual(parseTrainerRoute('#exercises/3'), { screen: 'students' });
});
