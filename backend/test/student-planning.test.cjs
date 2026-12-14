const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');

const clock = { today: () => '2027-06-15', now: () => new Date('2027-06-15T15:00:00Z') };
/** Repositorio de programas en memoria con la transacción del plan. */
function programsOf(read, planId = 3) {
  return {
    activations: [],
    async withPlan(id, action) {
      assert.equal(id, planId);
      const rows = read();
      return action({
        programs: async () => rows.map((row) => ({ ...row })),
        activate: async (programId) => { this.activations.push(programId); Object.assign(rows.find((row) => row.id === programId), { status: 'active' }); },
      });
    },
  };
}

test('la consulta propia admite planificación incompleta y devuelve solo campos públicos', async () => {
  const { StudentPlanning } = await import('../dist/plans/application/student-planning.js');
  const plan = { id: 3, studentId: 2, name: 'Plan', objective: 'Objetivo' };
  const program = { id: 4, planId: 3, name: 'Programa', startDate: '2027-06-01', endDate: '2027-07-01', status: 'active', finishedOn: null };
  const routine = { id: 5, programId: 4, name: 'Rutina', description: null, position: 1, ready: true };
  let hasPlan = false, rows = [], hasRoutine = false;
  const programs = programsOf(() => { assert.ok(hasPlan); return rows; });
  const service = new StudentPlanning(
    { findByStudent: async id => { assert.equal(id, 2); return hasPlan ? [{ ...plan, deletedAt: null, private: 'no devolver' }] : []; } },
    programs,
    { findByProgram: async id => { assert.equal(id, 4); return hasRoutine ? [{ ...routine, private: 'no devolver' }] : []; } },
    { list: async () => { assert.fail('El resumen no consulta ejercicios'); } },
    clock,
  );
  assert.deepEqual(await service.get(2), { plan: null, program: null, routines: [] });
  hasPlan = true;
  assert.deepEqual(await service.get(2), { plan, program: null, routines: [] });
  // Los inactivos futuros y los finalizados no forman parte de la planificación vigente del alumno.
  rows = [{ ...program, id: 8, startDate: '2027-08-01', endDate: '2027-08-31', status: 'inactive' }, { ...program, id: 9, startDate: '2027-01-01', endDate: '2027-01-31', status: 'finished', finishedOn: '2027-02-01' }];
  assert.deepEqual(await service.get(2), { plan, program: null, routines: [] });
  assert.deepEqual(programs.activations, []);
  // Un inactivo que ya está en fecha se activa al consultar.
  rows.push({ ...program, status: 'inactive', private: 'no devolver' });
  assert.deepEqual(await service.get(2), { plan, program, routines: [] });
  assert.deepEqual(programs.activations, [4]);
  hasRoutine = true;
  assert.deepEqual(await service.get(2), { plan, program, routines: [routine] });
});

test('comprueba pertenencia antes de consultar indicaciones y distingue null de cero', async () => {
  const { StudentPlanning } = await import('../dist/plans/application/student-planning.js');
  const { TrainingRoutineNotFoundError } = await import('../dist/plans/domain/training-routine.js');
  const routine = { id: 5, programId: 4, name: 'Rutina', description: 'Descripción', position: 1, ready: false };
  const exercise = { id: 6, name: 'Press', bodyPart: 'chest', equipment: 'barbell', target: 'pectorals', instructions: 'Instrucciones' };
  const entry = { id: 7, routineId: 5, exerciseId: 6, setCount: 3, measurementType: 'repetitions', recommendedRepetitions: 8, recommendedDurationSeconds: null, recommendedWeightKg: null, restSeconds: 0, recommendedRir: null, exercise };
  let reads = 0, available = true, entries = [];
  const service = new StudentPlanning(
    { findByStudent: async () => available ? [{ id: 3, studentId: 2, name: 'Plan', objective: 'Objetivo' }] : [] },
    programsOf(() => [{ id: 4, planId: 3, name: 'Programa', startDate: '2027-06-01', endDate: '2027-07-01', status: 'active', finishedOn: null }]),
    { findByProgram: async () => [routine] },
    { list: async id => { assert.equal(id, 5); reads++; return entries; } },
    clock,
  );
  await assert.rejects(service.getRoutine(2, 99), TrainingRoutineNotFoundError);
  assert.equal(reads, 0);
  assert.deepEqual(await service.getRoutine(2, 5), { routine, exercises: [] });
  entries = [{ ...entry, private: 'no devolver', exercise: { ...exercise, source: 'privado', sourceId: 'privado' } }];
  assert.deepEqual(await service.getRoutine(2, 5), { routine, exercises: [entry] });
  available = false;
  await assert.rejects(service.getRoutine(2, 5), TrainingRoutineNotFoundError);
  assert.equal(reads, 2);
});

