import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatMinutes, formatShortDate, formatSlot, getAttendanceFieldErrors, getAttendanceReport, intensity, isAttendanceReport, peakHour, shiftDays,
} from '../src/admin/attendance.ts';

const slots = [{ from: 8, to: 10 }, { from: 10, to: 12 }, { from: 12, to: 14 }, { from: 14, to: 16 }, { from: 16, to: 18 }, { from: 18, to: 20 }, { from: 20, to: 22 }];
const day = (weekday, values = [0, 0, 0, 0, 0, 0, 0], occupancy = [0, 0, 0, 0, 0, 0, 0], hourly = Array(14).fill(0)) =>
  ({ weekday, attendances: values.reduce((a, b) => a + b, 0), slots: values, occupancy, hourly });
const hours = (at, value) => Array.from({ length: 14 }, (_, index) => index === at ? value : 0);
const report = {
  period: { from: '2026-12-07', to: '2026-12-20' }, attendances: 4, students: 2, slots,
  weeks: [{ from: '2026-12-07', to: '2026-12-13', attendances: 3, students: 2 }, { from: '2026-12-14', to: '2026-12-20', attendances: 1, students: 1 }],
  weekdays: [day(1, [0, 1, 0, 0, 0, 2, 0], [0, 0.5, 0.5, 0, 0, 1, 0], hours(10, 1)), day(2), day(3, [0, 0, 0, 0, 0, 1, 0], [0, 0, 0, 0, 0, 0.5, 1.5], hours(12, 1.5)), day(4), day(5), day(6), day(7)],
  averageMinutes: 75,
};

test('US-022: consulta el reporte con o sin período y valida su coherencia', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json(report));
  assert.deepEqual(await getAttendanceReport(null, t.signal), report);
  assert.deepEqual(await getAttendanceReport(report.period, t.signal), report);
  assert.deepEqual(mock.mock.calls.map(call => call.arguments[0]), [
    'http://127.0.0.1:3000/users/attendance', 'http://127.0.0.1:3000/users/attendance?from=2026-12-07&to=2026-12-20',
  ]);
  for (const value of [
    { ...report, attendances: 5 }, { ...report, students: 9 }, { ...report, weekdays: report.weekdays.slice(1) },
    { ...report, weekdays: [day(1, [9, 0, 0, 0, 0, 0, 0]), ...report.weekdays.slice(1)].map((entry, index) => index === 0 ? { ...entry, attendances: 3 } : entry) },
    { ...report, weeks: [] }, { ...report, period: { from: '2026-12-20', to: '2026-12-07' } },
    { ...report, averageMinutes: -1 }, { ...report, weekdays: report.weekdays.map(entry => ({ ...entry, occupancy: [1] })) },
    { ...report, weekdays: report.weekdays.map(entry => ({ ...entry, hourly: [1, 2] })) },
  ]) assert.equal(isAttendanceReport(value), false);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ...report, period: { from: '2026-12-01', to: '2026-12-20' } }));
  await assert.rejects(getAttendanceReport(report.period, t.signal), /respuesta del servidor no es válida/);
});

test('US-022: valida el período antes de consultar y traduce los errores del servidor', async t => {
  assert.deepEqual(getAttendanceFieldErrors({ from: '2026-12-01', to: '2026-12-31' }), {});
  assert.ok(getAttendanceFieldErrors({ from: '2026-02-30', to: '2026-03-01' }).from);
  assert.ok(getAttendanceFieldErrors({ from: '2026-12-02', to: '2026-12-01' }).to);
  assert.ok(getAttendanceFieldErrors({ from: '2025-01-01', to: '2026-01-02' }).to);
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json(report));
  await assert.rejects(getAttendanceReport({ from: '', to: '2026-12-01' }, t.signal), error => error.status === 400 && Boolean(error.fieldErrors.from));
  assert.equal(mock.mock.callCount(), 0);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'detalle interno', fieldErrors: { to: 'x' } }, { status: 400 }));
  await assert.rejects(getAttendanceReport(report.period, t.signal), error => error.fieldErrors.to && !error.fieldErrors.from && !error.message.includes('interno'));
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 403 }));
  await assert.rejects(getAttendanceReport(null, t.signal), /No tenés permiso para ver la asistencia/);
});

test('US-022: resume la franja más concurrida y da formato a días y horas', () => {
  assert.deepEqual(peakHour(report), { weekday: 3, hour: 12, value: 1.5 });
  assert.deepEqual([formatMinutes(75), formatMinutes(60), formatMinutes(45)], ['1 h 15 min', '1 h', '45 min']);
  assert.equal(peakHour({ ...report, attendances: 0, weekdays: report.weekdays.map(entry => day(entry.weekday)) }), null);
  assert.equal(formatSlot({ from: 8, to: 10 }), '08 a 10 h');
  assert.equal(formatShortDate('2026-12-07'), '07/12');
  assert.deepEqual([intensity(2, 4), intensity(0, 0)], [0.5, 0]);
  assert.equal(shiftDays('2026-12-20', -27), '2026-11-23');
});
