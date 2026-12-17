const assert = require('node:assert/strict');
const { test } = require('node:test');
const { startTrackingApp } = require('./helpers/tracking-app.cjs');

test('US-022: la hora del gimnasio se toma en su zona horaria', async () => {
  const { hourIn, SystemClock } = await import('../dist/shared/clock.js');
  assert.equal(hourIn(new Date('2026-12-15T02:30:00.000Z'), 'America/Argentina/Buenos_Aires'), 23);
  assert.equal(hourIn(new Date('2026-12-15T03:00:00.000Z'), 'America/Argentina/Buenos_Aires'), 0);
  assert.equal(new SystemClock('UTC').hourOf(new Date('2026-12-15T21:59:59.000Z')), 21);
});

test('US-022: el período es opcional, válido y de hasta 366 días', async () => {
  const { parseAttendancePeriod, InvalidAttendancePeriodError } = await import('../dist/workouts/domain/attendance.js');
  assert.deepEqual(parseAttendancePeriod(undefined, undefined, '2026-12-15'), { from: '2026-11-18', to: '2026-12-15' });
  assert.deepEqual(parseAttendancePeriod(undefined, '2026-12-01', '2026-12-15'), { from: '2026-11-04', to: '2026-12-01' });
  assert.deepEqual(parseAttendancePeriod('2026-01-01', '2026-12-31', '2026-12-15'), { from: '2026-01-01', to: '2026-12-31' });
  for (const [from, to, field] of [
    ['2026-02-30', '2026-03-01', 'from'], ['2026-03-01', 'mañana', 'to'], ['2026-03-02', '2026-03-01', 'to'],
    ['2025-01-01', '2026-01-02', 'to'], [['2026-01-01'], '2026-01-02', 'from'],
  ]) {
    assert.throws(() => parseAttendancePeriod(from, to, '2026-12-15'), (error) => error instanceof InvalidAttendancePeriodError && Boolean(error.fieldErrors[field]), `${from} ${to}`);
  }
});

test('US-022: arma semanas (también vacías) y la grilla de día por franja', async () => {
  const { buildAttendanceReport, weekdayOf, slotOf } = await import('../dist/workouts/domain/attendance.js');
  assert.deepEqual(['2026-12-14', '2026-12-20', '2026-12-16'].map(weekdayOf), [1, 7, 3]);
  // Franjas de 2 horas de 8 a 22; lo que cae fuera del horario va a la primera o la última.
  assert.deepEqual([0, 7, 8, 9, 10, 12, 18, 19, 20, 21, 22, 23].map(slotOf), [0, 0, 0, 0, 1, 2, 5, 5, 6, 6, 6, 6]);
  // Período de miércoles a martes: la primera y la última semana quedan recortadas.
  const report = buildAttendanceReport([
    { studentId: 1, date: '2026-12-02', hour: 7 }, { studentId: 2, date: '2026-12-02', hour: 19 },
    { studentId: 1, date: '2026-12-04', hour: 19 }, { studentId: 1, date: '2026-12-15', hour: 23 },
    { studentId: 3, date: '2026-12-20', hour: 10 },
  ], { from: '2026-12-02', to: '2026-12-15' });
  assert.deepEqual([report.attendances, report.students], [4, 2]);
  assert.deepEqual(report.weeks, [
    { from: '2026-12-02', to: '2026-12-06', attendances: 3, students: 2 },
    { from: '2026-12-07', to: '2026-12-13', attendances: 0, students: 0 },
    { from: '2026-12-14', to: '2026-12-15', attendances: 1, students: 1 },
  ]);
  assert.deepEqual([report.weekdays[2].attendances, report.weekdays[2].slots], [2, [1, 0, 0, 0, 0, 1, 0]]);
  assert.deepEqual(report.weekdays.find((day) => day.weekday === 2).slots, [0, 0, 0, 0, 0, 0, 1]);
  assert.equal(report.slots.length, 7);
  const empty = buildAttendanceReport([], { from: '2026-12-14', to: '2026-12-14' });
  assert.deepEqual([empty.attendances, empty.students, empty.weeks.length, empty.weekdays.every((day) => day.attendances === 0)], [0, 0, 1, true]);
});

