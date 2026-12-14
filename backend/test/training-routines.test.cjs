const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');

test('la rutina tiene nombre libre obligatorio y descripción opcional con límites Unicode', async () => {
  const { validateTrainingRoutine: validate, InvalidTrainingRoutineError } = await import('../dist/plans/domain/training-routine.js');
  const createTrainingRoutine = (_programId, input) => validate(input);
  for (const description of [undefined, null, '', '  \n ']) assert.deepEqual(createTrainingRoutine(2, { name: ' Push / libre ', description }), { name: 'Push / libre', description: null });
  assert.equal(createTrainingRoutine(2, { name: 'Rutina', description: ' Texto\nlibre ' }).description, 'Texto\nlibre');
  assert.equal([...createTrainingRoutine(2, { name: '\u{10400}'.repeat(200), description: '\u{10400}'.repeat(5000) }).description].length, 5000);
  for (const [name, description, field] of [[' ', null, 'name'], ['x'.repeat(201), null, 'name'], ['Rutina', 'x'.repeat(5001), 'description']]) assert.throws(() => createTrainingRoutine(2, { name, description }), (error) => error instanceof InvalidTrainingRoutineError && Boolean(error.fieldErrors[field]));
});

test('una rutina solo puede quedar lista si contiene al menos un ejercicio', async () => {
  const { assertCanBeReady, EmptyRoutineError } = await import('../dist/plans/domain/training-routine.js');
  for (const count of [1, 12]) assertCanBeReady(count);
  assert.throws(() => assertCanBeReady(0), (error) => error instanceof EmptyRoutineError && /al menos un ejercicio/u.test(error.message));
});

test('los casos de uso comprueban el programa autorizado antes de consultar o guardar y proyectan solo datos públicos', async () => {
  const { TrainingRoutines } = await import('../dist/plans/application/training-routines.js');
  const { PlanAccessError } = await import('../dist/plans/application/training-plans.js');
  const { TrainingProgramNotFoundError, InvalidTrainingRoutineError } = await import('../dist/plans/domain/training-routine.js');
  let allowed = true, exists = true, reads = 0, writes = 0;
  const saved = { id: 5, programId: 4, name: 'Push', description: null, position: 1, ready: false };
  const service = new TrainingRoutines({
    findByProgram: async (id) => { assert.equal(id, 4); reads++; return [{ ...saved, internal: true }]; },
    create: async (programId, details) => { assert.equal(programId, 4); assert.deepEqual(details, { name: 'Push', description: null }); writes++; return { ...saved, internal: true }; },
  }, { list: async (...args) => { assert.deepEqual(args, [1, 2, 3]); if (!allowed) throw new PlanAccessError(); return exists ? [{ id: 4 }] : []; } });
  assert.deepEqual(await service.list(1, 2, 3, 4), [saved]);
  assert.deepEqual(await service.create(1, 2, 3, 4, { name: ' Push ' }), saved);
  allowed = false;
  await assert.rejects(service.list(1, 2, 3, 4), PlanAccessError);
  await assert.rejects(service.create(1, 2, 3, 4, { name: 'Push' }), PlanAccessError);
  allowed = true; exists = false;
  await assert.rejects(service.list(1, 2, 3, 4), TrainingProgramNotFoundError);
  await assert.rejects(service.create(1, 2, 3, 4, { name: 'Push' }), TrainingProgramNotFoundError);
  exists = true;
  await assert.rejects(service.create(1, 2, 3, 4, { name: '' }), InvalidTrainingRoutineError);
  assert.equal(reads, 1); assert.equal(writes, 1);
});

