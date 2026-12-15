const assert = require('node:assert/strict');
const { test } = require('node:test');
const { startTrackingApp } = require('./helpers/tracking-app.cjs');

const base = {
  studentId: 1, workoutId: 1, workoutDate: '2026-12-10', routineName: 'Día A', workoutStatus: 'completed', exercisePosition: 1, exerciseName: 'Sentadilla',
  measurementType: 'repetitions', recommendedRepetitions: 10, recommendedDurationSeconds: null, recommendedWeightKg: 60,
  status: 'done', repetitions: 10, durationSeconds: null, weightKg: 60,
};

test('US-021: cada serie prescrita vale la menor proporción alcanzada, con tope 100 % y 0 si no se hizo', async () => {
  const { setCompliance } = await import('../dist/workouts/domain/workout-compliance.js');
  assert.equal(setCompliance(base), 1);
  assert.equal(setCompliance({ ...base, repetitions: 8 }), 0.8);
  assert.equal(setCompliance({ ...base, repetitions: 12, weightKg: 45 }), 0.75);
  assert.equal(setCompliance({ ...base, repetitions: 15, weightKg: 80 }), 1);
  assert.equal(setCompliance({ ...base, weightKg: null }), 0);
  assert.equal(setCompliance({ ...base, recommendedWeightKg: null, weightKg: null, repetitions: 5 }), 0.5);
  assert.equal(setCompliance({ ...base, measurementType: 'duration', recommendedRepetitions: null, recommendedDurationSeconds: 60, recommendedWeightKg: null, repetitions: null, durationSeconds: 45, weightKg: null }), 0.75);
  for (const status of ['not_done', 'pending']) assert.equal(setCompliance({ ...base, status, repetitions: null, weightKg: null }), 0);
});

test('US-021: agrupa por entrenamiento y ejercicio, y el total pesa cada serie por igual', async () => {
  const { buildCompliance } = await import('../dist/workouts/domain/workout-compliance.js');
  const result = buildCompliance([
    base, { ...base, repetitions: 5 }, { ...base, status: 'not_done', repetitions: null, weightKg: null },
    { ...base, exercisePosition: 2, exerciseName: 'Press', repetitions: 10 },
    { ...base, workoutId: 2, workoutDate: '2026-12-12', workoutStatus: 'abandoned', status: 'not_done', repetitions: null, weightKg: null },
  ]);
  // 1 + 0,5 + 0 + 1 + 0 = 2,5 / 5 series.
  assert.equal(result.compliance, 50);
  assert.deepEqual(result.workouts.map((workout) => [workout.workoutId, workout.status, workout.prescribedSets, workout.compliance]), [[2, 'abandoned', 1, 0], [1, 'completed', 4, 63]]);
  assert.deepEqual(result.workouts[1].exercises, [
    { position: 1, exerciseName: 'Sentadilla', prescribedSets: 3, compliance: 50 },
    { position: 2, exerciseName: 'Press', prescribedSets: 1, compliance: 100 },
  ]);
  assert.deepEqual(buildCompliance([]), { compliance: null, workouts: [] });
});

test('US-021: el período admite 7, 30 o 90 días, con 30 por defecto', async () => {
  const { parseCompliancePeriod, InvalidCompliancePeriodError } = await import('../dist/workouts/domain/workout-compliance.js');
  assert.equal(parseCompliancePeriod(undefined), 30);
  for (const days of ['7', '30', '90']) assert.equal(parseCompliancePeriod(days), Number(days));
  for (const days of ['0', '15', '-7', '7.5', 'x', '', ['7']]) assert.throws(() => parseCompliancePeriod(days), InvalidCompliancePeriodError);
});

test('US-021: el caso de uso calcula el período hasta hoy y restringe el detalle al alumno vinculado', async () => {
  const { TrainerCompliance } = await import('../dist/workouts/application/trainer-compliance.js');
  const { TrackingAccessError } = await import('../dist/workouts/application/student-tracking.js');
  const calls = [];
  const workouts = { complianceSets: async (...args) => { calls.push(args); return [{ ...base, studentId: 4 }]; } };
  const assignments = {
    findAssignedByTrainer: async () => [{ id: 4, firstName: 'Ana', lastName: 'Paz' }, { id: 5, firstName: 'Bruno', lastName: 'Sosa' }],
    findAssignment: async (studentId) => ({ studentId, trainerId: studentId === 4 ? 9 : 8 }),
  };
  const service = new TrainerCompliance(workouts, assignments, { today: () => '2026-12-15' });
  assert.deepEqual(await service.summary(9, 7), {
    period: { days: 7, from: '2026-12-09', to: '2026-12-15' },
    students: [
      { studentId: 4, firstName: 'Ana', lastName: 'Paz', compliance: 100, workouts: 1 },
      { studentId: 5, firstName: 'Bruno', lastName: 'Sosa', compliance: null, workouts: 0 },
    ],
  });
  assert.deepEqual(calls, [[[4, 5], '2026-12-09', '2026-12-15']]);
  const detail = await service.student(9, 4, 30);
  assert.deepEqual([detail.period.from, detail.compliance, detail.workouts.length], ['2026-11-16', 100, 1]);
  await assert.rejects(service.student(9, 5, 30), TrackingAccessError);
  assert.equal(calls.length, 2);
});

