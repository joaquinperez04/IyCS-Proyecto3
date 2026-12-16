const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');

const clock = { today: () => '2027-06-15', now: () => new Date('2027-06-15T15:00:00Z') };

test('US-015: valida resultados por repeticiones o duración, sin exigir que coincidan con la recomendación', async () => {
  const { validateSetRecord, InvalidWorkoutSetError } = await import('../dist/workouts/domain/workout.js');
  assert.deepEqual(validateSetRecord('repetitions', { status: 'done', repetitions: 12, weightKg: 42.5 }, false), { status: 'done', repetitions: 12, durationSeconds: null, weightKg: 42.5 });
  assert.deepEqual(validateSetRecord('repetitions', { status: 'done', repetitions: 1 }, false), { status: 'done', repetitions: 1, durationSeconds: null, weightKg: null });
  assert.deepEqual(validateSetRecord('duration', { status: 'done', durationSeconds: 45, weightKg: 0 }, false), { status: 'done', repetitions: null, durationSeconds: 45, weightKg: 0 });
  for (const status of ['pending', 'not_done']) {
    assert.deepEqual(validateSetRecord('repetitions', { status }, false), { status, repetitions: null, durationSeconds: null, weightKg: null });
  }
  const invalid = [
    ['repetitions', { status: 'done' }, false, 'repetitions'],
    ['repetitions', { status: 'done', repetitions: 0 }, false, 'repetitions'],
    ['repetitions', { status: 'done', repetitions: 2.5 }, false, 'repetitions'],
    ['repetitions', { status: 'done', repetitions: '8' }, false, 'repetitions'],
    ['repetitions', { status: 'done', repetitions: 8, durationSeconds: 30 }, false, 'durationSeconds'],
    ['duration', { status: 'done', repetitions: 8 }, false, 'durationSeconds'],
    ['duration', { status: 'done', durationSeconds: 65536 }, false, 'durationSeconds'],
    ['repetitions', { status: 'done', repetitions: 8, weightKg: -1 }, false, 'weightKg'],
    ['repetitions', { status: 'done', repetitions: 8, weightKg: 1.005 }, false, 'weightKg'],
    ['repetitions', { status: 'not_done', repetitions: 8 }, false, 'status'],
    ['repetitions', { status: 'hecha' }, false, 'status'],
    // Una serie adicional existe porque se hizo: no puede quedar pendiente ni como no realizada.
    ['repetitions', { status: 'not_done' }, true, 'status'],
  ];
  for (const [type, input, extra, field] of invalid) {
    assert.throws(() => validateSetRecord(type, input, extra), (error) => error instanceof InvalidWorkoutSetError && Object.hasOwn(error.fieldErrors, field));
  }
});

test('US-015: el comentario es opcional, se recorta y tiene un límite', async () => {
  const { validateComment, InvalidWorkoutCommentError } = await import('../dist/workouts/domain/workout.js');
  assert.equal(validateComment('  Buen entrenamiento  '), 'Buen entrenamiento');
  assert.equal(validateComment('   '), null);
  assert.equal(validateComment(null), null);
  assert.equal(validateComment('a'.repeat(2000)), 'a'.repeat(2000));
  for (const value of ['a'.repeat(2001), 5, undefined, {}]) assert.throws(() => validateComment(value), InvalidWorkoutCommentError);
});

/** Repositorio en memoria que registra las operaciones. */
function fakeRepository(state) {
  const calls = [];
  return {
    calls,
    async withStudent(studentId, action) {
      calls.push(['lock-student', studentId]);
      return action({
        hasTrainer: async () => state.trainer,
        hasInProgress: async () => state.inProgress,
        activeRoutine: async (routineId) => { calls.push(['routine', routineId]); return state.routine; },
        completedOn: async (routineId, date) => { calls.push(['completed', routineId, date]); return state.completed; },
        insert: async (source, date, startedAt) => { calls.push(['insert', source.routineId, date, startedAt.toISOString()]); return 30; },
      });
    },
    async withWorkout(studentId, workoutId, action) {
      calls.push(['lock-workout', studentId, workoutId]);
      return action({
        status: state.status,
        findSet: async (id) => state.sets[id] ?? null,
        findExercise: async (id) => id === 40 ? { id: 40, measurementType: 'repetitions' } : null,
        updateSet: async (id, record, at) => calls.push(['update', id, record, at.toISOString()]),
        addSet: async (id, record, at) => calls.push(['add', id, record, at.toISOString()]),
        removeSet: async (set) => calls.push(['remove', set.id]),
        setComment: async (comment) => calls.push(['comment', comment]),
        setExerciseComment: async (id, comment) => calls.push(['exercise-comment', id, comment]),
        hasDoneSets: async () => state.doneSets ?? true,
        complete: async (at) => calls.push(['complete', at.toISOString()]),
        discard: async () => calls.push(['discard']),
      });
    },
    async find(studentId, workoutId) { calls.push(['find', studentId, workoutId]); return state.found ? { id: workoutId } : null; },
    async today() { return { inProgress: null, completedRoutineIds: [] }; },
    async closeIdle(since) { calls.push(['close-idle', since.toISOString()]); return 2; },
  };
}