test('US-027: la ocupación promedia los alumnos presentes en cada franja según inicio y fin', async () => {
  const { buildAttendanceReport } = await import('../dist/workouts/domain/attendance.js');
  // Período de dos lunes (14 y 21/12). Ana entrena de 9 a 11 (ocupa 8–10 y 10–12) y además 10 a 11: cuenta una vez.
  // Bruno termina justo a las 10 (endHour 9): solo ocupa 8–10.
  const report = buildAttendanceReport([], { from: '2026-12-14', to: '2026-12-21' }, [
    { studentId: 1, date: '2026-12-14', startHour: 9, endHour: 10, minutes: 120 },
    { studentId: 1, date: '2026-12-14', startHour: 10, endHour: 10, minutes: 60 },
    { studentId: 2, date: '2026-12-21', startHour: 8, endHour: 9, minutes: 90 },
    { studentId: 3, date: '2026-12-30', startHour: 8, endHour: 9, minutes: 999 },
  ]);
  assert.deepEqual(report.weekdays[0].occupancy, [1, 0.5, 0, 0, 0, 0, 0]);
  // Por hora (8 a 21): Ana 9 y 10 (dos visitas, cuenta una vez), Bruno 8 y 9; dividido por dos lunes.
  assert.deepEqual(report.weekdays[0].hourly, [0.5, 1, 0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.ok(report.weekdays.slice(1).every((day) => day.occupancy.every((value) => value === 0)));
  assert.equal(report.averageMinutes, 90);
  assert.equal(buildAttendanceReport([], { from: '2026-12-14', to: '2026-12-14' }).averageMinutes, null);
});

test('US-022: el caso de uso ubica cada asistencia en la franja de su primer inicio', async () => {
  const { AttendanceMetrics } = await import('../dist/workouts/application/attendance-metrics.js');
  const calls = [];
  const repository = {
    attendanceStarts: async (...args) => { calls.push(args); return [{ studentId: 1, date: '2026-12-14', firstStartedAt: new Date('2026-12-14T10:00:00.000Z') }]; },
    // 07:00 a 09:00 local: el fin se toma un instante antes, así que ocupa solo 8–10.
    completedVisits: async () => [{ studentId: 1, date: '2026-12-14', startedAt: new Date('2026-12-14T10:00:00.000Z'), endedAt: new Date('2026-12-14T12:00:00.000Z') }],
  };
  const clock = { today: () => '2026-12-15', hourOf: (instant) => instant.getUTCHours() - 3 };
  const report = await new AttendanceMetrics(repository, clock).report('2026-12-14', '2026-12-15');
  assert.deepEqual(calls, [['2026-12-14', '2026-12-15']]);
  assert.deepEqual(report.weekdays[0].slots, [1, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual([report.weekdays[0].occupancy, report.averageMinutes], [[1, 0, 0, 0, 0, 0, 0], 120]);
});

test('US-022: HTTP y MySQL cuentan alumno y día una sola vez, solo para el administrador', { timeout: 60000 }, async (t) => {
  const { call, account, planning, exercise, workout } = await startTrackingApp(t, 'attendance');
  const admin = await account('admin'), trainer = await account('trainer');
  const ana = await account('student', 'Ana'), bruno = await account('student', 'Bruno');
  const squat = await exercise('Sentadilla');
  const anaPlan = await planning(ana), brunoPlan = await planning(bruno);
  const sets = [{ exerciseId: squat, setCount: 1, sets: [{ repetitions: 5 }] }];
  // 2001-01-01 es lunes. Ana inicia dos veces el lunes: cuenta una asistencia, en la franja del primer inicio (09:30 local).
  await workout(ana, anaPlan.program, { date: '2001-01-01', startedAt: '2001-01-01T12:30:00.000Z', exercises: sets });
  await workout(ana, anaPlan.program, { routineId: 2, date: '2001-01-01', startedAt: '2001-01-01T21:00:00.000Z', exercises: sets });
  // Bruno: lunes 19:00 local y el miércoles siguiente. Solo cuentan los finalizados: el del jueves sigue en curso.
  await workout(bruno, brunoPlan.program, { date: '2001-01-01', startedAt: '2001-01-01T22:00:00.000Z', exercises: sets });
  await workout(bruno, brunoPlan.program, { routineId: 2, date: '2001-01-10', startedAt: '2001-01-10T10:00:00.000Z', exercises: sets });
  await workout(bruno, brunoPlan.program, { status: 'in_progress', routineId: 3, date: '2001-01-11', startedAt: '2001-01-11T10:00:00.000Z', exercises: sets });

  let response = await call('attendance?from=2001-01-01&to=2001-01-14', admin.cookie);
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
  const report = await response.json();
  assert.deepEqual([report.attendances, report.students], [3, 2]);
  assert.deepEqual(report.weeks.map((week) => [week.from, week.to, week.attendances, week.students]), [['2001-01-01', '2001-01-07', 2, 2], ['2001-01-08', '2001-01-14', 1, 1]]);
  assert.deepEqual([report.weekdays[0].attendances, report.weekdays[0].slots], [2, [1, 0, 0, 0, 0, 1, 0]]);
  assert.deepEqual([report.weekdays[2].attendances, report.weekdays[2].slots], [1, [1, 0, 0, 0, 0, 0, 0]]);
  assert.equal(report.weekdays[3].attendances, 0);
  // US-027: Ana 09:30–10:30 y 18:00–19:00; Bruno 19:00–20:00 y el miércoles 07:00–08:00. Dos lunes y dos miércoles.
  assert.deepEqual(report.weekdays[0].occupancy, [0.5, 0.5, 0, 0, 0, 1, 0]);
  assert.deepEqual(report.weekdays[2].occupancy, [0.5, 0, 0, 0, 0, 0, 0]);
  assert.equal(report.averageMinutes, 60);

  // Período sin asistencias: el reporte vuelve vacío para que la interfaz lo informe.
  const empty = await (await call('attendance?from=2001-02-05&to=2001-02-11', admin.cookie)).json();
  assert.deepEqual([empty.attendances, empty.weeks.length], [0, 1]);

  response = await call('attendance?from=2001-01-10&to=2001-01-01', admin.cookie);
  assert.equal(response.status, 400); assert.ok((await response.json()).fieldErrors.to);
  for (const cookie of [trainer.cookie, ana.cookie]) assert.equal((await call('attendance', cookie)).status, 403);
  // US-029: la actividad de los alumnos también es solo para el administrador.
  response = await call('attendance/students', admin.cookie);
  assert.equal(response.status, 200);
  const activity = await response.json();
  assert.ok(activity.students >= 2 && activity.students === activity.withTrainer + activity.withoutTrainer);
  assert.equal(activity.students, activity.active + activity.inactive + activity.neverTrained);
  assert.equal((await call('attendance/students', trainer.cookie)).status, 403);
  // US-030: uso del equipamiento, solo para el administrador; el total coincide con la suma del ranking.
  response = await call('attendance/equipment?from=2001-01-01&to=2001-01-14', admin.cookie);
  assert.equal(response.status, 200);
  const equipment = await response.json();
  assert.equal(equipment.uses, equipment.equipment.reduce((sum, item) => sum + item.uses, 0));
  assert.equal((await call('attendance/equipment?from=2001-01-14&to=2001-01-01', admin.cookie)).status, 400);
  assert.equal((await call('attendance/equipment', ana.cookie)).status, 403);
  assert.equal((await call('attendance')).status, 401);
});

test('US-029: resume la actividad de los alumnos y ordena a los que están en riesgo de abandono', async () => {
  const { buildStudentActivity } = await import('../dist/workouts/domain/student-activity.js');
  const row = (id, lastName, lastWorkoutDate, trainerName = 'Noah Delpino') => ({ id, firstName: 'A', lastName, trainerName, lastWorkoutDate });
  const activity = buildStudentActivity([
    row(1, 'Activo', '2026-12-10'), row(2, 'Inactivo', '2026-12-09'), row(3, 'Riesgo', '2026-12-03', null),
    row(4, 'Lejos', '2026-11-01'), row(5, 'Nunca', null, null),
  ], '2026-12-16');
  assert.deepEqual({ ...activity, atRisk: undefined }, { students: 5, withTrainer: 3, withoutTrainer: 2, active: 1, inactive: 3, neverTrained: 1, atRisk: undefined });
  // 7 días sin entrenar ya es inactivo; 13 («Riesgo») todavía no es riesgo; 14 sí.
  assert.deepEqual(activity.atRisk.map((item) => [item.lastName, item.daysWithoutTraining, item.trainerName]), [['Lejos', 45, 'Noah Delpino']]);
  const edge = buildStudentActivity([row(6, 'Borde', '2026-12-02')], '2026-12-16');
  assert.deepEqual(edge.atRisk.map((item) => item.daysWithoutTraining), [14]);
});

test('US-030: cuenta un uso por ejercicio realizado, sin equipamiento que no se compra, con sus horarios', async () => {
  const { buildEquipmentReport } = await import('../dist/workouts/domain/equipment-usage.js');
  // 2026-12-14 es lunes. Dos ejercicios con barra en el mismo entrenamiento suman 2.
  const report = buildEquipmentReport([
    { equipment: 'Barra', date: '2026-12-14', hour: 18 }, { equipment: 'Barra', date: '2026-12-14', hour: 19 },
    { equipment: 'Mancuerna', date: '2026-12-15', hour: 7 }, { equipment: 'Peso corporal', date: '2026-12-15', hour: 9 },
    { equipment: 'Barra', date: '2026-12-30', hour: 9 },
  ], { from: '2026-12-14', to: '2026-12-20' });
  assert.equal(report.uses, 3);
  assert.deepEqual(report.equipment.map((item) => [item.equipment, item.uses, item.percent]), [['Barra', 2, 67], ['Mancuerna', 1, 33]]);
  // Por hora desde las 8: la barra a las 18 y 19 del lunes; la mancuerna a las 7 cuenta en la primera hora del martes.
  assert.deepEqual([report.equipment[0].hourly[0][10], report.equipment[0].hourly[0][11], report.equipment[1].hourly[1][0]], [1, 1, 1]);
  assert.deepEqual(buildEquipmentReport([], { from: '2026-12-14', to: '2026-12-14' }), { period: { from: '2026-12-14', to: '2026-12-14' }, uses: 0, equipment: [] });
});
