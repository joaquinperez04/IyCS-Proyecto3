import assert from 'node:assert/strict';
import { test } from 'node:test';
import { remainingLabel } from '../src/plans/training-programs.ts';

test('cuánto le queda al programa actual', () => {
  assert.equal(remainingLabel('2026-12-22', '2026-12-16'), 'Faltan 6 días');
  assert.equal(remainingLabel('2026-12-17', '2026-12-16'), 'Termina mañana');
  assert.equal(remainingLabel('2026-12-16', '2026-12-16'), 'Termina hoy');
  assert.equal(remainingLabel('2026-12-15', '2026-12-16'), 'Venció ayer');
  assert.equal(remainingLabel('2026-12-10', '2026-12-16'), 'Venció hace 6 días');
  assert.equal(remainingLabel('2027-01-15', '2026-12-16'), 'Faltan 30 días');
});