test('US-015: iniciar exige entrenador o programa vigente, ningún entrenamiento en curso, rutina lista del programa activo y no completada hoy', async () => {
  const { Workouts } = await import('../dist/workouts/application/workouts.js');
  const { WorkoutConflictError, WorkoutRoutineNotFoundError } = await import('../dist/workouts/domain/workout.js');
  const routine = { programId: 4, routineId: 5, name: 'Día A', description: null, position: 1, ready: true, exercises: [{ setCount: 3 }] };
  const base = { trainer: true, inProgress: false, routine, completed: false, found: true };
  const planningCalls = [];
  let program = { endDate: '2027-06-14' };
  const planning = { get: async (id) => { planningCalls.push(id); return { program }; } };
  const cases = [
    [{ trainer: false }, 'program-ended'],
    [{ inProgress: true }, 'in-progress'],
    [{ routine: { ...routine, ready: false } }, 'routine-not-ready'],
    [{ routine: { ...routine, exercises: [] } }, 'routine-not-ready'],
    [{ completed: true }, 'completed-today'],
  ];
  for (const [change, code] of cases) {
    const repository = fakeRepository({ ...base, ...change });
    await assert.rejects(new Workouts(repository, planning, clock).start(2, 5), (error) => error instanceof WorkoutConflictError && error.code === code);
    assert.ok(!repository.calls.some(([name]) => name === 'insert'));
  }
  const missing = fakeRepository({ ...base, routine: null });
  await assert.rejects(new Workouts(missing, planning, clock).start(2, 5), WorkoutRoutineNotFoundError);
  // Sin entrenador: con el programa vencido o sin programa no inicia; mientras está vigente, sí (hasta el último día).
  program = null;
  await assert.rejects(new Workouts(fakeRepository({ ...base, trainer: false }), planning, clock).start(2, 5), (error) => error.code === 'program-ended');
  program = { endDate: '2027-06-15' };
  assert.deepEqual(await new Workouts(fakeRepository({ ...base, trainer: false }), planning, clock).start(2, 5), { id: 30 });
  const repository = fakeRepository(base);
  assert.deepEqual(await new Workouts(repository, planning, clock).start(2, 5), { id: 30 });
  // La fecha del entrenamiento es el día del gimnasio y el inicio queda registrado con el reloj.
  assert.deepEqual(repository.calls.find(([name]) => name === 'insert'), ['insert', 5, '2027-06-15', '2027-06-15T15:00:00.000Z']);
  assert.deepEqual(repository.calls.find(([name]) => name === 'completed'), ['completed', 5, '2027-06-15']);
  assert.ok(planningCalls.every((id) => id === 2) && planningCalls.length === cases.length + 4);
});

test('US-015: solo se modifica un entrenamiento en curso; las series prescritas no se quitan', async () => {
  const { Workouts } = await import('../dist/workouts/application/workouts.js');
  const { WorkoutConflictError, WorkoutSetNotFoundError, InvalidWorkoutSetError } = await import('../dist/workouts/domain/workout.js');
  const sets = {
    7: { id: 7, workoutExerciseId: 40, setNumber: 1, extra: false, measurementType: 'repetitions' },
    8: { id: 8, workoutExerciseId: 40, setNumber: 4, extra: true, measurementType: 'repetitions' },
  };
  const state = { status: 'in_progress', sets, found: true };
  const repository = fakeRepository(state);
  const service = new Workouts(repository, {}, clock);
  await service.recordSet(2, 30, 7, { status: 'done', repetitions: 10, weightKg: 20 });
  await service.addSet(2, 30, 40, { repetitions: 6 });
  await service.removeSet(2, 30, 8);
  await service.comment(2, 30, ' Me costó la última serie ');
  await service.exerciseComment(2, 30, 40, ' Dolor de hombro ');
  await service.exerciseComment(2, 30, 40, '  ');
  await service.complete(2, 30);
  assert.equal(await service.discard(2, 30), undefined);
  // Cierre automático: sin actividad desde 3 horas antes del reloj.
  assert.equal(await service.closeIdle(), 2);
  assert.deepEqual(repository.calls.filter(([name]) => !['lock-workout', 'find'].includes(name)), [
    ['update', 7, { status: 'done', repetitions: 10, durationSeconds: null, weightKg: 20 }, '2027-06-15T15:00:00.000Z'],
    ['add', 40, { status: 'done', repetitions: 6, durationSeconds: null, weightKg: null }, '2027-06-15T15:00:00.000Z'],
    ['remove', 8],
    ['comment', 'Me costó la última serie'],
    ['exercise-comment', 40, 'Dolor de hombro'],
    ['exercise-comment', 40, null],
    ['complete', '2027-06-15T15:00:00.000Z'],
    ['discard'],
    ['close-idle', '2027-06-15T12:00:00.000Z'],
  ]);
  // Sin ninguna serie realizada no se finaliza: se descarta.
  state.doneSets = false;
  const before = repository.calls.length;
  await assert.rejects(service.complete(2, 30), (error) => error instanceof WorkoutConflictError && error.code === 'nothing-done');
  assert.ok(repository.calls.slice(before).every(([name]) => name === 'lock-workout'));
  state.doneSets = true;
  await assert.rejects(service.exerciseComment(2, 30, 99, 'x'), WorkoutSetNotFoundError);
  await assert.rejects(service.removeSet(2, 30, 7), (error) => error instanceof WorkoutConflictError && error.code === 'not-extra');
  await assert.rejects(service.recordSet(2, 30, 99, { status: 'not_done' }), WorkoutSetNotFoundError);
  await assert.rejects(service.addSet(2, 30, 99, { repetitions: 6 }), WorkoutSetNotFoundError);
  await assert.rejects(service.recordSet(2, 30, 8, { status: 'not_done' }), InvalidWorkoutSetError);
  for (const status of ['completed']) {
    state.status = status;
    const before = repository.calls.length;
    for (const action of [() => service.recordSet(2, 30, 7, { status: 'not_done' }), () => service.addSet(2, 30, 40, { repetitions: 1 }),
      () => service.removeSet(2, 30, 8), () => service.comment(2, 30, 'x'), () => service.exerciseComment(2, 30, 40, 'x'),
      () => service.complete(2, 30), () => service.discard(2, 30)]) {
      await assert.rejects(action(), (error) => error instanceof WorkoutConflictError && error.code === 'not-in-progress');
    }
    assert.ok(repository.calls.slice(before).every(([name]) => name === 'lock-workout'));
  }
});

