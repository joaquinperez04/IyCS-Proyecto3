const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');

const valid = { name: 'Press militar', bodyPart: 'shoulders', equipment: 'barbell', target: 'delts', instructions: 'Empujar la barra por encima de la cabeza.' };

test('US-018: el ejercicio exige todos los campos, recorta textos y respeta los límites', async () => {
  const { normalizeExerciseInput, InvalidExerciseError } = await import('../dist/plans/domain/exercise.js');
  assert.deepEqual(normalizeExerciseInput({ ...valid, name: '  Press militar  ' }), valid);
  for (const field of Object.keys(valid)) {
    assert.throws(() => normalizeExerciseInput({ ...valid, [field]: '   ' }), error => error instanceof InvalidExerciseError && Boolean(error.fieldErrors[field]));
  }
  for (const [field, limit] of [['name', 300], ['bodyPart', 100], ['equipment', 100], ['target', 100], ['instructions', 5000]]) {
    assert.doesNotThrow(() => normalizeExerciseInput({ ...valid, [field]: 'á'.repeat(limit) }));
    assert.throws(() => normalizeExerciseInput({ ...valid, [field]: 'á'.repeat(limit + 1) }), InvalidExerciseError);
  }
});

test('US-018: el catálogo traduce errores de dominio y no persiste datos inválidos', async () => {
  const { ExerciseCatalog } = await import('../dist/plans/application/exercise-catalog.js');
  const { ExerciseInUseError, ExerciseNotFoundError, InvalidExerciseError } = await import('../dist/plans/domain/exercise.js');
  const calls = [];
  const repository = {
    create: async input => { calls.push(['create', input]); return { id: 7, source: 'admin', sourceId: 'x', ...input }; },
    update: async (id, input) => { calls.push(['update', id, input]); return id === 7 ? { id, source: 'admin', sourceId: 'x', ...input } : null; },
    remove: async id => id === 7 ? 'removed' : id === 8 ? 'in-use' : 'not-found',
  };
  const catalog = new ExerciseCatalog(repository);
  const created = await catalog.create({ ...valid, name: ' Press militar ' });
  assert.deepEqual(created, { id: 7, ...valid });
  assert.equal('source' in created, false);
  assert.deepEqual(await catalog.update(7, valid), { id: 7, ...valid });
  await assert.rejects(catalog.update(9, valid), ExerciseNotFoundError);
  await assert.rejects(catalog.create({ ...valid, name: '' }), InvalidExerciseError);
  assert.equal(calls.length, 3);
  await catalog.remove(7);
  await assert.rejects(catalog.remove(8), ExerciseInUseError);
  await assert.rejects(catalog.remove(9), ExerciseNotFoundError);
});

test('US-018: el controlador valida el cuerpo, exige rol admin y no expone errores internos', async () => {
  require('reflect-metadata');
  const { ExercisesController } = await import('../dist/plans/presentation/exercises.controller.js');
  const { RequireRole } = await import('../dist/users/presentation/role.guard.js');
  const { ExerciseInUseError, InvalidExerciseError } = await import('../dist/plans/domain/exercise.js');
  for (const handler of ['create', 'update', 'remove']) assert.equal(Reflect.getMetadata(RequireRole.KEY, ExercisesController.prototype[handler]), 'admin');
  assert.deepEqual(Reflect.getMetadata(RequireRole.KEY, ExercisesController.prototype.search), ['trainer', 'admin']);
  const controller = new ExercisesController({ create: async input => ({ id: 1, ...input }), update: async (id, input) => ({ id, ...input }), remove: async () => {} });
  assert.deepEqual(await controller.create(valid), { id: 1, ...valid });
  for (const body of [null, [], {}, { ...valid, name: 1 }, { ...valid, source: 'admin' }, { name: 'Press' }]) assert.throws(() => controller.create(body), error => error.getStatus() === 400);
  for (const id of ['0', '-1', 'abc', '4294967296']) {
    assert.throws(() => controller.update(id, valid), error => error.getStatus() === 400);
    assert.throws(() => controller.remove(id), error => error.getStatus() === 400);
  }
  const failing = error => new ExercisesController({ create: async () => { throw error; }, update: async () => { throw error; }, remove: async () => { throw error; } });
  await assert.rejects(failing(new InvalidExerciseError({ name: 'Completá este campo.' })).create(valid), error => error.getStatus() === 400 && error.getResponse().fieldErrors.name === 'Completá este campo.');
  await assert.rejects(failing(new ExerciseInUseError()).remove('3'), error => error.getStatus() === 409);
  await assert.rejects(failing(new Error('SQL privado')).update('3', valid), error => error.getStatus() === 500 && !JSON.stringify(error.getResponse()).includes('SQL'));
});