test('el historial propio delega en el repositorio con la identidad del alumno y oculta campos internos', async () => {
  const { StudentPlanning } = await import('../dist/plans/application/student-planning.js');
  const { TrainingProgramNotFoundError } = await import('../dist/plans/domain/training-routine.js');
  const entry = { id: 4, planId: 3, name: 'Programa', startDate: '2027-01-01', endDate: '2027-01-31', status: 'finished', finishedOn: '2027-01-20', planName: 'Plan', deleted: false };
  const calls = [];
  const service = new StudentPlanning(
    { findByStudent: async () => assert.fail('El historial no depende del plan actual') },
    {
      history: async (studentId) => { calls.push(['history', studentId]); return [{ ...entry, activatedAt: 'interno', studentId: 2 }]; },
      historyRoutines: async (programId) => { calls.push(['routines', programId]); return []; },
    },
    {}, {}, clock,
  );
  assert.deepEqual(await service.history(2), [entry]);
  assert.deepEqual(await service.historyProgram(2, 4), { program: entry, routines: [] });
  await assert.rejects(service.historyProgram(2, 5), TrainingProgramNotFoundError);
  assert.deepEqual(calls.filter(([name]) => name === 'routines'), [['routines', 4]]);
  assert.ok(calls.filter(([name]) => name === 'history').every(([, id]) => id === 2));
});

test('presentación toma la identidad de la sesión, valida identificadores y oculta fallos internos', async () => {
  const { StudentPlanningController } = await import('../dist/plans/presentation/student-planning.controller.js');
  const { TrainingRoutineNotFoundError } = await import('../dist/plans/domain/training-routine.js');
  const calls = [];
  const record = async (...args) => calls.push(args);
  const controller = new StudentPlanningController({ get: record, getRoutine: record, history: record, historyProgram: record });
  const request = { session: { userId: 2 }, query: { studentId: 99, routineId: 99 } };
  await controller.get(request);
  await controller.getRoutine('5', request);
  await controller.history(request);
  await controller.historyProgram('6', request);
  assert.deepEqual(calls, [[2], [2, 5], [2], [2, 6]]);
  for (const id of ['0', '-1', '1.5', 'x', '4294967296', '9007199254740993']) {
    assert.throws(() => controller.getRoutine(id, request), error => error.getStatus() === 400);
    assert.throws(() => controller.historyProgram(id, request), error => error.getStatus() === 400);
  }
  const { TrainingProgramNotFoundError } = await import('../dist/plans/domain/training-routine.js');
  const missing = new StudentPlanningController({ historyProgram: async () => { throw new TrainingProgramNotFoundError(); } });
  await assert.rejects(missing.historyProgram('5', request), error => error.getStatus() === 404);
  let failure = new TrainingRoutineNotFoundError();
  const broken = new StudentPlanningController({ get: async () => { throw failure; }, getRoutine: async () => { throw failure; } });
  await assert.rejects(broken.getRoutine('5', request), error => error.getStatus() === 404);
  failure = new Error('SQL y credenciales');
  for (const action of [() => broken.get(request), () => broken.getRoutine('5', request)]) {
    await assert.rejects(action(), error => error.getStatus() === 500 && !JSON.stringify(error.getResponse()).includes('SQL'));
  }
});