test('US-015: presentación toma la identidad de la sesión, valida cuerpos e identificadores y oculta fallos internos', async () => {
  const { WorkoutsController } = await import('../dist/workouts/presentation/workouts.controller.js');
  const { WorkoutConflictError, WorkoutNotFoundError, InvalidWorkoutSetError } = await import('../dist/workouts/domain/workout.js');
  const calls = [];
  const record = (name) => async (...args) => { calls.push([name, ...args]); return { ok: true }; };
  const controller = new WorkoutsController(Object.fromEntries(['today', 'get', 'start', 'recordSet', 'addSet', 'removeSet', 'comment', 'exerciseComment', 'complete', 'discard'].map((name) => [name, record(name)])));
  const request = { session: { userId: 2 } };
  await controller.today(request);
  await controller.get('30', request);
  await controller.start({ routineId: 5 }, request);
  await controller.recordSet('30', '7', { status: 'done', repetitions: 8, weightKg: 10 }, request);
  await controller.addSet('30', '40', { repetitions: 6 }, request);
  await controller.removeSet('30', '8', request);
  await controller.comment('30', { comment: null }, request);
  await controller.exerciseComment('30', '40', { comment: 'Hombro' }, request);
  await controller.complete('30', request);
  assert.equal(await controller.discard('30', request), undefined);
  assert.deepEqual(calls, [
    ['today', 2], ['get', 2, 30], ['start', 2, 5], ['recordSet', 2, 30, 7, { status: 'done', repetitions: 8, weightKg: 10 }],
    ['addSet', 2, 30, 40, { repetitions: 6 }], ['removeSet', 2, 30, 8], ['comment', 2, 30, null], ['exerciseComment', 2, 30, 40, 'Hombro'],
    ['complete', 2, 30], ['discard', 2, 30],
  ]);
  const badRequest = (error) => error.getStatus() === 400;
  for (const body of [null, [], {}, { routineId: '5' }, { routineId: 5, studentId: 3 }, { routineId: 0 }, { routineId: 1.5 }]) assert.throws(() => controller.start(body, request), badRequest);
  for (const body of [null, {}, { repetitions: 8 }, { status: 'done', extra: true }, { status: 'done', studentId: 3 }]) assert.throws(() => controller.recordSet('30', '7', body, request), badRequest);
  for (const body of [null, { status: 'done', repetitions: 8 }, { setNumber: 2 }]) assert.throws(() => controller.addSet('30', '40', body, request), badRequest);
  for (const body of [null, {}, { comment: 'x', other: 1 }]) {
    assert.throws(() => controller.comment('30', body, request), badRequest);
    assert.throws(() => controller.exerciseComment('30', '40', body, request), badRequest);
  }
  assert.throws(() => controller.exerciseComment('30', 'x', { comment: 'x' }, request), badRequest);
  for (const id of ['0', '-1', '1.5', 'x', '4294967296']) {
    assert.throws(() => controller.get(id, request), badRequest);
    assert.throws(() => controller.complete(id, request), badRequest);
    await assert.rejects(controller.discard(id, request), badRequest);
    assert.throws(() => controller.recordSet('30', id, { status: 'not_done' }, request), badRequest);
  }
  const failing = (error) => new WorkoutsController({ get: async () => { throw error; } });
  await assert.rejects(failing(new WorkoutNotFoundError()).get('30', request), (error) => error.getStatus() === 404);
  await assert.rejects(failing(new WorkoutConflictError('completed-today')).get('30', request), (error) => error.getStatus() === 409 && error.getResponse().code === 'completed-today');
  await assert.rejects(failing(new InvalidWorkoutSetError({ repetitions: 'x' })).get('30', request), (error) => error.getStatus() === 400 && error.getResponse().fieldErrors.repetitions === 'x');
  await assert.rejects(failing(new Error('SQL y credenciales')).get('30', request), (error) => error.getStatus() === 500 && !JSON.stringify(error.getResponse()).includes('SQL'));
});