test('el controlador valida campos e identificadores, usa la sesión y oculta errores internos', async () => {
  const { TrainingRoutinesController } = await import('../dist/plans/presentation/training-routines.controller.js');
  const { PlanAccessError } = await import('../dist/plans/application/training-plans.js');
  const { TrainingPlanNotFoundError } = await import('../dist/plans/domain/training-plan.js');
  const { TrainingProgramNotFoundError, TrainingRoutineNotFoundError, InvalidTrainingRoutineError } = await import('../dist/plans/domain/training-routine.js');
  const calls = [], req = { session: { userId: 1 }, query: { trainerId: 99 } };
  const record = async (...args) => { calls.push(args); };
  const controller = new TrainingRoutinesController({ list: record, create: record, update: record, markReady: record, remove: record });
  for (const id of ['x', '0', '-1', '1.2', '4294967296']) for (const ids of [[id, '3', '4'], ['2', id, '4'], ['2', '3', id]]) assert.throws(() => controller.list(...ids, req), (error) => error.getStatus() === 400);
  for (const body of [null, [], {}, { name: 1 }, { name: 'Push', description: 2 }, ...['trainerId', 'studentId', 'planId', 'programId', 'id', 'dayNumber', 'exercises'].map((field) => ({ name: 'Push', [field]: 1 }))]) assert.throws(() => controller.create('2', '3', '4', body, req), (error) => error.getStatus() === 400);
  await controller.list('2', '3', '4', req);
  await controller.create('2', '3', '4', { name: 'Push' }, req);
  await controller.update('2', '3', '4', '5', { name: 'Push' }, req);
  assert.deepEqual(calls, [[1, 2, 3, 4], [1, 2, 3, 4, { name: 'Push', description: undefined }], [1, 2, 3, 4, 5, { name: 'Push', description: undefined }]]);
  assert.throws(() => controller.update('2', '3', '4', 'x', { name: 'Push' }, req), (error) => error.getStatus() === 400);
  assert.throws(() => controller.markReady('2', '3', '4', '0', req), (error) => error.getStatus() === 400);
  await assert.rejects(controller.remove('2', '3', '4', 'x', req), (error) => error.getStatus() === 400);
  calls.length = 0;
  await controller.markReady('2', '3', '4', '5', req);
  assert.equal(await controller.remove('2', '3', '4', '5', req), undefined);
  assert.deepEqual(calls, [[1, 2, 3, 4, 5], [1, 2, 3, 4, 5]]);
  const { EmptyRoutineError } = await import('../dist/plans/domain/training-routine.js');
  const { TrainingProgramStateError } = await import('../dist/plans/domain/training-program.js');
  for (const error of [new EmptyRoutineError(), new TrainingProgramStateError('Solo lectura')]) {
    await assert.rejects(new TrainingRoutinesController({ markReady: async () => { throw error; } }).markReady('2', '3', '4', '5', req), (failure) => failure.getStatus() === 409 && failure.getResponse().message === error.message);
  }
  assert.throws(() => controller.update('2', '3', '4', '5', { name: 'Push', programId: 9 }, req), (error) => error.getStatus() === 400);
  for (const [error, status] of [[new PlanAccessError('Sin permiso'), 403], [new TrainingPlanNotFoundError(), 404], [new TrainingProgramNotFoundError(), 404], [new TrainingRoutineNotFoundError(), 404], [new InvalidTrainingRoutineError({ name: 'Inválido' }), 400], [new Error('SQL y credenciales'), 500]]) await assert.rejects(new TrainingRoutinesController({ list: async () => { throw error; } }).list('2', '3', '4', req), (failure) => failure.getStatus() === status && !JSON.stringify(failure.getResponse()).includes('SQL'));
});

