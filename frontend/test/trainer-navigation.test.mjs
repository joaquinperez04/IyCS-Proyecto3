import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTrainerRoute, trainerHref, isTrainerForm } from '../src/trainers/trainer-navigation.ts';

test('las vistas del entrenador conservan sus identificadores al volver o recargar', () => {
  for (const hash of ['#home', '#settings', '#students', '#requests', '#student/21', '#plan-form/21', '#delete-plan/21', '#history/21', '#history/21/31',
    '#program/21/31', '#program-form/21', '#program-form/21/31', '#renew-program/21/31', '#copy-program/21/31', '#delete-program/21/31',
    '#routine/21/31/51', '#routine-form/21/31', '#routine-form/21/31/51', '#catalog/21/31/51', '#exercise/21/31/51/71', '#exercise/21/31/51//61']) {
    assert.equal(trainerHref(parseTrainerRoute(hash)), hash);
  }
  assert.deepEqual(parseTrainerRoute('#routine/21/31/51'), { screen: 'routine', studentId: 21, programId: 31, routineId: 51 });
  assert.equal(isTrainerForm(parseTrainerRoute('#exercise/21/31/51/71')), false);
  assert.equal(isTrainerForm(parseTrainerRoute('#catalog/21/31/51')), false);
  assert.equal(isTrainerForm(parseTrainerRoute('#routine-form/21/31/51')), true);
  for (const hash of ['#program-form/21', '#program-form/21/31', '#renew-program/21/31', '#copy-program/21/31', '#delete-program/21/31']) assert.equal(isTrainerForm(parseTrainerRoute(hash)), true);
  for (const hash of ['#routine/21/31/51', '#program/21/31', '#history/21/31', '#settings']) assert.equal(isTrainerForm(parseTrainerRoute(hash)), false);
});

test('rutas incompletas, identificadores inválidos y segmentos extra vuelven a alumnos', () => {
  for (const hash of ['', '#no-existe', '#settings/', '#settings/1', '#students/1', '#student', '#student/0', '#student/-1', '#student/1.5', '#student/01', '#student/4294967296', '#student/1/2',
    '#program/1', '#program/1/0', '#program/1/2/3', '#renew-program/1', '#copy-program/1', '#delete-program/1/x', '#program-form/1/no', '#history/1/2/3', '#history/1/0',
    '#routine/1', '#routine/1/2', '#routine/1/2/NaN', '#routine-form/1', '#routine-form/1/2/no', '#catalog/1/2', '#catalog/1/2/3/4',
    '#exercise/1/2/3', '#exercise/1/2/3/0', '#exercise/1/2/3/4/5', '#exercise/1/2/3///4']) {
    assert.deepEqual(parseTrainerRoute(hash), { screen: 'students' }, hash);
  }
});
