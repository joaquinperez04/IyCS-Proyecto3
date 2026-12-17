const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');

test('US-019: solo el alumno o su entrenador finalizan una vinculación vigente', async () => {
  const { assertCanEndAssignment, TrainerRequestNotFoundError } = await import('../dist/users/domain/trainer-request.js');
  const assignment = { studentId: 1, trainerId: 2 };
  assert.deepEqual(assertCanEndAssignment(assignment, { id: 1, role: 'student' }), assignment);
  assert.deepEqual(assertCanEndAssignment(assignment, { id: 2, role: 'trainer' }), assignment);
  for (const actor of [{ id: 3, role: 'trainer' }, { id: 3, role: 'student' }, { id: 1, role: 'trainer' }]) {
    assert.throws(() => assertCanEndAssignment(assignment, actor), TrainerRequestNotFoundError);
  }
  assert.throws(() => assertCanEndAssignment(null, { id: 1, role: 'student' }), TrainerRequestNotFoundError);
});

test('US-020: la baja informa vinculaciones finalizadas y distingue inexistente y ya dado de baja', async () => {
  const { TrainerAccounts, TrainerAccountNotFoundError, TrainerAlreadyDisabledError } = await import('../dist/users/application/trainer-accounts.js');
  const now = new Date('2026-12-14T12:00:00Z'), calls = [];
  const accounts = new TrainerAccounts({
    disableTrainer: async (id, date) => { calls.push([id, date]); return id === 1 ? { status: 'disabled', endedAssignments: 2 } : id === 2 ? { status: 'already-disabled' } : { status: 'not-found' }; },
  }, {}, { now: () => now, today: () => '2026-12-14' });
  assert.deepEqual(await accounts.disable(1), { endedAssignments: 2 });
  await assert.rejects(accounts.disable(2), TrainerAlreadyDisabledError);
  await assert.rejects(accounts.disable(3), TrainerAccountNotFoundError);
  assert.deepEqual(calls[0], [1, now]);
});

test('US-019 y US-020: las rutas exigen el rol correcto y una cuenta dada de baja no inicia sesión', async () => {
  require('reflect-metadata');
  const { RequireRole, RoleGuard } = await import('../dist/users/presentation/role.guard.js');
  const { TrainerAssignmentsController } = await import('../dist/users/presentation/trainer-assignments.controller.js');
  const { TrainerAccountsController } = await import('../dist/users/presentation/trainer-accounts.controller.js');
  const { SignIn, AccountDisabledError, InvalidCredentialsError } = await import('../dist/users/application/sign-in.js');
  const { Reflector } = await import('@nestjs/core');
  assert.equal(Reflect.getMetadata(RequireRole.KEY, TrainerAssignmentsController.prototype.endOwn), 'student');
  assert.equal(Reflect.getMetadata(RequireRole.KEY, TrainerAssignmentsController.prototype.endWithStudent), 'trainer');
  for (const handler of ['list', 'detail', 'disable']) assert.equal(Reflect.getMetadata(RequireRole.KEY, TrainerAccountsController.prototype[handler]), 'admin');

  const disabled = { id: 5, firstName: 'A', lastName: 'B', email: 'a@example.test', passwordHash: 'x', role: 'trainer', disabledAt: new Date() };
  await assert.rejects(new SignIn({ findByEmail: async () => disabled }, async () => true).execute('a@example.test', 'clave'), AccountDisabledError);
  // Con una contraseña incorrecta no se revela que la cuenta está dada de baja.
  await assert.rejects(new SignIn({ findByEmail: async () => disabled }, async () => false).execute('a@example.test', 'mal'), InvalidCredentialsError);

  const handler = () => {};
  Reflect.defineMetadata(RequireRole.KEY, 'trainer', handler);
  const context = { switchToHttp: () => ({ getRequest: () => ({ session: { userId: 5 } }) }), getHandler: () => handler };
  await assert.rejects(new RoleGuard({ findById: async () => disabled }, new Reflector()).canActivate(context), error => error.getStatus() === 401);
});