test('editar autoriza primero, valida sin escribir y conserva la identidad de la rutina', async () => {
  const { TrainingRoutines } = await import('../dist/plans/application/training-routines.js');
  const { PlanAccessError } = await import('../dist/plans/application/training-plans.js');
  const { InvalidTrainingRoutineError, TrainingRoutineNotFoundError } = await import('../dist/plans/domain/training-routine.js');
  let allowed = true, found = true;
  const calls = [];
  const service = new TrainingRoutines({ update: async (...args) => { calls.push(args); return found ? { id: 5, programId: 4, ...args[2], position: 2, ready: true, internal: true } : null; } },
    { list: async (...args) => { assert.deepEqual(args, [1, 2, 3]); if (!allowed) throw new PlanAccessError(); return [{ id: 4 }]; } });
  assert.deepEqual(await service.update(1, 2, 3, 4, 5, { name: ' Push ', description: '  ' }), { id: 5, programId: 4, name: 'Push', description: null, position: 2, ready: true });
  assert.deepEqual(calls, [[5, 4, { name: 'Push', description: null }]]);
  allowed = false;
  await assert.rejects(service.update(1, 2, 3, 4, 5, { name: 'Push' }), PlanAccessError);
  allowed = true;
  await assert.rejects(service.update(1, 2, 3, 4, 5, { name: '' }), InvalidTrainingRoutineError);
  assert.equal(calls.length, 1);
  found = false;
  await assert.rejects(service.update(1, 2, 3, 4, 5, { name: 'Push' }), TrainingRoutineNotFoundError);
});

test('marcar como lista y eliminar autorizan primero y distinguen rutinas inexistentes', async () => {
  const { TrainingRoutines } = await import('../dist/plans/application/training-routines.js');
  const { PlanAccessError } = await import('../dist/plans/application/training-plans.js');
  const { EmptyRoutineError, TrainingRoutineNotFoundError } = await import('../dist/plans/domain/training-routine.js');
  let allowed = true, exercises = 0, found = true;
  const calls = [];
  const service = new TrainingRoutines({
    markReady: async (id, programId, assertExercises) => { calls.push(['ready', id, programId]); if (!found) return null; assertExercises(exercises); return { id, programId, name: 'Push', description: null, position: 1, ready: true, readyAt: 'interno' }; },
    remove: async (id, programId) => { calls.push(['remove', id, programId]); return found; },
  }, { list: async () => { if (!allowed) throw new PlanAccessError(); return [{ id: 4 }]; } });
  await assert.rejects(service.markReady(1, 2, 3, 4, 5), EmptyRoutineError);
  exercises = 2;
  assert.deepEqual(await service.markReady(1, 2, 3, 4, 5), { id: 5, programId: 4, name: 'Push', description: null, position: 1, ready: true });
  assert.equal(await service.remove(1, 2, 3, 4, 5), undefined);
  found = false;
  await assert.rejects(service.markReady(1, 2, 3, 4, 5), TrainingRoutineNotFoundError);
  await assert.rejects(service.remove(1, 2, 3, 4, 5), TrainingRoutineNotFoundError);
  allowed = false; calls.length = 0;
  await assert.rejects(service.markReady(1, 2, 3, 4, 5), PlanAccessError);
  await assert.rejects(service.remove(1, 2, 3, 4, 5), PlanAccessError);
  assert.equal(calls.length, 0);
});

