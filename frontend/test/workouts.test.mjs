import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addExtraSet, completeWorkout, discardWorkout, formatElapsed, getWorkout, getWorkoutsToday, isWorkout, parseSetResult, recordWorkoutSet, removeExtraSet,
  saveExerciseComment, saveWorkoutComment, setResultDraft, setResultSummary, startWorkout, stepSetValue, workoutProgress, workoutReport,
} from '../src/workouts/workouts.ts';

const set = (id, setNumber, values = {}) => ({ id, setNumber, extra: false, status: 'pending', repetitions: null, durationSeconds: null, weightKg: null, ...values });
const squat = {
  id: 40, position: 1, exerciseId: 6, exerciseName: 'Sentadilla', target: 'quads', equipment: 'barbell', instructions: 'Bajar con la espalda recta.', previousBestWeightKg: 60, measurementType: 'repetitions', setCount: 2,
  recommendedRepetitions: 8, recommendedDurationSeconds: null, recommendedWeightKg: 60.5, restSeconds: 90, recommendedRir: 2, comment: null,
  sets: [set(1, 1, { status: 'done', repetitions: 10, weightKg: 62.5 }), set(2, 2)],
};
const plank = {
  id: 41, position: 2, exerciseId: 7, exerciseName: 'Plancha', target: '', equipment: '', instructions: '', previousBestWeightKg: null, measurementType: 'duration', setCount: 1,
  recommendedRepetitions: null, recommendedDurationSeconds: 45, recommendedWeightKg: null, restSeconds: null, recommendedRir: null, comment: 'Me costó',
  sets: [set(3, 1, { status: 'not_done' })],
};
const workout = {
  id: 30, programId: 4, routineId: 5, routineName: 'Día A', routineDescription: null, routinePosition: 1, status: 'in_progress',
  workoutDate: '2026-12-14', startedAt: '2026-12-14T15:00:00.000Z', endedAt: null, durationSeconds: null, comment: null,
  exercises: [squat, plank],
};
const completed = {
  ...workout, status: 'completed', endedAt: '2026-12-14T16:00:00.000Z', durationSeconds: 3600, comment: 'Bien',
  exercises: [{ ...squat, sets: [squat.sets[0], set(2, 2, { status: 'not_done' })] }, plank],
};

test('US-015: consulta el estado del día y un entrenamiento propio, sin enviar identidades', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ inProgress: workout, completedRoutineIds: [5, 6] }));
  assert.deepEqual(await getWorkoutsToday(t.signal), { inProgress: workout, completedRoutineIds: [5, 6] });
  const [url, options] = mock.mock.calls[0].arguments;
  assert.equal(url, 'http://127.0.0.1:3000/users/me/workouts/today');
  assert.equal(options.method, 'GET'); assert.equal(options.credentials, 'include'); assert.equal(options.body, undefined);
  t.mock.method(globalThis, 'fetch', async () => Response.json(completed));
  assert.deepEqual(await getWorkout(30, t.signal), completed);
  for (const id of [0, -1, 1.5, 4294967296]) await assert.rejects(getWorkout(id, t.signal), error => error.status === 400);
});

