import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAdminView } from '../src/admin/admin-navigation.ts';

test('la pantalla del administrador se recupera de la dirección al recargar', () => {
  for (const view of ['create-trainer', 'catalog', 'trainers', 'attendance']) assert.equal(parseAdminView('#' + view), view);
  for (const hash of ['', '#', '#home', '#settings', '#students', '#catalog/1', '#otra']) assert.equal(parseAdminView(hash), 'home');
});