test('HTTP y MySQL guardan varias rutinas y protegen identidad, pertenencia, persistencia y retirada del plan', { timeout: 30000 }, async (t) => {
  const { NestFactory } = await import('@nestjs/core');
  const { DataSource } = await import('typeorm');
  const { AppModule } = await import('../dist/app.module.js');
  const { UserSchema } = await import('../dist/users/infrastructure/typeorm-user.repository.js');
  const { TrainerAssignmentSchema } = await import('../dist/users/infrastructure/typeorm-trainer-request.repository.js');
  const { TrainingPlanSchema } = await import('../dist/plans/infrastructure/typeorm-training-plan.repository.js');
  const { TrainingProgramSchema } = await import('../dist/plans/infrastructure/typeorm-training-program.repository.js');
  const { TrainingRoutineSchema, TypeOrmTrainingRoutineRepository, routine: stored } = await import('../dist/plans/infrastructure/typeorm-training-routine.repository.js');
  const { TrainingProgramNotFoundError } = await import('../dist/plans/domain/training-routine.js');
  const { hashPassword } = await import('../dist/users/infrastructure/hash-password.js');
  const start = async () => { const instance = await NestFactory.create(AppModule, { logger: false, abortOnError: false }); await instance.listen(0, '127.0.0.1'); return instance; };
  let app = await start(), db = app.get(DataSource);
  let users = db.getRepository(UserSchema), plans = db.getRepository(TrainingPlanSchema), programs = db.getRepository(TrainingProgramSchema), routines = db.getRepository(TrainingRoutineSchema);
  const accounts = [];
  t.after(async () => {
    try {
      for (const account of accounts.filter((user) => user.role === 'student')) {
        await db.query('DELETE FROM routine_exercises WHERE routine_id IN (SELECT id FROM training_routines WHERE program_id IN (SELECT id FROM training_programs WHERE plan_id IN (SELECT id FROM training_plans WHERE student_id = ?)))', [account.id]);
        await db.query('DELETE FROM training_routines WHERE program_id IN (SELECT id FROM training_programs WHERE plan_id IN (SELECT id FROM training_plans WHERE student_id = ?))', [account.id]);
        await db.query('DELETE FROM training_programs WHERE plan_id IN (SELECT id FROM training_plans WHERE student_id = ?)', [account.id]);
        await plans.delete({ studentId: account.id }); await db.getRepository(TrainerAssignmentSchema).delete({ studentId: account.id });
      }
      for (const account of accounts) { await db.query("DELETE FROM sessions WHERE JSON_UNQUOTE(JSON_EXTRACT(data, '$.userId')) = ?", [String(account.id)]); await users.delete({ id: account.id }); }
    } finally { await app.close(); }
  });
  const password = 'Clave123', passwordHash = await hashPassword(password);
  for (const role of ['trainer', 'trainer', 'student', 'student', 'admin']) accounts.push(await users.save({ firstName: 'Prueba', lastName: 'Rutinas', email: `training-routine-test-${randomUUID()}@example.test`, role, passwordHash }));
  const [trainer, otherTrainer, student, otherStudent, admin] = accounts;
  await db.getRepository(TrainerAssignmentSchema).insert([{ studentId: student.id, trainerId: trainer.id }, { studentId: otherStudent.id, trainerId: trainer.id }]);
  const [plan, otherPlan] = await plans.save([{ studentId: student.id, name: 'Plan prueba', objective: 'Objetivo' }, { studentId: otherStudent.id, name: 'Otro plan', objective: 'Objetivo' }]);
  const [program, otherProgram] = await programs.save([{ planId: plan.id, name: 'Programa', startDate: '2026-05-11', endDate: '2026-06-05' }, { planId: otherPlan.id, name: 'Otro programa', startDate: '2026-05-11', endDate: '2026-06-05' }]);
  const call = (route, method = 'GET', cookie, body, origin = 'http://127.0.0.1:5173') => fetch(`http://127.0.0.1:${app.getHttpServer().address().port}/users/${route}`, {
    method, headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const cookies = [];
  for (const account of [trainer, otherTrainer, student, admin]) {
    const response = await call('session', 'POST', null, { email: account.email, password });
    assert.equal(response.status, 200); await response.arrayBuffer(); cookies.push(response.headers.getSetCookie().find((header) => /Path=\/users;/i.test(header)).split(';')[0]);
  }
  const [trainerCookie, otherTrainerCookie, studentCookie, adminCookie] = cookies;
  const route = `students/${student.id}/plans/${plan.id}/programs/${program.id}/routines`;
  for (const method of ['GET', 'POST']) {
    const body = method === 'POST' ? { name: 'Push' } : undefined;
    assert.equal((await call(route, method, null, body)).status, 401);
    for (const cookie of [otherTrainerCookie, studentCookie, adminCookie]) assert.equal((await call(route, method, cookie, body)).status, 403);
    for (const wrongRoute of [`students/${otherStudent.id}/plans/${plan.id}/programs/${program.id}/routines`, `students/${student.id}/plans/${plan.id}/programs/${otherProgram.id}/routines`, `students/${student.id}/plans/${plan.id}/programs/4294967295/routines`]) assert.equal((await call(wrongRoute, method, trainerCookie, body)).status, 404);
  }
  assert.equal((await call(route, 'POST', trainerCookie, { name: 'Push' }, 'http://otro.example')).status, 403);
  for (const body of [{ name: '' }, { name: 'x'.repeat(201) }, { name: 'Push', description: 'x'.repeat(5001) }, { name: 'Push', description: 2 }, { name: 'Push', programId: otherProgram.id }]) assert.equal((await call(route, 'POST', trainerCookie, body)).status, 400);
  let response = await call(route, 'GET', trainerCookie);
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store'); assert.deepEqual(await response.json(), []);
  const expected = [];
  for (const body of [{ name: ' Push ' }, { name: 'Pull', description: ' Texto\nlibre ' }, { name: 'Piernas', description: '  ' }, { name: 'Full body', description: null }]) {
    response = await call(route, 'POST', trainerCookie, body); assert.equal(response.status, 201);
    const saved = await response.json();
    // Cada rutina nueva ocupa el día siguiente y todavía no está lista.
    assert.deepEqual(saved, { id: saved.id, programId: program.id, name: body.name.trim(), description: body.description?.trim() || null, position: expected.length + 1, ready: false });
    expected.push(saved);
  }
  const concurrent = await Promise.all([call(route, 'POST', trainerCookie, { name: 'Rutina A' }), call(route, 'POST', trainerCookie, { name: 'Rutina B' })]);
  for (const result of concurrent) { assert.equal(result.status, 201); expected.push(await result.json()); }
  expected.sort((a, b) => a.position - b.position);
  // Dos creaciones simultáneas no comparten el día.
  assert.deepEqual(expected.map((item) => item.position), [1, 2, 3, 4, 5, 6]);
  assert.equal(await routines.countBy({ programId: program.id }), 6);
  const target = route + '/' + expected[0].id;
  assert.equal((await call(target, 'PUT', null, { name: 'No guardar' })).status, 401);
  for (const cookie of [otherTrainerCookie, studentCookie, adminCookie]) assert.equal((await call(target, 'PUT', cookie, { name: 'No guardar' })).status, 403);
  assert.equal((await call(target, 'PUT', trainerCookie, { name: 'No guardar' }, 'http://otro.example')).status, 403);
  assert.equal((await call(`students/${otherStudent.id}/plans/${otherPlan.id}/programs/${otherProgram.id}/routines/${expected[0].id}`, 'PUT', trainerCookie, { name: 'No mover' })).status, 404);
  assert.equal((await call(route + '/4294967295', 'PUT', trainerCookie, { name: 'No insertar' })).status, 404);
  for (const body of [{ name: ' ' }, { name: 'Push', description: 'x'.repeat(5001) }, { name: 'Push', programId: otherProgram.id }, { name: 'Push', id: expected[1].id }]) assert.equal((await call(target, 'PUT', trainerCookie, body)).status, 400);
  const edited = { name: ' Push editado ', description: ' Descripción editada ' };
  response = await call(target, 'PUT', trainerCookie, edited); assert.equal(response.status, 200);
  expected[0] = { ...expected[0], name: 'Push editado', description: 'Descripción editada' };
  assert.deepEqual(await response.json(), expected[0]);
  assert.equal((await call(target, 'PUT', trainerCookie, edited)).status, 200);
  response = await call(target, 'PUT', trainerCookie, { name: 'Push editado' }); assert.equal(response.status, 200);
  expected[0].description = null; assert.deepEqual(await response.json(), expected[0]);
  assert.equal(await routines.countBy({ programId: program.id }), 6);
  await app.close(); app = await start(); db = app.get(DataSource);
  users = db.getRepository(UserSchema); plans = db.getRepository(TrainingPlanSchema); programs = db.getRepository(TrainingProgramSchema); routines = db.getRepository(TrainingRoutineSchema);
  response = await call(route, 'GET', trainerCookie); assert.equal(response.status, 200); assert.deepEqual(await response.json(), expected);

  // Marcar como lista exige ejercicios; los permisos y la pertenencia se controlan igual que al editar.
  const [exercise] = await db.query('SELECT id FROM exercises ORDER BY id LIMIT 1');
  const ready = (id) => call(route + '/' + id + '/ready', 'POST', trainerCookie);
  response = await ready(expected[1].id);
  assert.equal(response.status, 409); assert.match((await response.json()).message, /al menos un ejercicio/u);
  assert.equal((await call(route + '/' + expected[1].id + '/ready', 'POST', otherTrainerCookie)).status, 403);
  assert.equal((await call(route + '/4294967295/ready', 'POST', trainerCookie)).status, 404);
  for (const item of [expected[1], expected[3]]) {
    assert.equal((await call(route + '/' + item.id + '/exercises', 'POST', trainerCookie, { exerciseId: exercise.id, setCount: 3, recommendedRepetitions: 10 })).status, 201);
  }
  response = await ready(expected[1].id);
  assert.equal(response.status, 200); expected[1] = { ...expected[1], ready: true }; assert.deepEqual(await response.json(), expected[1]);
  assert.equal((await ready(expected[1].id)).status, 200, 'volver a marcarla no cambia nada');
  // Eliminar renumera los días siguientes y quita sus ejercicios, sin tocar el catálogo.
  assert.equal((await call(route + '/' + expected[3].id, 'DELETE', otherTrainerCookie)).status, 403);
  assert.equal((await call(`students/${otherStudent.id}/plans/${otherPlan.id}/programs/${otherProgram.id}/routines/${expected[3].id}`, 'DELETE', trainerCookie)).status, 404);
  assert.equal((await call(route + '/' + expected[3].id, 'DELETE', trainerCookie)).status, 204);
  assert.equal((await db.query('SELECT COUNT(*) AS total FROM routine_exercises WHERE routine_id = ?', [expected[3].id]))[0].total, '0');
  assert.equal((await db.query('SELECT COUNT(*) AS total FROM exercises WHERE id = ?', [exercise.id]))[0].total, '1');
  assert.equal((await call(route + '/' + expected[3].id, 'DELETE', trainerCookie)).status, 404);
  expected.splice(3, 1);
  expected.forEach((item, index) => { item.position = index + 1; });
  response = await call(route, 'GET', trainerCookie); assert.deepEqual(await response.json(), expected);
  // La siguiente rutina ocupa el día que sigue al último.
  response = await call(route, 'POST', trainerCookie, { name: 'Nueva' }); assert.equal(response.status, 201);
  const appended = await response.json(); assert.equal(appended.position, 6);
  assert.equal((await call(route + '/' + appended.id, 'DELETE', trainerCookie)).status, 204);
  // Un programa finalizado no admite marcar, eliminar ni crear rutinas.
  const [previous] = await db.query('SELECT status, activated_at AS activatedAt FROM training_programs WHERE id = ?', [program.id]);
  await db.query("UPDATE training_programs SET status = 'finished', activated_at = NOW(3), finished_at = NOW(3), finished_on = '2026-06-01' WHERE id = ?", [program.id]);
  assert.equal((await ready(expected[1].id)).status, 409);
  assert.equal((await call(route + '/' + expected[0].id, 'DELETE', trainerCookie)).status, 409);
  assert.equal((await call(route, 'POST', trainerCookie, { name: 'No guardar' })).status, 409);
  await db.query('UPDATE training_programs SET status = ?, activated_at = ?, finished_at = NULL, finished_on = NULL WHERE id = ?', [previous.status, previous.activatedAt, program.id]);
  response = await call(route, 'GET', trainerCookie); assert.deepEqual(await response.json(), expected);

  assert.equal((await call(`students/${student.id}/plans/${plan.id}`, 'DELETE', trainerCookie)).status, 204);
  assert.deepEqual((await routines.find({ where: { programId: program.id }, order: { position: 'ASC' } })).map(stored), expected);
  for (const method of ['GET', 'POST']) assert.equal((await call(route, method, trainerCookie, method === 'POST' ? { name: 'No guardar' } : undefined)).status, 404);
  assert.equal((await call(target, 'PUT', trainerCookie, { name: 'No guardar' })).status, 404);
  const repository = new TypeOrmTrainingRoutineRepository(db);
  assert.deepEqual(await repository.findByProgram(program.id), []);
  await assert.rejects(repository.create(program.id, { name: 'No guardar', description: null }), TrainingProgramNotFoundError);
  await assert.rejects(repository.update(expected[0].id, program.id, { name: 'No guardar', description: null }), TrainingProgramNotFoundError);
  await assert.rejects(routines.insert({ programId: 4294967295, name: 'No guardar', description: null, position: 1 }), (error) => error.driverError?.code === 'ER_NO_REFERENCED_ROW_2');
  await assert.rejects(routines.insert({ programId: otherProgram.id, name: 'Día cero', description: null, position: 0 }), (error) => error.driverError?.code === 'ER_CHECK_CONSTRAINT_VIOLATED');
  const protectedRoutine = await routines.save({ programId: otherProgram.id, name: 'Conservar', description: null, position: 1 });
  await assert.rejects(routines.insert({ programId: otherProgram.id, name: 'Mismo día', description: null, position: 1 }), (error) => error.driverError?.code === 'ER_DUP_ENTRY');
  const runner = db.createQueryRunner(); await runner.connect(); await runner.startTransaction();
  try {
    await runner.manager.getRepository(TrainingPlanSchema).softDelete({ id: otherPlan.id });
    const pendingWrite = assert.rejects(repository.create(otherProgram.id, { name: 'No guardar', description: null }), TrainingProgramNotFoundError);
    const pendingUpdate = assert.rejects(repository.update(protectedRoutine.id, otherProgram.id, { name: 'No guardar', description: null }), TrainingProgramNotFoundError);
    await runner.commitTransaction(); await Promise.all([pendingWrite, pendingUpdate]);
    assert.deepEqual(await routines.findOneByOrFail({ id: protectedRoutine.id }), protectedRoutine);
  } finally { if (runner.isTransactionActive) await runner.rollbackTransaction(); await runner.release(); }
});

test('las migraciones 012 y 013 se pueden retomar si se interrumpen', { timeout: 30000 }, async (t) => {
  const { NestFactory } = await import('@nestjs/core');
  const { DataSource } = await import('typeorm');
  const { DatabaseModule } = await import('../dist/infrastructure/database/database.module.js');
  const { RoutineOrderReadiness1792800000012 } = await import('../dist/infrastructure/database/migrations/1792800000012-routine-order-readiness.js');
  const { ExerciseMeasurement1792800000013 } = await import('../dist/infrastructure/database/migrations/1792800000013-exercise-measurement.js');
  const app = await NestFactory.createApplicationContext(DatabaseModule, { logger: false });
  const db = app.get(DataSource);
  const { insertId: studentId } = await db.query("INSERT INTO users (first_name, last_name, email, password_hash, role) VALUES ('M', 'Igración', ?, 'x', 'student')", [`migration-012-${randomUUID()}@example.test`]);
  t.after(async () => {
    try {
      const programs = 'SELECT id FROM training_programs WHERE plan_id IN (SELECT id FROM training_plans WHERE student_id = ?)';
      await db.query(`DELETE FROM routine_exercises WHERE routine_id IN (SELECT id FROM training_routines WHERE program_id IN (${programs}))`, [studentId]);
      await db.query(`DELETE FROM training_routines WHERE program_id IN (${programs})`, [studentId]);
      await db.query('DELETE FROM training_programs WHERE plan_id IN (SELECT id FROM training_plans WHERE student_id = ?)', [studentId]);
      await db.query('DELETE FROM training_plans WHERE student_id = ?', [studentId]);
      await db.query('DELETE FROM users WHERE id = ?', [studentId]);
    } finally { await app.close(); }
  });
  const constraints = async (table) => (await db.query('SELECT CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', [table])).map((row) => row.name);
  const { insertId: planId } = await db.query("INSERT INTO training_plans (student_id, name, objective) VALUES (?, 'Plan', 'Objetivo')", [studentId]);
  const { insertId: programId } = await db.query("INSERT INTO training_programs (plan_id, name, start_date, end_date) VALUES (?, 'Programa', '2030-01-01', '2030-01-31')", [planId]);
  const [exercise] = await db.query('SELECT id FROM exercises ORDER BY id LIMIT 1');
  const runner = db.createQueryRunner();
  try {
    // Completa la 012 en una base ya migrada antes del índice propio de la clave foránea.
    await new RoutineOrderReadiness1792800000012().up(runner);
    // 012 interrumpida después de agregar las columnas: rutinas sin día ni estado y sin la unicidad final.
    await runner.query('ALTER TABLE training_routines DROP INDEX UQ_training_routine_position, DROP CHECK CK_training_routine_position, MODIFY position SMALLINT UNSIGNED NULL');
    const ids = [];
    for (const name of ['Primera', 'Segunda', 'Tercera']) ids.push((await runner.query('INSERT INTO training_routines (program_id, name, position) VALUES (?, ?, NULL)', [programId, name])).insertId);
    await runner.query('INSERT INTO routine_exercises (routine_id, exercise_id, set_count, recommended_repetitions) VALUES (?, ?, 3, 10)', [ids[1], exercise.id]);
    await new RoutineOrderReadiness1792800000012().up(runner);
    await new RoutineOrderReadiness1792800000012().up(runner);
    const rows = await runner.query('SELECT id, position, ready_at IS NOT NULL AS ready FROM training_routines WHERE program_id = ? ORDER BY id', [programId]);
    assert.deepEqual(rows.map((row) => [row.id, row.position, Number(row.ready)]), [[ids[0], 1, 0], [ids[1], 2, 1], [ids[2], 3, 0]]);
    const indexNames = (await runner.query("SELECT DISTINCT INDEX_NAME AS name FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'training_routines'")).map((row) => row.name);
    assert.ok(indexNames.includes('IDX_training_routine_program'));
    for (const name of ['UQ_training_routine_position', 'CK_training_routine_position']) assert.ok((await constraints('training_routines')).includes(name), name);
    await assert.rejects(runner.query('INSERT INTO training_routines (program_id, name) VALUES (?, ?)', [programId, 'Sin día']), (error) => /position/u.test(error.message));

    // 013 interrumpida antes de la restricción de coherencia: al retomarla queda igual que completa.
    await runner.query('ALTER TABLE routine_exercises DROP CHECK CK_routine_exercise_measurement');
    await new ExerciseMeasurement1792800000013().up(runner);
    await new ExerciseMeasurement1792800000013().up(runner);
    assert.ok((await constraints('routine_exercises')).includes('CK_routine_exercise_measurement'));
    await assert.rejects(runner.query("INSERT INTO routine_exercises (routine_id, exercise_id, set_count, measurement_type, recommended_repetitions, recommended_duration_seconds) VALUES (?, ?, 1, 'duration', 5, 30)", [ids[1], exercise.id]),
      (error) => error.driverError?.code === 'ER_CHECK_CONSTRAINT_VIOLATED');
    const [legacy] = await runner.query('SELECT measurement_type AS type, recommended_duration_seconds AS duration FROM routine_exercises WHERE routine_id = ?', [ids[1]]);
    assert.deepEqual(legacy, { type: 'repetitions', duration: null });
  } finally { await runner.release(); }
});