test('US-018: HTTP y MySQL crean, modifican y eliminan ejercicios, sin borrar los usados en rutinas', { timeout: 30000 }, async t => {
  const { NestFactory } = await import('@nestjs/core');
  const { DataSource } = await import('typeorm');
  const { AppModule } = await import('../dist/app.module.js');
  const { UserSchema } = await import('../dist/users/infrastructure/typeorm-user.repository.js');
  const { TrainingPlanSchema } = await import('../dist/plans/infrastructure/typeorm-training-plan.repository.js');
  const { TrainingProgramSchema } = await import('../dist/plans/infrastructure/typeorm-training-program.repository.js');
  const { TrainingRoutineSchema } = await import('../dist/plans/infrastructure/typeorm-training-routine.repository.js');
  const { ExerciseSchema } = await import('../dist/plans/infrastructure/typeorm-exercise.repository.js');
  const { RoutineExerciseSchema } = await import('../dist/plans/infrastructure/typeorm-routine-exercise.repository.js');
  const { hashPassword } = await import('../dist/users/infrastructure/hash-password.js');
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  await app.listen(0, '127.0.0.1');
  const db = app.get(DataSource), accounts = [], exerciseIds = [];
  let plan, program, routine;
  t.after(async () => {
    try {
      if (routine) { await db.getRepository(RoutineExerciseSchema).delete({ routineId: routine.id }); await db.getRepository(TrainingRoutineSchema).delete({ id: routine.id }); }
      if (program) await db.getRepository(TrainingProgramSchema).delete({ id: program.id });
      if (plan) await db.getRepository(TrainingPlanSchema).delete({ id: plan.id });
      for (const id of exerciseIds) await db.getRepository(ExerciseSchema).delete({ id });
      for (const account of accounts) await db.query("DELETE FROM sessions WHERE JSON_UNQUOTE(JSON_EXTRACT(data, '$.userId')) = ?", [String(account.id)]);
      for (const account of accounts) await db.getRepository(UserSchema).delete({ id: account.id });
    } finally { await app.close(); }
  });
  const password = 'Clave123', passwordHash = await hashPassword(password), marker = randomUUID();
  for (const role of ['admin', 'trainer', 'student']) accounts.push(await db.getRepository(UserSchema).save({ firstName: 'Prueba', lastName: 'Catalogo', email: `exercise-admin-${randomUUID()}@example.test`, role, passwordHash }));
  const call = (path, method = 'GET', cookie, body, origin = 'http://127.0.0.1:5173') => fetch(`http://127.0.0.1:${app.getHttpServer().address().port}/users/exercises${path}`, { method, headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const cookies = [];
  for (const account of accounts) {
    const response = await fetch(`http://127.0.0.1:${app.getHttpServer().address().port}/users/session`, { method: 'POST', headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: account.email, password }) });
    assert.equal(response.status, 200); await response.arrayBuffer();
    cookies.push(response.headers.getSetCookie().find(header => /Path=\/users;/i.test(header)).split(';')[0]);
  }
  const [adminCookie, trainerCookie, studentCookie] = cookies;
  const body = { ...valid, name: 'Press ' + marker };

  // Crear: solo el administrador y con datos válidos.
  assert.equal((await call('', 'POST', null, body)).status, 401);
  for (const cookie of [trainerCookie, studentCookie]) assert.equal((await call('', 'POST', cookie, body)).status, 403);
  assert.equal((await call('', 'POST', adminCookie, body, 'http://otro.example')).status, 403);
  let response = await call('', 'POST', adminCookie, { ...body, bodyPart: ' ' });
  assert.equal(response.status, 400); assert.ok((await response.json()).fieldErrors.bodyPart);
  response = await call('', 'POST', adminCookie, body);
  assert.equal(response.status, 201);
  const created = await response.json();
  exerciseIds.push(created.id);
  assert.deepEqual(created, { id: created.id, ...body });
  const stored = await db.getRepository(ExerciseSchema).findOneByOrFail({ id: created.id });
  assert.equal(stored.source, 'admin');

  // Consultar: el administrador y el entrenador lo encuentran en el catálogo.
  for (const cookie of [adminCookie, trainerCookie]) {
    response = await call('?q=' + marker, 'GET', cookie);
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).items, [created]);
  }

  // Modificar: cambia la información general sin alterar su identidad.
  const edited = { ...body, equipment: 'dumbbell', instructions: 'Nueva descripción.' };
  for (const cookie of [trainerCookie, studentCookie]) assert.equal((await call('/' + created.id, 'PUT', cookie, edited)).status, 403);
  assert.equal((await call('/4294967295', 'PUT', adminCookie, edited)).status, 404);
  response = await call('/' + created.id, 'PUT', adminCookie, edited);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { id: created.id, ...edited });
  assert.equal((await db.getRepository(ExerciseSchema).findOneByOrFail({ id: created.id })).sourceId, stored.sourceId);

  // Eliminar: se impide si una rutina lo utiliza y se permite al quitarlo de la rutina.
  const student = accounts[2];
  plan = await db.getRepository(TrainingPlanSchema).save({ studentId: student.id, name: 'Plan catálogo', objective: 'Prueba' });
  program = await db.getRepository(TrainingProgramSchema).save({ planId: plan.id, name: 'Programa', startDate: '2026-05-11', endDate: '2026-06-05' });
  routine = await db.getRepository(TrainingRoutineSchema).save({ programId: program.id, name: 'Rutina A', description: null, position: 1 });
  await db.getRepository(RoutineExerciseSchema).save({ routineId: routine.id, exerciseId: created.id, setCount: 3, measurementType: 'repetitions', recommendedRepetitions: 10, recommendedDurationSeconds: null, recommendedWeightKg: null, restSeconds: null, recommendedRir: null });
  assert.equal((await call('/' + created.id, 'DELETE', trainerCookie)).status, 403);
  response = await call('/' + created.id, 'DELETE', adminCookie);
  assert.equal(response.status, 409);
  assert.match((await response.json()).message, /rutinas/);
  assert.ok(await db.getRepository(ExerciseSchema).findOneBy({ id: created.id }));
  await db.getRepository(RoutineExerciseSchema).delete({ routineId: routine.id });
  response = await call('/' + created.id, 'DELETE', adminCookie);
  assert.equal(response.status, 204);
  assert.equal(await db.getRepository(ExerciseSchema).findOneBy({ id: created.id }), null);
  assert.equal((await call('/' + created.id, 'DELETE', adminCookie)).status, 404);
});