test('US-015: cada escritura usa su ruta, método y cuerpo, y espera el entrenamiento actualizado', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url.replace('http://127.0.0.1:3000/users/me/workouts', ''), options.method, options.body === undefined ? undefined : JSON.parse(options.body)]);
    if (url.endsWith('/complete')) return Response.json(completed);
    if (options.method === 'DELETE' && url.endsWith('/30')) return new Response(null, { status: 204 });
    return Response.json(workout, { status: options.method === 'POST' ? 201 : 200 });
  });
  await startWorkout(5, t.signal);
  await recordWorkoutSet(30, 2, { status: 'done', result: { repetitions: 9, durationSeconds: null, weightKg: null } }, t.signal);
  await recordWorkoutSet(30, 2, { status: 'not_done' }, t.signal);
  await addExtraSet(30, 40, { repetitions: 6, durationSeconds: null, weightKg: 50 }, t.signal);
  await removeExtraSet(30, 9, t.signal);
  await saveWorkoutComment(30, '  Bien  ', t.signal);
  await saveWorkoutComment(30, '   ', t.signal);
  await saveExerciseComment(30, 40, '  Hombro  ', t.signal);
  await saveExerciseComment(30, 40, '', t.signal);
  await completeWorkout(30, t.signal);
  assert.equal(await discardWorkout(30, t.signal), undefined);
  assert.deepEqual(calls, [
    ['', 'POST', { routineId: 5 }],
    ['/30/sets/2', 'PUT', { status: 'done', repetitions: 9, durationSeconds: null, weightKg: null }],
    ['/30/sets/2', 'PUT', { status: 'not_done' }],
    ['/30/exercises/40/sets', 'POST', { repetitions: 6, durationSeconds: null, weightKg: 50 }],
    ['/30/sets/9', 'DELETE', undefined],
    ['/30/comment', 'PUT', { comment: 'Bien' }],
    ['/30/comment', 'PUT', { comment: null }],
    ['/30/exercises/40/comment', 'PUT', { comment: 'Hombro' }],
    ['/30/exercises/40/comment', 'PUT', { comment: null }],
    ['/30/complete', 'POST', undefined],
    ['/30', 'DELETE', undefined],
  ]);
  await assert.rejects(saveWorkoutComment(30, 'x'.repeat(2001), t.signal), error => error.status === 400);
  await assert.rejects(saveExerciseComment(30, 40, 'x'.repeat(2001), t.signal), error => error.status === 400);
  await assert.rejects(saveExerciseComment(30, 0, 'x', t.signal));
  assert.equal(calls.length, 11);
  // Un comentario de ejercicio vacío o ausente hace inválida la respuesta.
  for (const comment of ['  ', undefined]) assert.equal(isWorkout({ ...workout, exercises: [{ ...squat, comment }, plank] }), false);
});

test('US-015: muestra un mensaje propio para cada conflicto sin exponer el texto del servidor', async t => {
  const cases = [
    ['program-ended', /Vinculate con un entrenador/], ['routine-not-ready', /no dejó lista/], ['in-progress', /en curso/], ['nothing-done', /al menos una serie/],
    ['completed-today', /Ya completaste esta rutina hoy/], ['not-in-progress', /solo lectura/], ['otro', /estado del entrenamiento cambió/],
  ];
  for (const [code, message] of cases) {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'SQL interno', code }, { status: 409 }));
    await assert.rejects(startWorkout(5, t.signal), error => error.status === 409 && message.test(error.message) && !error.message.includes('SQL'));
  }
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('offline'); });
  await assert.rejects(recordWorkoutSet(30, 2, { status: 'not_done' }, t.signal), /no se pierde/);
  for (const [status, message] of [[400, /Revisá/], [401, /sesión venció/], [403, /permiso/], [404, /ya no está disponible/]]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json({}, { status }));
    await assert.rejects(getWorkout(30, t.signal), error => error.status === status && message.test(error.message));
  }
});

