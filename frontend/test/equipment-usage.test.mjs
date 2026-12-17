import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getEquipmentReport, isEquipmentReport } from '../src/admin/equipment-usage.ts';

const hours = (weekday, hour, value) => Array.from({ length: 7 }, (_, day) => Array.from({ length: 14 }, (_, index) => day === weekday && index === hour ? value : 0));
const report = {
  period: { from: '2026-12-01', to: '2026-12-14' }, uses: 5,
  equipment: [{ equipment: 'Barra', uses: 3, percent: 60, hourly: hours(0, 10, 3) }, { equipment: 'Máquina', uses: 2, percent: 40, hourly: hours(2, 1, 2) }],
};

test('US-030: consulta el uso del equipamiento y valida que los usos cierren', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json(report));
  assert.deepEqual(await getEquipmentReport(report.period, t.signal), report);
  assert.equal(mock.mock.calls[0].arguments[0], 'http://127.0.0.1:3000/users/attendance/equipment?from=2026-12-01&to=2026-12-14');
  for (const value of [{ ...report, uses: 6 }, { ...report, equipment: [{ ...report.equipment[0], hourly: hours(0, 10, 1) }, report.equipment[1]] },
    { ...report, equipment: [{ ...report.equipment[0], percent: 101 }, report.equipment[1]] }]) assert.equal(isEquipmentReport(value), false);
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 403 }));
  await assert.rejects(getEquipmentReport(null, t.signal), /No tenés permiso para ver el uso del equipamiento/);
});