test('US-021: HTTP y MySQL informan el cumplimiento solo al entrenador vinculado', { timeout: 60000 }, async (t) => {
  const { call, today, account, link, planning, exercise, workout } = await startTrackingApp(t, 'compliance');
  const { addDays } = await import('../dist/shared/clock.js');
  const student = await account('student', 'Ana'), idle = await account('student', 'Bruno');
  const trainer = await account('trainer'), stranger = await account('trainer');
  await link(student, trainer); await link(idle, trainer);
  const squat = await exercise('Sentadilla');
  const { program } = await planning(student);
  const prescription = { exerciseId: squat, name: 'Sentadilla', setCount: 2, recommendedRepetitions: 10, recommendedWeightKg: 50 };
  const recent = await workout(student, program, {
    date: today, startedAt: new Date().toISOString(),
    // 100 % + 50 % (5 de 10 repeticiones); la serie adicional no cuenta.
    exercises: [{ ...prescription, sets: [{ repetitions: 10, weightKg: 50 }, { repetitions: 5, weightKg: 50 }, { repetitions: 1, weightKg: 5 }] }],
  });
  const older = await workout(student, program, {
    status: 'abandoned', routineId: 2, date: addDays(today, -20), startedAt: `${addDays(today, -20)}T15:00:00.000Z`,
    exercises: [{ ...prescription, sets: [{ repetitions: 10, weightKg: 50 }, { status: 'not_done' }] }],
  });
  await workout(student, program, { status: 'in_progress', routineId: 3, exercises: [{ ...prescription, sets: [{ status: 'pending' }, { status: 'pending' }] }] });
  await workout(student, program, { routineId: 4, date: addDays(today, -100), startedAt: `${addDays(today, -100)}T15:00:00.000Z`, exercises: [{ ...prescription, sets: [{ status: 'not_done' }, { status: 'not_done' }] }] });

  let response = await call('me/compliance?days=7', trainer.cookie);
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
  let summary = await response.json();
  assert.deepEqual(summary.period, { days: 7, from: addDays(today, -6), to: today });
  // Los dos alumnos vinculados aparecen; el que no entrenó, sin porcentaje.
  const mine = summary.students.filter((entry) => [student.id, idle.id].includes(entry.studentId))
    .map((entry) => [entry.firstName, entry.compliance, entry.workouts]).sort(([a], [b]) => a.localeCompare(b));
  assert.deepEqual(mine, [['Ana', 75, 1], ['Bruno', null, 0]]);
  // A 30 días entra el abandonado: (1 + 0,5 + 1 + 0) / 4.
  summary = await (await call('me/compliance', trainer.cookie)).json();
  assert.equal(summary.period.days, 30);
  assert.deepEqual(summary.students.find((entry) => entry.studentId === student.id).compliance, 63);

  response = await call(`students/${student.id}/workouts/compliance?days=30`, trainer.cookie);
  assert.equal(response.status, 200);
  const detail = await response.json();
  assert.deepEqual(detail.workouts.map((entry) => [entry.workoutId, entry.status, entry.prescribedSets, entry.compliance]), [[recent, 'completed', 2, 75], [older, 'abandoned', 2, 50]]);
  assert.deepEqual(detail.workouts[0].exercises, [{ position: 1, exerciseName: 'Sentadilla', prescribedSets: 2, compliance: 75 }]);

  // Período inválido, entrenador no vinculado, otros roles y sin sesión.
  response = await call('me/compliance?days=15', trainer.cookie);
  assert.equal(response.status, 400); assert.ok((await response.json()).fieldErrors.days);
  assert.equal((await call(`students/${student.id}/workouts/compliance`, stranger.cookie)).status, 403);
  assert.equal((await (await call('me/compliance', stranger.cookie)).json()).students.length, 0);
  for (const path of ['me/compliance', `students/${student.id}/workouts/compliance`]) {
    assert.equal((await call(path, student.cookie)).status, 403, path);
    assert.equal((await call(path)).status, 401, path);
  }
});