test('US-015: rechaza respuestas incoherentes con las reglas del entrenamiento', async t => {
  const invalid = [
    null, {}, { ...workout, passwordHash: 'x' }, { ...workout, status: 'terminado' }, { ...workout, endedAt: '2026-12-14T16:00:00Z' },
    { ...completed, durationSeconds: null }, { ...workout, exercises: [] },
    { ...workout, exercises: [{ ...squat, position: 2 }, plank] },
    { ...workout, exercises: [{ ...squat, sets: [squat.sets[1], squat.sets[0]] }, plank] },
    { ...workout, exercises: [{ ...squat, sets: [squat.sets[0]] }, plank] },
    { ...workout, exercises: [{ ...squat, sets: [...squat.sets, set(9, 3, { extra: false, status: 'done', repetitions: 2 })] }, plank] },
    { ...workout, exercises: [{ ...squat, sets: [...squat.sets, set(9, 3, { extra: true, status: 'pending' })] }, plank] },
    { ...workout, exercises: [{ ...squat, sets: [set(1, 1, { status: 'done', durationSeconds: 30 }), set(2, 2)] }, plank] },
    { ...workout, exercises: [squat, { ...plank, sets: [set(3, 1, { status: 'not_done', durationSeconds: 30 })] }] },
    { ...completed, exercises: [squat, plank] },
    { ...workout, comment: '' },
  ];
  for (const value of invalid) assert.equal(isWorkout(value), false, JSON.stringify(value));
  assert.equal(isWorkout(workout), true);
  assert.equal(isWorkout({ ...workout, exercises: [{ ...squat, sets: [...squat.sets, set(9, 3, { extra: true, status: 'done', repetitions: 4 })] }, plank] }), true);
  t.mock.method(globalThis, 'fetch', async () => Response.json(completed, { status: 201 }));
  await assert.rejects(startWorkout(5, t.signal), /no es válida/);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ...workout, id: 31 }));
  await assert.rejects(getWorkout(30, t.signal), /no es válida/);
  t.mock.method(globalThis, 'fetch', async () => Response.json(workout));
  await assert.rejects(completeWorkout(30, t.signal), /no es válida/);
  // Descartar espera 204 sin cuerpo; el estado abandonado ya no existe.
  t.mock.method(globalThis, 'fetch', async () => Response.json(workout));
  await assert.rejects(discardWorkout(30, t.signal), /no es válida/);
  assert.equal(isWorkout({ ...completed, status: 'abandoned' }), false);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ inProgress: completed, completedRoutineIds: [] }));
  await assert.rejects(getWorkoutsToday(t.signal), /no es válida/);
});

test('US-015: interpreta repeticiones, duración y peso escritos por el alumno', () => {
  assert.deepEqual(parseSetResult('repetitions', ' 10 ', '62,5'), { result: { repetitions: 10, durationSeconds: null, weightKg: 62.5 }, errors: {} });
  assert.deepEqual(parseSetResult('repetitions', '8', ''), { result: { repetitions: 8, durationSeconds: null, weightKg: null }, errors: {} });
  assert.deepEqual(parseSetResult('duration', '1:05', '0'), { result: { repetitions: null, durationSeconds: 65, weightKg: 0 }, errors: {} });
  assert.deepEqual(parseSetResult('duration', '45', '').result.durationSeconds, 45);
  for (const amount of ['', '0', '2.5', 'diez', '-3', '65536']) assert.ok(parseSetResult('repetitions', amount, '').errors.amount, amount);
  for (const amount of ['', '0:00', '1:75', 'x']) assert.ok(parseSetResult('duration', amount, '').errors.amount, amount);
  for (const weight of ['-1', '1,005', 'x', '1000000']) assert.ok(parseSetResult('repetitions', '8', weight).errors.weightKg, weight);
});

test('US-015: propone lo recomendado o lo ya registrado y resume el avance sobre lo prescrito', () => {
  assert.deepEqual(setResultDraft(squat, squat.sets[1]), { amount: '8', weight: '60,5' });
  assert.deepEqual(setResultDraft(squat, squat.sets[0]), { amount: '10', weight: '62,5' });
  assert.deepEqual(setResultDraft(plank), { amount: '0:45', weight: '' });
  assert.equal(setResultSummary(squat, squat.sets[0]), '10 rep. · 62,5 kg');
  assert.equal(setResultSummary(plank, set(3, 1, { status: 'done', durationSeconds: 75 })), '1:15 min');
  assert.equal(setResultSummary(squat, squat.sets[1]), 'Pendiente');
  assert.equal(setResultSummary(plank, plank.sets[0]), 'No realizada');
  // Las adicionales no cuentan dentro de lo prescrito.
  const withExtra = { ...workout, exercises: [{ ...squat, sets: [...squat.sets, set(9, 3, { extra: true, status: 'done', repetitions: 4 })] }, plank] };
  assert.deepEqual(workoutProgress(withExtra), { registered: 2, prescribed: 3, pending: 1 });
  assert.equal(formatElapsed(65), '1:05');
  assert.equal(formatElapsed(3725), '1:02:05');
  assert.equal(formatElapsed(-3), '0:00');
});