test('US-019 y US-020: HTTP y MySQL finalizan vínculos y dan de baja conservando la información de los alumnos', { timeout: 30000 }, async t => {
  const { NestFactory } = await import('@nestjs/core');
  const { DataSource } = await import('typeorm');
  const { AppModule } = await import('../dist/app.module.js');
  const { UserSchema } = await import('../dist/users/infrastructure/typeorm-user.repository.js');
  const { TrainerAssignmentSchema, TrainerRequestSchema } = await import('../dist/users/infrastructure/typeorm-trainer-request.repository.js');
  const { TrainingPlanSchema } = await import('../dist/plans/infrastructure/typeorm-training-plan.repository.js');
  const { hashPassword } = await import('../dist/users/infrastructure/hash-password.js');
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  await app.listen(0, '127.0.0.1');
  const db = app.get(DataSource), accounts = [], port = app.getHttpServer().address().port;
  let plan;
  t.after(async () => {
    try {
      if (plan) await db.getRepository(TrainingPlanSchema).delete({ id: plan.id });
      for (const account of accounts) {
        await db.getRepository(TrainerAssignmentSchema).delete({ studentId: account.id });
        await db.getRepository(TrainerRequestSchema).delete({ studentId: account.id });
        await db.query("DELETE FROM sessions WHERE JSON_UNQUOTE(JSON_EXTRACT(data, '$.userId')) = ?", [String(account.id)]);
      }
      for (const account of accounts) await db.getRepository(UserSchema).delete({ id: account.id });
    } finally { await app.close(); }
  });
  const password = 'Clave123', passwordHash = await hashPassword(password);
  for (const role of ['student', 'student', 'trainer', 'trainer', 'admin']) {
    accounts.push(await db.getRepository(UserSchema).save({ firstName: 'Prueba', lastName: 'Vinculo', email: `assignment-${randomUUID()}@example.test`, role, passwordHash, availability: role === 'trainer' ? 'Mañanas' : null }));
  }
  const [student, otherStudent, trainer, otherTrainer] = accounts;
  const call = (path, method = 'GET', cookie, body) => fetch(`http://127.0.0.1:${port}/users/${path}`, { method, headers: { Origin: 'http://127.0.0.1:5173', ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const signIn = async account => call('session', 'POST', null, { email: account.email, password });
  // El límite es de 5 inicios de sesión por minuto: el segundo alumno no necesita iniciar sesión.
  const cookies = [];
  for (const account of [student, trainer, otherTrainer, accounts[4]]) {
    const response = await signIn(account);
    assert.equal(response.status, 200); await response.arrayBuffer();
    cookies.push(response.headers.getSetCookie().find(header => /Path=\/users;/i.test(header)).split(';')[0]);
  }
  const [studentCookie, trainerCookie, otherTrainerCookie, adminCookie] = cookies;
  const link = () => db.getRepository(TrainerAssignmentSchema).insert({ studentId: student.id, trainerId: trainer.id });
  await link();
  plan = await db.getRepository(TrainingPlanSchema).save({ studentId: student.id, name: 'Plan vínculo', objective: 'Prueba' });

  // US-019 por el entrenador: un entrenador ajeno no puede, el vinculado sí, y pierde el acceso al plan.
  assert.equal((await call(`trainer-assignments/${student.id}`, 'DELETE')).status, 401);
  for (const cookie of [studentCookie, adminCookie]) assert.equal((await call(`trainer-assignments/${student.id}`, 'DELETE', cookie)).status, 403);
  assert.equal((await call(`trainer-assignments/${student.id}`, 'DELETE', otherTrainerCookie)).status, 404);
  assert.equal((await call(`trainer-assignments/abc`, 'DELETE', trainerCookie)).status, 400);
  assert.equal((await call(`students/${student.id}/plans`, 'GET', trainerCookie)).status, 200);
  assert.equal((await call(`trainer-assignments/${student.id}`, 'DELETE', trainerCookie)).status, 204);
  assert.equal(await db.getRepository(TrainerAssignmentSchema).countBy({ studentId: student.id }), 0);
  assert.equal((await call(`students/${student.id}/plans`, 'GET', trainerCookie)).status, 403);
  assert.deepEqual(await (await call('students', 'GET', trainerCookie)).json(), []);
  assert.ok(await db.getRepository(TrainingPlanSchema).findOneBy({ id: plan.id }), 'el plan del alumno se conserva');
  assert.deepEqual(await (await call('trainer-requests/current', 'GET', studentCookie)).json(), { status: 'unassigned' });
  assert.equal((await call(`trainer-assignments/${student.id}`, 'DELETE', trainerCookie)).status, 404);

  // US-019 por el alumno.
  await link();
  assert.equal((await call('trainer-assignments/current', 'DELETE', trainerCookie)).status, 403);
  assert.equal((await call('trainer-assignments/current', 'DELETE', studentCookie)).status, 204);
  assert.equal(await db.getRepository(TrainerAssignmentSchema).countBy({ studentId: student.id }), 0);
  assert.equal((await call('trainer-assignments/current', 'DELETE', studentCookie)).status, 404);
  assert.ok(await db.getRepository(TrainingPlanSchema).findOneBy({ id: plan.id }));

  // US-020: listado del administrador.
  await link();
  const pending = await db.getRepository(TrainerRequestSchema).save({ studentId: otherStudent.id, trainerId: trainer.id, status: 'pending' });
  for (const cookie of [studentCookie, trainerCookie]) assert.equal((await call('trainer-accounts', 'GET', cookie)).status, 403);
  let response = await call('trainer-accounts', 'GET', adminCookie);
  assert.equal(response.status, 200);
  const listed = (await response.json()).find(account => account.id === trainer.id);
  assert.deepEqual(listed, { id: trainer.id, firstName: 'Prueba', lastName: 'Vinculo', email: trainer.email, availability: 'Mañanas', disabled: false, studentCount: 1, activeStudents: 0, expiredPrograms: 0 });

  // US-028: detalle del entrenador con sus alumnos y solicitudes pendientes.
  for (const cookie of [studentCookie, trainerCookie]) assert.equal((await call(`trainer-accounts/${trainer.id}`, 'GET', cookie)).status, 403);
  assert.equal((await call(`trainer-accounts/${student.id}`, 'GET', adminCookie)).status, 404);
  response = await call(`trainer-accounts/${trainer.id}`, 'GET', adminCookie);
  assert.equal(response.status, 200);
  const detail = await response.json();
  assert.deepEqual({ ...detail, students: undefined }, { ...listed, pendingRequests: 1, students: undefined });
  assert.deepEqual(detail.students.map(item => [item.id, item.lastWorkoutDate]), [[student.id, null]]);

  // US-020: baja del entrenador.
  for (const cookie of [studentCookie, trainerCookie]) assert.equal((await call(`trainer-accounts/${trainer.id}/disable`, 'POST', cookie)).status, 403);
  assert.equal((await call('trainer-accounts/4294967295/disable', 'POST', adminCookie)).status, 404);
  assert.equal((await call(`trainer-accounts/${student.id}/disable`, 'POST', adminCookie)).status, 404);
  response = await call(`trainer-accounts/${trainer.id}/disable`, 'POST', adminCookie);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { endedAssignments: 1 });
  assert.equal((await call(`trainer-accounts/${trainer.id}/disable`, 'POST', adminCookie)).status, 409);
  assert.ok((await db.getRepository(UserSchema).findOneByOrFail({ id: trainer.id })).disabledAt);
  assert.equal(await db.getRepository(TrainerAssignmentSchema).countBy({ trainerId: trainer.id }), 0);
  assert.equal((await db.getRepository(TrainerRequestSchema).findOneByOrFail({ id: pending.id })).status, 'cancelled');
  assert.ok(await db.getRepository(TrainingPlanSchema).findOneBy({ id: plan.id }), 'el alumno conserva su plan');
  // El entrenador dado de baja pierde la sesión abierta y no puede volver a ingresar.
  assert.equal((await call('session', 'GET', trainerCookie)).status, 401);
  assert.equal((await call('students', 'GET', trainerCookie)).status, 401);
  response = await signIn(trainer);
  assert.equal(response.status, 403);
  assert.match((await response.json()).message, /dada de baja/);
  // Deja de aparecer para los alumnos, que ya no pueden solicitarlo.
  const visible = await (await call('trainers', 'GET', studentCookie)).json();
  assert.equal(visible.some(item => item.id === trainer.id), false);
  assert.ok(visible.some(item => item.id === otherTrainer.id));
  assert.equal((await call('trainer-requests', 'POST', studentCookie, { trainerId: trainer.id })).status, 404);
  response = await call('trainer-accounts', 'GET', adminCookie);
  assert.deepEqual((await response.json()).find(account => account.id === trainer.id), { ...listed, disabled: true, studentCount: 0 });
});