test('HTTP y MySQL permiten consultar solo la planificación propia sin conceder escrituras', { timeout: 30000 }, async t => {
  const { NestFactory } = await import('@nestjs/core');
  const { DataSource } = await import('typeorm');
  const { AppModule } = await import('../dist/app.module.js');
  const { UserSchema } = await import('../dist/users/infrastructure/typeorm-user.repository.js');
  const { TrainingPlanSchema } = await import('../dist/plans/infrastructure/typeorm-training-plan.repository.js');
  const { TrainingProgramSchema } = await import('../dist/plans/infrastructure/typeorm-training-program.repository.js');
  const { TrainingRoutineSchema, routine: storedRoutine } = await import('../dist/plans/infrastructure/typeorm-training-routine.repository.js');
  const { RoutineExerciseSchema } = await import('../dist/plans/infrastructure/typeorm-routine-exercise.repository.js');
  const { ExerciseSchema } = await import('../dist/plans/infrastructure/typeorm-exercise.repository.js');
  const { hashPassword } = await import('../dist/users/infrastructure/hash-password.js');
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  await app.listen(0, '127.0.0.1');
  const db = app.get(DataSource), accounts = [], plans = [], programs = [], routines = [];
  let exercise;
  t.after(async () => {
    try {
      for (const routine of routines) { await db.getRepository(RoutineExerciseSchema).delete({ routineId: routine.id }); await db.getRepository(TrainingRoutineSchema).delete({ id: routine.id }); }
      for (const program of programs) await db.getRepository(TrainingProgramSchema).delete({ id: program.id });
      for (const plan of plans) await db.getRepository(TrainingPlanSchema).delete({ id: plan.id });
      for (const account of accounts) {
        await db.query("DELETE FROM sessions WHERE JSON_UNQUOTE(JSON_EXTRACT(data, '$.userId')) = ?", [String(account.id)]);
        await db.getRepository(UserSchema).delete({ id: account.id });
      }
      if (exercise) await db.getRepository(ExerciseSchema).delete({ id: exercise.id });
    } finally { await app.close(); }
  });
  const password = 'Clave123', passwordHash = await hashPassword(password);
  for (const role of ['student', 'student', 'trainer', 'admin']) accounts.push(await db.getRepository(UserSchema).save({ firstName: 'Prueba', lastName: 'Planificación', email: `student-planning-${randomUUID()}@example.test`, role, passwordHash }));
  const [student, otherStudent] = accounts;
  const call = (path, cookie, method = 'GET', body) => fetch(`http://127.0.0.1:${app.getHttpServer().address().port}/users/${path}`, {
    method, headers: { Origin: 'http://127.0.0.1:5173', ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const cookies = [];
  for (const account of accounts) {
    const response = await call('session', null, 'POST', { email: account.email, password });
    assert.equal(response.status, 200); await response.arrayBuffer();
    cookies.push(response.headers.getSetCookie().find(header => /Path=\/users;/i.test(header)).split(';')[0]);
  }
  const [studentCookie, otherCookie, trainerCookie, adminCookie] = cookies;
  for (const path of ['me/planning', 'me/planning/routines/1']) {
    assert.equal((await call(path)).status, 401);
    for (const cookie of [trainerCookie, adminCookie]) assert.equal((await call(path, cookie)).status, 403);
  }
  let response = await call('me/planning', studentCookie);
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { plan: null, program: null, routines: [] });
  assert.equal((await call('me/planning/routines/1', studentCookie)).status, 404);
  const { deletedAt, ...plan } = await db.getRepository(TrainingPlanSchema).save({ studentId: student.id, name: 'Plan prueba', objective: 'Objetivo' }); plans.push(plan);
  assert.deepEqual(await (await call('me/planning', studentCookie)).json(), { plan, program: null, routines: [] });
  const future = await db.getRepository(TrainingProgramSchema).save({ planId: plan.id, name: 'Programa futuro', startDate: '2098-01-01', endDate: '2098-02-01' }); programs.push(future);
  // El alumno no ve los programas inactivos.
  assert.deepEqual(await (await call('me/planning', studentCookie)).json(), { plan, program: null, routines: [] });
  const saved = await db.getRepository(TrainingProgramSchema).save({ planId: plan.id, name: 'Programa vigente', startDate: '2026-01-01', endDate: '2097-12-31' }); programs.push(saved);
  // Con la fecha de inicio cumplida, se activa al consultar.
  const program = { id: saved.id, planId: plan.id, name: 'Programa vigente', startDate: '2026-01-01', endDate: '2097-12-31', status: 'active', finishedOn: null };
  assert.deepEqual(await (await call('me/planning', studentCookie)).json(), { plan, program, routines: [] });
  routines.push(...(await db.getRepository(TrainingRoutineSchema).save([{ programId: program.id, name: 'Rutina', description: 'Descripción', position: 1, readyAt: new Date() }, { programId: program.id, name: 'Rutina vacía', description: null, position: 2, readyAt: null }])).map(storedRoutine));
  const [routine, emptyRoutine] = routines;
  assert.deepEqual(await (await call('me/planning', studentCookie)).json(), { plan, program, routines });
  assert.deepEqual(await (await call('me/planning/routines/' + emptyRoutine.id, studentCookie)).json(), { routine: emptyRoutine, exercises: [] });
  const marker = randomUUID();
  exercise = await db.getRepository(ExerciseSchema).save({ source: 'test', sourceId: marker, name: marker, bodyPart: 'chest', equipment: 'barbell', target: 'pectorals', instructions: 'Instrucciones de prueba' });
  const entries = await db.getRepository(RoutineExerciseSchema).save([
    { routineId: routine.id, exerciseId: exercise.id, setCount: 3, recommendedRepetitions: 8, recommendedWeightKg: null, restSeconds: null, recommendedRir: null },
    { routineId: routine.id, exerciseId: exercise.id, setCount: 2, recommendedRepetitions: 10, recommendedWeightKg: 0, restSeconds: 0, recommendedRir: 0 },
    { routineId: routine.id, exerciseId: exercise.id, setCount: 3, measurementType: 'duration', recommendedRepetitions: null, recommendedDurationSeconds: 40, recommendedWeightKg: null, restSeconds: 20, recommendedRir: null },
  ]);
  const { source, sourceId, ...publicExercise } = exercise;
  response = await call('me/planning/routines/' + routine.id, studentCookie);
  assert.equal(response.status, 200);
  // El alumno ve el día, si la rutina está lista y la indicación por repeticiones o por duración.
  assert.deepEqual(await response.json(), { routine, exercises: entries.map(entry => ({ measurementType: 'repetitions', recommendedDurationSeconds: null, ...entry, exercise: publicExercise })) });
  assert.deepEqual(await (await call('me/planning?studentId=' + student.id, otherCookie)).json(), { plan: null, program: null, routines: [] });
  assert.equal((await call('me/planning/routines/' + routine.id + '?studentId=' + student.id, otherCookie)).status, 404);
  const otherPlan = await db.getRepository(TrainingPlanSchema).save({ studentId: otherStudent.id, name: 'Plan ajeno', objective: 'Objetivo' }); plans.push(otherPlan);
  const otherProgram = await db.getRepository(TrainingProgramSchema).save({ planId: otherPlan.id, name: 'Programa ajeno', startDate: '2026-01-01', endDate: '2026-02-01' }); programs.push(otherProgram);
  const otherRoutine = await db.getRepository(TrainingRoutineSchema).save({ programId: otherProgram.id, name: 'Rutina ajena', description: null, position: 1 }); routines.push(otherRoutine);
  assert.equal((await call('me/planning/routines/' + otherRoutine.id, studentCookie)).status, 404);
  for (const id of ['0', '-1', '1.5', 'texto', '4294967296']) assert.equal((await call('me/planning/routines/' + id, studentCookie)).status, 400);
  const trainerRoutes = [
    [`students/${student.id}/plans`, 'POST', { name: 'Otro', objective: 'Objetivo' }],
    [`students/${student.id}/plans/${plan.id}`, 'PUT', { name: 'Editar', objective: 'Objetivo' }],
    [`students/${student.id}/plans/${plan.id}`, 'DELETE'],
    [`students/${student.id}/plans/${plan.id}/programs`, 'POST', { name: 'Otro', startDate: '2026-01-01', endDate: '2026-02-01' }],
    [`students/${student.id}/plans/${plan.id}/programs/${program.id}/routines`, 'POST', { name: 'Otra' }],
    [`students/${student.id}/plans/${plan.id}/programs/${program.id}/routines/${routine.id}`, 'PUT', { name: 'Otra' }],
    [`students/${student.id}/plans/${plan.id}/programs/${program.id}/routines/${routine.id}/exercises`, 'POST', { exerciseId: exercise.id, setCount: 1, recommendedRepetitions: 1 }],
    [`students/${student.id}/plans/${plan.id}/programs/${program.id}/routines/${routine.id}/exercises/${entries[0].id}`, 'PUT', { setCount: 1, recommendedRepetitions: 1 }],
  ];
  for (const [path, method, body] of trainerRoutes) assert.equal((await call(path, studentCookie, method, body)).status, 403);
  assert.deepEqual(await (await call('me/planning/history', studentCookie)).json(), []);
  // Igual que al eliminar el plan desde la aplicación, sus programas quedan eliminados con él.
  await db.getRepository(TrainingPlanSchema).softDelete({ id: plan.id });
  await db.query('UPDATE training_programs SET deleted_at = CURRENT_TIMESTAMP(3) WHERE plan_id = ? AND deleted_at IS NULL', [plan.id]);
  assert.deepEqual(await (await call('me/planning', studentCookie)).json(), { plan: null, program: null, routines: [] });
  // El historial muestra el programa que llegó a usarse, como eliminado y con su contenido; el que nunca se activó no aparece.
  response = await call('me/planning/history', studentCookie);
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), [{ ...program, planName: 'Plan prueba', deleted: true }]);
  const detail = await (await call('me/planning/history/' + program.id, studentCookie)).json();
  assert.deepEqual(detail.program, { ...program, planName: 'Plan prueba', deleted: true });
  assert.deepEqual(detail.routines.map((item) => [item.name, item.exercises.length]), [['Rutina', 3], ['Rutina vacía', 0]]);
  for (const id of [future.id, otherProgram.id]) assert.equal((await call('me/planning/history/' + id, studentCookie)).status, 404);
  for (const cookie of [trainerCookie, adminCookie]) assert.equal((await call('me/planning/history', cookie)).status, 403);
  for (const id of ['0', 'x', '4294967296']) assert.equal((await call('me/planning/history/' + id, studentCookie)).status, 400);

  // Con un plan nuevo que solo tiene un programa finalizado y uno inactivo futuro, no hay programa activo.
  const newPlan = await db.getRepository(TrainingPlanSchema).save({ studentId: student.id, name: 'Plan nuevo', objective: 'Objetivo' }); plans.push(newPlan);
  const { insertId: finishedId } = await db.query("INSERT INTO training_programs (plan_id, name, start_date, end_date, status, activated_at, finished_at, finished_on) VALUES (?, 'Terminado', '2026-01-01', '2026-02-28', 'finished', NOW(3), NOW(3), '2026-02-20')", [newPlan.id]);
  const { insertId: laterId } = await db.query("INSERT INTO training_programs (plan_id, name, start_date, end_date) VALUES (?, 'Más adelante', '2098-03-01', '2098-03-31')", [newPlan.id]);
  programs.push({ id: finishedId }, { id: laterId });
  const { deletedAt: _, ...publicNewPlan } = newPlan;
  assert.deepEqual(await (await call('me/planning', studentCookie)).json(), { plan: publicNewPlan, program: null, routines: [] });
  assert.equal((await db.query('SELECT status FROM training_programs WHERE id = ?', [laterId]))[0].status, 'inactive');
  const finishedEntry = { id: finishedId, planId: newPlan.id, name: 'Terminado', startDate: '2026-01-01', endDate: '2026-02-28', status: 'finished', finishedOn: '2026-02-20', planName: 'Plan nuevo', deleted: false };
  response = await call('me/planning/history', studentCookie);
  assert.deepEqual((await response.json()).sort((a, b) => a.id - b.id), [{ ...program, planName: 'Plan prueba', deleted: true }, finishedEntry].sort((a, b) => a.id - b.id));
  assert.deepEqual(await (await call('me/planning/history/' + finishedId, studentCookie)).json(), { program: finishedEntry, routines: [] });
  assert.equal((await call('me/planning/history/' + laterId, studentCookie)).status, 404);
  // Otro alumno no ve ni puede abrir el historial ajeno.
  assert.deepEqual(await (await call('me/planning/history?studentId=' + student.id, otherCookie)).json(), []);
  for (const id of [program.id, finishedId]) assert.equal((await call('me/planning/history/' + id, otherCookie)).status, 404);
  assert.equal((await call('me/planning/routines/' + routine.id, studentCookie)).status, 404);
  assert.equal(await db.getRepository(RoutineExerciseSchema).countBy({ routineId: routine.id }), 3);
});