test('reporte al finalizar: duración, volumen, series y resultado por ejercicio', () => {
  const finished = {
    ...completed, durationSeconds: 3_570,
    exercises: [
      { ...squat, sets: [squat.sets[0], set(2, 2, { status: 'done', repetitions: 8, weightKg: 60 }), set(5, 3, { extra: true, status: 'done', repetitions: 6, weightKg: null })] },
      { ...plank, sets: [set(3, 1, { status: 'done', durationSeconds: 50, weightKg: 10 }), set(4, 2, { status: 'not_done' })] },
    ],
  };
  assert.deepEqual(workoutReport(finished), {
    minutes: 60, volumeKg: 1105, doneSets: 4, totalSets: 5,
    exercises: [
      // PR: 62,5 supera los 60 anteriores (60 los iguala). La plancha no tenía marca previa: la primera vez no cuenta.
      { id: 40, name: 'Sentadilla', sets: ['62,5 kg × 10', '60 kg × 8', '6 rep.'], record: 62.5 },
      { id: 41, name: 'Plancha', sets: ['10 kg × 50 s'], record: null },
    ],
  });
  assert.deepEqual(workoutReport({ ...finished, durationSeconds: 20, exercises: [{ ...plank, sets: [set(3, 1, { status: 'not_done' })] }] }),
    { minutes: 0, volumeKg: 0, doneSets: 0, totalSets: 1, exercises: [{ id: 41, name: 'Plancha', sets: [], record: null }] });
});

test('US-015: los botones − y + suben el peso de a 2,5 kg, las repeticiones de a 1 y el tiempo de a 5 segundos', () => {
  const cases = [
    ['repetitions', 'weight', '60', 1, '62,5'], ['repetitions', 'weight', '62,5', -1, '60'], ['repetitions', 'weight', '1,25', -1, '0'],
    ['repetitions', 'weight', '', 1, '2,5'], ['repetitions', 'weight', '', -1, ''], ['repetitions', 'weight', 'x', 1, '2,5'],
    ['repetitions', 'amount', '8', 1, '9'], ['repetitions', 'amount', '1', -1, '1'], ['repetitions', 'amount', '', 1, '1'],
    ['duration', 'amount', '0:45', 1, '0:50'], ['duration', 'amount', '1:00', -1, '0:55'], ['duration', 'amount', '5', -1, '0:05'], ['duration', 'amount', '', 1, '0:05'],
  ];
  for (const [type, field, value, direction, expected] of cases) assert.equal(stepSetValue(type, field, value, direction), expected, `${type} ${field} ${value} ${direction}`);
  // Lo que devuelve se interpreta igual que si el alumno lo escribiera.
  assert.deepEqual(parseSetResult('repetitions', stepSetValue('repetitions', 'amount', '7', 1), stepSetValue('repetitions', 'weight', '60', 1)).result, { repetitions: 8, durationSeconds: null, weightKg: 62.5 });
  // Faltan el músculo o el equipamiento: la respuesta no es válida.
  assert.equal(isWorkout({ ...workout, exercises: [{ ...squat, target: undefined }, plank] }), false);
  assert.equal(isWorkout({ ...workout, exercises: [{ ...squat, instructions: null }, plank] }), false);
  assert.equal(isWorkout({ ...workout, exercises: [{ ...squat, previousBestWeightKg: -1 }, plank] }), false);
});
