import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAdminView, trainerIdOf } from '../src/admin/admin-navigation.ts';

test('la pantalla del administrador se recupera de la dirección al recargar', () => {
  for (const view of ['create-trainer', 'catalog', 'trainers', 'attendance', 'student-activity', 'equipment-usage']) assert.equal(parseAdminView('#' + view), view);
  for (const hash of ['', '#', '#home', '#settings', '#students', '#catalog/1', '#otra', '#trainers/0', '#trainers/abc', '#trainers/99999999999']) assert.equal(parseAdminView(hash), 'home');
  assert.equal(parseAdminView('#trainers/12'), 'trainers/12');
  assert.deepEqual([trainerIdOf('trainers/12'), trainerIdOf('trainers')], [12, null]);
});