test('US-015: HTTP y MySQL registran entrenamientos finalizados, descartados, cerrados por inactividad y concurrentes conservando la planificación copiada', { timeout: 60000 }, async (t) => {
  const { NestFactory } = await import('@nestjs/core');
  const { DataSource } = await import('typeorm');
  const { AppModule } = await import('../dist/app.module.js');
  const { UserSchema } = await import('../dist/users/infrastructure/typeorm-user.repository.js');
  const { hashPassword } = await import('../dist/users/infrastructure/hash-password.js');
  const { Clock } = await import('../dist/shared/clock.js');
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  await app.listen(0, '127.0.0.1');
  const db = app.get(DataSource), today = app.get(Clock).today();
  const accounts = [], plans = [], exercises = [];
  t.after(async () => {
    try {
      const students = accounts.map((account) => account.id);
      if (students.length) {
        await db.query('DELETE s FROM workout_sets s JOIN workout_exercises e ON e.id = s.workout_exercise_id JOIN workouts w ON w.id = e.workout_id WHERE w.student_id IN (?)', [students]);
        await db.query('DELETE e FROM workout_exercises e JOIN workouts w ON w.id = e.workout_id WHERE w.student_id IN (?)', [students]);
        await db.query('DELETE FROM workouts WHERE student_id IN (?)', [students]);
      }
      for (const plan of plans) {
        await db.query('DELETE e FROM routine_exercises e JOIN training_routines r ON r.id = e.routine_id JOIN training_programs p ON p.id = r.program_id WHERE p.plan_id = ?', [plan]);
        await db.query('DELETE r FROM training_routines r JOIN training_programs p ON p.id = r.program_id WHERE p.plan_id = ?', [plan]);
        await db.query('DELETE FROM training_programs WHERE plan_id = ?', [plan]);
        await db.query('DELETE FROM training_plans WHERE id = ?', [plan]);
      }
      if (students.length) await db.query('DELETE FROM trainer_assignments WHERE student_id IN (?)', [students]);
      for (const account of accounts) {
        await db.query("DELETE FROM sessions WHERE JSON_UNQUOTE(JSON_EXTRACT(data, '$.userId')) = ?", [String(account.id)]);
        await db.getRepository(UserSchema).delete({ id: account.id });
      }
      for (const id of exercises) await db.query('DELETE FROM exercises WHERE id = ?', [id]);
    } finally { await app.close(); }
  });

  const password = 'Clave123', passwordHash = await hashPassword(password);
  for (const role of ['student', 'student', 'student', 'trainer', 'admin']) {
    accounts.push(await db.getRepository(UserSchema).save({ firstName: 'Prueba', lastName: 'Entrenamiento', email: `workouts-${randomUUID()}@example.test`, role, passwordHash }));
  }
  const [student, other, unassigned, trainer] = accounts;
  for (const linked of [student, other]) await db.query('INSERT INTO trainer_assignments (student_id, trainer_id) VALUES (?, ?)', [linked.id, trainer.id]);
  const port = app.getHttpServer().address().port;
  const call = (path, cookie, method = 'GET', body) => fetch(`http://127.0.0.1:${port}/users/${path}`, {
    method, headers: { Origin: 'http://127.0.0.1:5173', ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const cookies = [];
  for (const account of accounts) {
    const response = await call('session', null, 'POST', { email: account.email, password });
    assert.equal(response.status, 200); await response.arrayBuffer();
    cookies.push(response.headers.getSetCookie().find((header) => /Path=\/users;/i.test(header)).split(';')[0]);
  }
  const [studentCookie, otherCookie, unassignedCookie, trainerCookie, adminCookie] = cookies;

  // Planificación: un programa activo con una rutina por repeticiones y duración, una sin preparar y otra lista.
  async function planningFor(account) {
    const { insertId: plan } = await db.query("INSERT INTO training_plans (student_id, name, objective) VALUES (?, 'Plan', 'Objetivo')", [account.id]);
    plans.push(plan);
    const { insertId: program } = await db.query(
      "INSERT INTO training_programs (plan_id, name, start_date, end_date, status, activated_at) VALUES (?, 'Programa', '2026-01-01', '2097-12-31', 'active', NOW(3))", [plan]);
    const routine = async (name, position, ready) => (await db.query(
      `INSERT INTO training_routines (program_id, name, description, position, ready_at) VALUES (?, ?, 'Descripción', ?, ${ready ? 'NOW(3)' : 'NULL'})`, [program, name, position])).insertId;
    return { plan, program, routineA: await routine('Día A', 1, true), routineB: await routine('Día B', 2, true), empty: await routine('Vacía', 3, false) };
  }
  for (const name of ['Sentadilla', 'Plancha']) {
    exercises.push((await db.query("INSERT INTO exercises (source, source_id, name, body_part, equipment, target, instructions) VALUES ('test', ?, ?, 'legs', 'body weight', 'quads', 'Instrucciones')", [randomUUID(), name])).insertId);
  }
  const mine = await planningFor(student), theirs = await planningFor(other);
  const prescribe = async (routine) => {
    await db.query(`INSERT INTO routine_exercises (routine_id, exercise_id, set_count, measurement_type, recommended_repetitions, recommended_duration_seconds, recommended_weight_kg, rest_seconds, recommended_rir)
      VALUES (?, ?, 3, 'repetitions', 8, NULL, 60.5, 90, 2), (?, ?, 2, 'duration', NULL, 45, NULL, 30, NULL)`, [routine, exercises[0], routine, exercises[1]]);
  };
  for (const routine of [mine.routineA, mine.routineB, theirs.routineA, theirs.routineB]) await prescribe(routine);

  // Permisos: sin sesión 401; entrenador y administrador no registran entrenamientos.
  assert.equal((await call('me/workouts/today')).status, 401);
  for (const cookie of [trainerCookie, adminCookie]) {
    assert.equal((await call('me/workouts/today', cookie)).status, 403);
    assert.equal((await call('me/workouts', cookie, 'POST', { routineId: mine.routineA })).status, 403);
  }
  // Sin entrenador vinculado: sin programa o con el programa vencido no se inicia; con el programa vigente, sí.
  let response = await call('me/workouts', unassignedCookie, 'POST', { routineId: mine.routineA });
  assert.equal(response.status, 409); assert.equal((await response.json()).code, 'program-ended');
  const alone = await planningFor(unassigned);
  await prescribe(alone.routineA);
  await db.query("UPDATE training_programs SET end_date = '2026-01-02' WHERE id = ?", [alone.program]);
  response = await call('me/workouts', unassignedCookie, 'POST', { routineId: alone.routineA });
  assert.equal(response.status, 409); assert.equal((await response.json()).code, 'program-ended');
  await db.query("UPDATE training_programs SET end_date = '2097-12-31' WHERE id = ?", [alone.program]);
  response = await call('me/workouts', unassignedCookie, 'POST', { routineId: alone.routineA });
  assert.equal(response.status, 201); await response.arrayBuffer();
  // Rutina ajena, inexistente o sin preparar.
  assert.equal((await call('me/workouts', studentCookie, 'POST', { routineId: theirs.routineA })).status, 404);
  assert.equal((await call('me/workouts', studentCookie, 'POST', { routineId: 4294967295 })).status, 404);
  response = await call('me/workouts', studentCookie, 'POST', { routineId: mine.empty });
  assert.equal(response.status, 409); assert.equal((await response.json()).code, 'routine-not-ready');

  response = await call('me/workouts/today', studentCookie);
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { inProgress: null, completedRoutineIds: [] });

  // Dos inicios simultáneos: solo uno queda en curso.
  const simultaneous = await Promise.all([mine.routineA, mine.routineB].map((routineId) => call('me/workouts', studentCookie, 'POST', { routineId })));
  assert.deepEqual(simultaneous.map((item) => item.status).sort(), [201, 409]);
  const bodies = await Promise.all(simultaneous.map((item) => item.json()));
  assert.equal(bodies.find((body, index) => simultaneous[index].status === 409).code, 'in-progress');
  let workout = bodies.find((body, index) => simultaneous[index].status === 201);
  assert.equal(Number((await db.query("SELECT COUNT(*) AS total FROM workouts WHERE student_id = ? AND status = 'in_progress'", [student.id]))[0].total), 1);
  // Se descarta para empezar el caso principal desde la rutina A.
  if (workout.routineId !== mine.routineA) {
    assert.equal((await call(`me/workouts/${workout.id}`, studentCookie, 'DELETE')).status, 204);
    response = await call('me/workouts', studentCookie, 'POST', { routineId: mine.routineA });
    assert.equal(response.status, 201);
    workout = await response.json();
  }
  // Inicio correcto: copia de la rutina, ejercicios en orden y una serie pendiente por cada prescrita.
  assert.equal(workout.status, 'in_progress');
  assert.equal(workout.workoutDate, today);
  assert.equal(workout.routineName, 'Día A'); assert.equal(workout.routinePosition, 1); assert.equal(workout.programId, mine.program);
  assert.equal(workout.endedAt, null); assert.equal(workout.durationSeconds, null); assert.equal(workout.comment, null);
  assert.deepEqual(workout.exercises.map((entry) => [entry.position, entry.exerciseName, entry.measurementType, entry.setCount, entry.sets.length]),
    [[1, 'Sentadilla', 'repetitions', 3, 3], [2, 'Plancha', 'duration', 2, 2]]);
  const [squat, plank] = workout.exercises;
  assert.deepEqual([squat.recommendedRepetitions, squat.recommendedWeightKg, squat.restSeconds, squat.recommendedRir], [8, 60.5, 90, 2]);
  assert.ok(workout.exercises.flatMap((entry) => entry.sets).every((set) => set.status === 'pending' && !set.extra && set.repetitions === null));
  assert.deepEqual(squat.sets.map((set) => set.setNumber), [1, 2, 3]);
  // No se puede iniciar otro mientras este siga en curso, ni siquiera la misma rutina.
  response = await call('me/workouts', studentCookie, 'POST', { routineId: mine.routineA });
  assert.equal(response.status, 409); assert.equal((await response.json()).code, 'in-progress');

  // Registro individual por serie: distinto de lo recomendado y sin tocar las demás.
  response = await call(`me/workouts/${workout.id}/sets/${squat.sets[0].id}`, studentCookie, 'PUT', { status: 'done', repetitions: 10, weightKg: 62.5 });
  assert.equal(response.status, 200);
  workout = await response.json();
  assert.deepEqual(workout.exercises[0].sets.map((set) => [set.status, set.repetitions, set.weightKg]), [['done', 10, 62.5], ['pending', null, null], ['pending', null, null]]);
  response = await call(`me/workouts/${workout.id}/sets/${squat.sets[1].id}`, studentCookie, 'PUT', { status: 'not_done' });
  assert.equal(response.status, 200);
  response = await call(`me/workouts/${workout.id}/sets/${plank.sets[0].id}`, studentCookie, 'PUT', { status: 'done', durationSeconds: 50 });
  assert.equal((await response.json()).exercises[1].sets[0].durationSeconds, 50);
  // El tipo de medida se respeta.
  assert.equal((await call(`me/workouts/${workout.id}/sets/${plank.sets[1].id}`, studentCookie, 'PUT', { status: 'done', repetitions: 5 })).status, 400);
  assert.equal((await call(`me/workouts/${workout.id}/sets/${squat.sets[2].id}`, studentCookie, 'PUT', { status: 'done', durationSeconds: 5 })).status, 400);
  // Serie adicional: se numera a continuación y no cambia la cantidad prescrita.
  response = await call(`me/workouts/${workout.id}/exercises/${squat.id}/sets`, studentCookie, 'POST', { repetitions: 6, weightKg: 50 });
  assert.equal(response.status, 201);
  workout = await response.json();
  assert.equal(workout.exercises[0].setCount, 3);
  assert.deepEqual(workout.exercises[0].sets.map((set) => [set.setNumber, set.extra, set.status]), [[1, false, 'done'], [2, false, 'not_done'], [3, false, 'pending'], [4, true, 'done']]);
  const extra = workout.exercises[0].sets[3];
  response = await call(`me/workouts/${workout.id}/exercises/${squat.id}/sets`, studentCookie, 'POST', { repetitions: 4 });
  workout = await response.json();
  // Quitar una adicional renumera las siguientes; una prescrita no se quita.
  response = await call(`me/workouts/${workout.id}/sets/${extra.id}`, studentCookie, 'DELETE');
  assert.equal(response.status, 200);
  workout = await response.json();
  assert.deepEqual(workout.exercises[0].sets.map((set) => [set.setNumber, set.extra, set.repetitions]), [[1, false, 10], [2, false, null], [3, false, null], [4, true, 4]]);
  response = await call(`me/workouts/${workout.id}/sets/${squat.sets[0].id}`, studentCookie, 'DELETE');
  assert.equal(response.status, 409); assert.equal((await response.json()).code, 'not-extra');
  // Comentario general.
  response = await call(`me/workouts/${workout.id}/comment`, studentCookie, 'PUT', { comment: '  Buena sesión  ' });
  assert.equal(response.status, 200);
  workout = await response.json();
  assert.equal(workout.comment, 'Buena sesión');
  assert.equal((await call(`me/workouts/${workout.id}/comment`, studentCookie, 'PUT', { comment: 'x'.repeat(2001) })).status, 400);
  // Comentario por ejercicio (US-015): se guarda solo en ese ejercicio.
  assert.equal(workout.exercises[0].comment, null);
  response = await call(`me/workouts/${workout.id}/exercises/${squat.id}/comment`, studentCookie, 'PUT', { comment: '  Molestia en la rodilla  ' });
  assert.equal(response.status, 200);
  workout = await response.json();
  assert.deepEqual(workout.exercises.map((entry) => entry.comment), ['Molestia en la rodilla', null]);
  assert.equal((await call(`me/workouts/${workout.id}/exercises/${squat.id}/comment`, studentCookie, 'PUT', { comment: 'x'.repeat(2001) })).status, 400);
  assert.equal((await call(`me/workouts/${workout.id}/exercises/999999999/comment`, studentCookie, 'PUT', { comment: 'x' })).status, 404);

  // Otro alumno no ve ni modifica el entrenamiento: responde como inexistente.
  assert.equal((await call(`me/workouts/${workout.id}`, otherCookie)).status, 404);
  for (const [path, method, body] of [
    [`me/workouts/${workout.id}/sets/${squat.sets[2].id}`, 'PUT', { status: 'not_done' }],
    [`me/workouts/${workout.id}/exercises/${squat.id}/sets`, 'POST', { repetitions: 1 }],
    [`me/workouts/${workout.id}/comment`, 'PUT', { comment: 'ajeno' }],
    [`me/workouts/${workout.id}/exercises/${squat.id}/comment`, 'PUT', { comment: 'ajeno' }],
    [`me/workouts/${workout.id}/complete`, 'POST'],
    [`me/workouts/${workout.id}`, 'DELETE'],
  ]) assert.equal((await call(path, otherCookie, method, body)).status, 404);
  // Una serie de otro entrenamiento no se acepta aunque exista.
  const otherWorkout = await (await call('me/workouts', otherCookie, 'POST', { routineId: theirs.routineA })).json();
  assert.equal((await call(`me/workouts/${workout.id}/sets/${otherWorkout.exercises[0].sets[0].id}`, studentCookie, 'PUT', { status: 'not_done' })).status, 404);

  // El entrenador cambia la planificación mientras tanto: el entrenamiento conserva su copia.
  await db.query('UPDATE routine_exercises SET set_count = 9, recommended_repetitions = 20, recommended_weight_kg = 99 WHERE routine_id = ? AND exercise_id = ?', [mine.routineA, exercises[0]]);
  await db.query("UPDATE training_routines SET name = 'Renombrada' WHERE id = ?", [mine.routineA]);
  await db.query("UPDATE exercises SET name = 'Nombre nuevo' WHERE id = ?", [exercises[0]]);

  // Retomar: lo registrado sigue ahí, tanto por /today como por id.
  const resumed = await (await call('me/workouts/today', studentCookie)).json();
  assert.deepEqual(resumed.inProgress, workout);
  assert.deepEqual(await (await call(`me/workouts/${workout.id}`, studentCookie)).json(), workout);
  assert.equal(workout.routineName, 'Día A'); assert.equal(workout.exercises[0].exerciseName, 'Sentadilla');
  assert.deepEqual([workout.exercises[0].setCount, workout.exercises[0].recommendedRepetitions, workout.exercises[0].recommendedWeightKg], [3, 8, 60.5]);

  // Completar: las pendientes pasan a no realizadas, se registra el cierre y queda de solo lectura.
  response = await call(`me/workouts/${workout.id}/complete`, studentCookie, 'POST');
  assert.equal(response.status, 200);
  const completed = await response.json();
  assert.equal(completed.status, 'completed');
  assert.ok(completed.endedAt && completed.durationSeconds >= 0);
  assert.deepEqual(completed.exercises.map((entry) => entry.sets.map((set) => set.status)), [['done', 'not_done', 'not_done', 'done'], ['done', 'not_done']]);
  assert.equal(completed.exercises[0].sets[0].repetitions, 10);
  // Cada serie que registró el alumno, realizada o no, guarda cuándo; las que cerró la finalización no.
  const recorded = await db.query('SELECT s.status, s.recorded_at IS NOT NULL AS recorded FROM workout_sets s JOIN workout_exercises e ON e.id = s.workout_exercise_id WHERE e.workout_id = ? ORDER BY e.position, s.set_number', [workout.id]);
  assert.deepEqual(recorded.map((row) => [row.status, Number(row.recorded)]), [['done', 1], ['not_done', 1], ['not_done', 0], ['done', 1], ['done', 1], ['not_done', 0]]);
  for (const [path, method, body] of [
    [`me/workouts/${workout.id}/sets/${squat.sets[2].id}`, 'PUT', { status: 'done', repetitions: 1 }],
    [`me/workouts/${workout.id}/exercises/${squat.id}/sets`, 'POST', { repetitions: 1 }],
    [`me/workouts/${workout.id}/sets/${extra.id}`, 'DELETE'],
    [`me/workouts/${workout.id}/comment`, 'PUT', { comment: 'tarde' }],
    [`me/workouts/${workout.id}/exercises/${squat.id}/comment`, 'PUT', { comment: 'tarde' }],
    [`me/workouts/${workout.id}/complete`, 'POST'],
    [`me/workouts/${workout.id}`, 'DELETE'],
  ]) {
    response = await call(path, studentCookie, method, body);
    assert.equal(response.status, 409); assert.equal((await response.json()).code, 'not-in-progress');
  }
  assert.deepEqual(await (await call(`me/workouts/${workout.id}`, studentCookie)).json(), completed);
  assert.deepEqual(await (await call('me/workouts/today', studentCookie)).json(), { inProgress: null, completedRoutineIds: [mine.routineA] });
  // La misma rutina no se completa dos veces en el día.
  response = await call('me/workouts', studentCookie, 'POST', { routineId: mine.routineA });
  assert.equal(response.status, 409); assert.equal((await response.json()).code, 'completed-today');

  // Sin ninguna serie realizada no se finaliza. Descartar borra todo y permite volver a empezar la rutina.
  let attempt = await (await call('me/workouts', studentCookie, 'POST', { routineId: mine.routineB })).json();
  response = await call(`me/workouts/${attempt.id}/complete`, studentCookie, 'POST');
  assert.equal(response.status, 409); assert.equal((await response.json()).code, 'nothing-done');
  await call(`me/workouts/${attempt.id}/sets/${attempt.exercises[0].sets[0].id}`, studentCookie, 'PUT', { status: 'done', repetitions: 8 });
  response = await call(`me/workouts/${attempt.id}`, studentCookie, 'DELETE');
  assert.equal(response.status, 204); assert.equal(await response.text(), '');
  assert.equal((await call(`me/workouts/${attempt.id}`, studentCookie)).status, 404);
  assert.equal((await call(`me/workouts/${attempt.id}`, studentCookie, 'DELETE')).status, 404);
  assert.equal(Number((await db.query('SELECT COUNT(*) AS total FROM workout_exercises WHERE workout_id = ?', [attempt.id]))[0].total), 0);
  assert.equal((await (await call('me/workouts/today', studentCookie)).json()).inProgress, null);
  response = await call('me/workouts', studentCookie, 'POST', { routineId: mine.routineB });
  assert.equal(response.status, 201);
  attempt = await response.json();
  await call(`me/workouts/${attempt.id}/sets/${attempt.exercises[0].sets[0].id}`, studentCookie, 'PUT', { status: 'done', repetitions: 8 });
  assert.equal((await call(`me/workouts/${attempt.id}/complete`, studentCookie, 'POST')).status, 200);
  assert.deepEqual((await (await call('me/workouts/today', studentCookie)).json()).completedRoutineIds, [mine.routineA, mine.routineB].sort((a, b) => a - b));

  // La planificación se elimina después: los entrenamientos se conservan con su copia.
  await db.query('DELETE FROM routine_exercises WHERE routine_id = ?', [mine.routineA]);
  await db.query('DELETE FROM training_routines WHERE id = ?', [mine.routineA]);
  await db.query('UPDATE training_programs SET deleted_at = NOW(3) WHERE plan_id = ?', [mine.plan]);
  await db.query('UPDATE training_plans SET deleted_at = NOW(3) WHERE id = ?', [mine.plan]);
  assert.deepEqual(await (await call(`me/workouts/${workout.id}`, studentCookie)).json(), completed);
  // US-018: un ejercicio que ya no está en ninguna rutina, pero sí en entrenamientos, no se elimina del catálogo.
  await db.query('DELETE FROM routine_exercises WHERE exercise_id = ?', [exercises[0]]);
  response = await call(`exercises/${exercises[0]}`, adminCookie, 'DELETE');
  assert.equal(response.status, 409);
  assert.equal(Number((await db.query('SELECT COUNT(*) AS total FROM exercises WHERE id = ?', [exercises[0]]))[0].total), 1);
  // Sin programa activo no se puede iniciar.
  assert.equal((await call('me/workouts', studentCookie, 'POST', { routineId: mine.routineB })).status, 404);
  // El otro alumno conserva su propio entrenamiento en curso.
  assert.equal((await (await call('me/workouts/today', otherCookie)).json()).inProgress.id, otherWorkout.id);

  // Cierre automático tras 3 horas sin registrar series: con una realizada se finaliza a la hora de esa serie.
  const { Workouts } = await import('../dist/workouts/application/workouts.js');
  const service = app.get(Workouts), otherSet = otherWorkout.exercises[0].sets[0].id;
  assert.equal((await call(`me/workouts/${otherWorkout.id}/sets/${otherSet}`, otherCookie, 'PUT', { status: 'done', repetitions: 5 })).status, 200);
  await db.query('UPDATE workouts SET started_at = started_at - INTERVAL 5 HOUR WHERE id = ?', [otherWorkout.id]);
  await service.closeIdle();
  assert.equal((await (await call(`me/workouts/${otherWorkout.id}`, otherCookie)).json()).status, 'in_progress');
  await db.query('UPDATE workout_sets SET recorded_at = recorded_at - INTERVAL 4 HOUR WHERE id = ?', [otherSet]);
  const [{ recordedAt }] = await db.query('SELECT recorded_at AS recordedAt FROM workout_sets WHERE id = ?', [otherSet]);
  await service.closeIdle();
  const closedIdle = await (await call(`me/workouts/${otherWorkout.id}`, otherCookie)).json();
  assert.equal(closedIdle.status, 'completed'); assert.equal(closedIdle.endedAt, recordedAt.toISOString());
  assert.deepEqual(closedIdle.exercises[0].sets.map((set) => set.status), ['done', 'not_done', 'not_done']);
  // Sin ninguna serie realizada se descarta.
  const idle = await (await call('me/workouts', otherCookie, 'POST', { routineId: theirs.routineB })).json();
  await db.query('UPDATE workouts SET started_at = started_at - INTERVAL 4 HOUR WHERE id = ?', [idle.id]);
  await service.closeIdle();
  assert.equal((await call(`me/workouts/${idle.id}`, otherCookie)).status, 404);
  assert.equal(Number((await db.query('SELECT COUNT(*) AS total FROM workout_exercises WHERE workout_id = ?', [idle.id]))[0].total), 0);
});

test('US-015: las migraciones 015 y 017 se pueden volver a ejecutar y MySQL rechaza datos incoherentes', { timeout: 30000 }, async (t) => {
  const { NestFactory } = await import('@nestjs/core');
  const { DataSource } = await import('typeorm');
  const { DatabaseModule } = await import('../dist/infrastructure/database/database.module.js');
  const { CreateWorkouts1792800000015 } = await import('../dist/infrastructure/database/migrations/1792800000015-create-workouts.js');
  const { WorkoutDiscard1792800000017 } = await import('../dist/infrastructure/database/migrations/1792800000017-workout-discard.js');
  const app = await NestFactory.createApplicationContext(DatabaseModule, { logger: false });
  const db = app.get(DataSource);
  const { insertId: studentId } = await db.query("INSERT INTO users (first_name, last_name, email, password_hash, role) VALUES ('M', 'Igración', ?, 'x', 'student')", [`migration-015-${randomUUID()}@example.test`]);
  const { insertId: planId } = await db.query("INSERT INTO training_plans (student_id, name, objective) VALUES (?, 'Plan', 'Objetivo')", [studentId]);
  const { insertId: programId } = await db.query("INSERT INTO training_programs (plan_id, name, start_date, end_date) VALUES (?, 'Programa', '2030-01-01', '2030-01-31')", [planId]);
  const { insertId: exerciseId } = await db.query("INSERT INTO exercises (source, source_id, name, body_part, equipment, target, instructions) VALUES ('test', ?, 'E', 'b', 'e', 't', 'i')", [randomUUID()]);
  t.after(async () => {
    try {
      await db.query('DELETE s FROM workout_sets s JOIN workout_exercises e ON e.id = s.workout_exercise_id JOIN workouts w ON w.id = e.workout_id WHERE w.student_id = ?', [studentId]);
      await db.query('DELETE e FROM workout_exercises e JOIN workouts w ON w.id = e.workout_id WHERE w.student_id = ?', [studentId]);
      await db.query('DELETE FROM workouts WHERE student_id = ?', [studentId]);
      await db.query('DELETE FROM training_programs WHERE id = ?', [programId]);
      await db.query('DELETE FROM training_plans WHERE id = ?', [planId]);
      await db.query('DELETE FROM users WHERE id = ?', [studentId]);
      await db.query('DELETE FROM exercises WHERE id = ?', [exerciseId]);
    } finally { await app.close(); }
  });
  const runner = db.createQueryRunner();
  try {
    await new CreateWorkouts1792800000015().up(runner);
    await new CreateWorkouts1792800000015().up(runner);
    await new WorkoutDiscard1792800000017().up(runner);
    await new WorkoutDiscard1792800000017().up(runner);
    const insertWorkout = (status, routineId, endedAt = status === 'in_progress' ? null : '2030-01-02 10:00:00') => runner.query(
      "INSERT INTO workouts (student_id, program_id, routine_id, routine_name, routine_position, status, workout_date, started_at, ended_at) VALUES (?, ?, ?, 'R', 1, ?, '2030-01-02', '2030-01-02 09:00:00', ?)",
      [studentId, programId, routineId, status, endedAt]);
    const duplicate = (error) => error.code === 'ER_DUP_ENTRY';
    const check = (error) => error.code === 'ER_CHECK_CONSTRAINT_VIOLATED';
    const { insertId: workoutId } = await insertWorkout('in_progress', 1);
    await assert.rejects(insertWorkout('in_progress', 2), duplicate);
    await insertWorkout('completed', 1);
    await assert.rejects(insertWorkout('completed', 1), duplicate);
    // El estado abandonado ya no existe.
    await assert.rejects(insertWorkout('abandoned', 1), check);
    await assert.rejects(insertWorkout('completed', 3, null), check);
    await assert.rejects(insertWorkout('terminado', 3), check);
    const { insertId: entryId } = await runner.query("INSERT INTO workout_exercises (workout_id, position, exercise_id, exercise_name, measurement_type, set_count) VALUES (?, 1, ?, 'E', 'repetitions', 2)", [workoutId, exerciseId]);
    await runner.query('INSERT INTO workout_sets (workout_exercise_id, set_number) VALUES (?, 1)', [entryId]);
    await assert.rejects(runner.query('INSERT INTO workout_sets (workout_exercise_id, set_number) VALUES (?, 1)', [entryId]), duplicate);
    await assert.rejects(runner.query("INSERT INTO workout_sets (workout_exercise_id, set_number, status, repetitions) VALUES (?, 2, 'not_done', 5)", [entryId]), check);
    await assert.rejects(runner.query("INSERT INTO workout_sets (workout_exercise_id, set_number, status, repetitions, duration_seconds) VALUES (?, 2, 'done', 5, 30)", [entryId]), check);
    // La clave foránea RESTRICT protege el catálogo aunque se intente borrar directamente.
    await assert.rejects(runner.query('DELETE FROM exercises WHERE id = ?', [exerciseId]), (error) => error.errno === 1451);
  } finally { await runner.release(); }
});
