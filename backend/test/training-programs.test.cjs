const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');

const input = { name: 'Programa 1', startDate: '2026-05-11', endDate: '2026-06-05' };
const program = (id, startDate, endDate, status = 'inactive', finishedOn = null) => ({ id, planId: 2, name: 'P' + id, startDate, endDate, status, finishedOn });
const fixedClock = (today) => ({ today: () => today, now: () => new Date(today + 'T15:00:00Z') });

test('el programa valida nombre y fechas reales y nace inactivo', async () => {
  const { createTrainingProgram, InvalidTrainingProgramError } = await import('../dist/plans/domain/training-program.js');
  assert.deepEqual(createTrainingProgram(2, { ...input, name: ' Programa 1 ' }), { planId: 2, ...input, status: 'inactive', finishedOn: null });
  for (const [startDate, endDate] of [['2024-02-29', '2024-02-29'], ['1000-01-01', '9999-12-31']]) {
    assert.equal(createTrainingProgram(2, { ...input, startDate, endDate }).endDate, endDate);
  }
  assert.equal([...createTrainingProgram(2, { ...input, name: '\u{10400}'.repeat(200) }).name].length, 200);
  for (const [field, value] of [['name', ' '], ['name', 'x'.repeat(201)], ['startDate', '2026-02-29'], ['startDate', '2026-04-31'], ['startDate', '11/05/2026'], ['startDate', '2026-5-11'], ['startDate', '0000-01-01'], ['endDate', ''], ['endDate', '2026-05-10'], ['endDate', '2026-06-05T00:00:00Z']]) {
    assert.throws(() => createTrainingProgram(2, { ...input, [field]: value }), (error) => error instanceof InvalidTrainingProgramError && Boolean(error.fieldErrors[field]));
  }
});

test('un programa finalizado ocupa hasta el día anterior a su finalización, sin superar su fin planificado', async () => {
  const { occupiedPeriod, assertNoOverlap, TrainingProgramOverlapError } = await import('../dist/plans/domain/training-program.js');
  assert.deepEqual(occupiedPeriod(program(1, '2026-03-01', '2026-03-31')), { start: '2026-03-01', end: '2026-03-31' });
  assert.deepEqual(occupiedPeriod(program(1, '2026-03-01', '2026-03-31', 'active')), { start: '2026-03-01', end: '2026-03-31' });
  // Finalizado antes: libera los días restantes.
  assert.deepEqual(occupiedPeriod(program(1, '2026-03-01', '2026-03-31', 'finished', '2026-03-15')), { start: '2026-03-01', end: '2026-03-14' });
  // Finalizado tarde: no se extiende más allá del fin planificado.
  assert.deepEqual(occupiedPeriod(program(1, '2026-03-01', '2026-03-31', 'finished', '2026-04-10')), { start: '2026-03-01', end: '2026-03-31' });
  // Finalizado el mismo día en que empezó: no ocupa días.
  assert.equal(occupiedPeriod(program(1, '2026-03-01', '2026-03-31', 'finished', '2026-03-01')), null);

  const early = [program(1, '2026-03-01', '2026-03-31', 'finished', '2026-03-15')];
  assertNoOverlap({ startDate: '2026-03-15', endDate: '2026-04-15' }, early);
  assert.throws(() => assertNoOverlap({ startDate: '2026-03-14', endDate: '2026-04-15' }, early), TrainingProgramOverlapError);
  // Un programa siguiente guardado antes no queda superpuesto cuando el anterior se finaliza tarde.
  assertNoOverlap({ id: 2, startDate: '2026-04-01', endDate: '2026-04-30' }, [program(1, '2026-03-01', '2026-03-31', 'finished', '2026-04-10'), program(2, '2026-04-01', '2026-04-30')]);
  const planned = [program(1, '2026-03-01', '2026-03-31', 'active'), program(2, '2026-05-01', '2026-05-31')];
  assertNoOverlap({ startDate: '2026-04-01', endDate: '2026-04-30' }, planned);
  for (const [startDate, endDate] of [['2026-03-31', '2026-04-10'], ['2026-04-20', '2026-05-01'], ['2026-02-01', '2026-06-30'], ['2026-03-10', '2026-03-12']]) {
    assert.throws(() => assertNoOverlap({ startDate, endDate }, planned), (error) => error instanceof TrainingProgramOverlapError && /«P\d»/u.test(error.message), startDate);
  }
  // Al editar, el propio programa no cuenta.
  assertNoOverlap({ id: 1, startDate: '2026-03-01', endDate: '2026-04-30' }, planned);
});

test('se activa el inactivo en fecha más antiguo solo si no hay otro activo, y cada estado limita sus cambios', async () => {
  const { programToActivate, assertEditable, assertDeletable, assertActive, TrainingProgramStateError, InvalidTrainingProgramError } = await import('../dist/plans/domain/training-program.js');
  const due = [program(3, '2026-05-05', '2026-05-20'), program(2, '2026-05-01', '2026-05-03'), program(4, '2026-06-01', '2026-06-30')];
  assert.equal(programToActivate(due, '2026-05-10').id, 2);
  assert.equal(programToActivate(due, '2026-04-30'), null);
  assert.equal(programToActivate([program(5, '2026-05-01', '2026-05-02'), program(1, '2026-05-01', '2026-05-02')], '2026-05-01').id, 1);
  assert.equal(programToActivate([...due, program(9, '2026-01-01', '2026-01-31', 'active')], '2026-05-10'), null);
  assert.equal(programToActivate([program(9, '2026-01-01', '2026-01-31', 'finished', '2026-02-01')], '2026-05-10'), null);

  assertEditable(program(1, '2026-05-01', '2026-05-31'), { name: 'x', startDate: '2026-06-01', endDate: '2026-06-30' });
  assertEditable(program(1, '2026-05-01', '2026-05-31', 'active'), { name: 'x', startDate: '2026-05-01', endDate: '2026-07-31' });
  assert.throws(() => assertEditable(program(1, '2026-05-01', '2026-05-31', 'active'), { name: 'x', startDate: '2026-05-02', endDate: '2026-05-31' }), (error) => error instanceof InvalidTrainingProgramError && Boolean(error.fieldErrors.startDate));
  assert.throws(() => assertEditable(program(1, '2026-05-01', '2026-05-31', 'finished', '2026-05-10'), { name: 'x', startDate: '2026-05-01', endDate: '2026-05-31' }), TrainingProgramStateError);
  assertDeletable(program(1, '2026-05-01', '2026-05-31'));
  assertDeletable(program(1, '2026-05-01', '2026-05-31', 'active'));
  assert.throws(() => assertDeletable(program(1, '2026-05-01', '2026-05-31', 'finished', '2026-05-10')), TrainingProgramStateError);
  assertActive(program(1, '2026-05-01', '2026-05-31', 'active'), 'finalizar');
  for (const status of ['inactive', 'finished']) assert.throws(() => assertActive(program(1, '2026-05-01', '2026-05-31', status, '2026-05-10'), 'finalizar'), TrainingProgramStateError);
});

/** Repositorio en memoria que respeta el contrato de la transacción del plan. */
function memoryPrograms(initial = []) {
  const state = { rows: initial.map((row) => ({ ...row })), nextId: 100, copies: [], planExists: true, locks: 0 };
  const visible = (planId) => state.rows.filter((row) => row.planId === planId && !row.deleted);
  const find = (id) => state.rows.find((row) => row.id === id);
  return {
    state,
    withPlan: async (planId, action) => {
      const { TrainingPlanNotFoundError } = await import('../dist/plans/domain/training-plan.js');
      if (!state.planExists) throw new TrainingPlanNotFoundError();
      state.locks++;
      // Igual que la transacción real: si la operación falla, no queda ningún cambio.
      const snapshot = state.rows.map((row) => ({ ...row })), copies = state.copies.length;
      try {
        return await action({
        programs: async () => visible(planId).map(({ deleted, ...row }) => ({ ...row })).sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id - b.id),
        insert: async (input, activatedAt) => { const saved = { ...input, id: state.nextId++ }; state.rows.push({ ...saved, activatedAt }); return { ...saved }; },
        update: async (id, details) => { Object.assign(find(id), details); },
        activate: async (id, at) => { Object.assign(find(id), { status: 'active', activatedAt: at }); },
        finish: async (id, _at, on) => { Object.assign(find(id), { status: 'finished', finishedOn: on }); },
        remove: async (id) => { Object.assign(find(id), { deleted: true }); },
        copyRoutines: async (from, to) => { state.copies.push([from, to]); return { withoutExercises: ['Rutina vacía'] }; },
        });
      } catch (error) {
        state.rows = snapshot; state.copies.length = copies;
        throw error;
      }
    },
    history: async () => [{ ...program(1, '2026-01-01', '2026-01-31', 'finished', '2026-02-01'), planName: 'Plan', deleted: false, activatedAt: 'interno' }],
    historyRoutines: async () => [],
  };
}

test('los casos de uso aplican el ciclo de vida dentro de la transacción del plan y autorizan primero', async () => {
  const { TrainingPrograms } = await import('../dist/plans/application/training-programs.js');
  const { PlanAccessError } = await import('../dist/plans/application/training-plans.js');
  const { TrainingPlanNotFoundError } = await import('../dist/plans/domain/training-plan.js');
  const { TrainingProgramOverlapError, TrainingProgramStateError, InvalidTrainingProgramError } = await import('../dist/plans/domain/training-program.js');
  const { TrainingProgramNotFoundError } = await import('../dist/plans/domain/training-routine.js');
  let allowed = true;
  const plans = {
    list: async (trainerId, studentId) => { assert.equal(trainerId, 1); assert.equal(studentId, 3); if (!allowed) throw new PlanAccessError(); return [{ id: 2 }]; },
    authorizeStudent: async () => { if (!allowed) throw new PlanAccessError(); },
  };
  const repository = memoryPrograms();
  const service = new TrainingPrograms(repository, plans, fixedClock('2026-05-10'));

  // Sin permiso no se abre la transacción del plan.
  allowed = false;
  for (const call of [() => service.list(1, 3, 2), () => service.create(1, 3, 2, input), () => service.history(1, 3)]) await assert.rejects(call(), PlanAccessError);
  assert.equal(repository.state.locks, 0);
  allowed = true;
  await assert.rejects(service.list(1, 3, 9), TrainingPlanNotFoundError);
  await assert.rejects(service.create(1, 3, 2, { ...input, endDate: '' }), InvalidTrainingProgramError);
  assert.equal(repository.state.locks, 0);

  // Inicio pasado sin otro activo: queda activo al crearlo. Uno futuro queda inactivo.
  const current = await service.create(1, 3, 2, { name: ' Actual ', startDate: '2026-05-01', endDate: '2026-05-20' });
  assert.deepEqual(current, { id: 100, planId: 2, name: 'Actual', startDate: '2026-05-01', endDate: '2026-05-20', status: 'active', finishedOn: null });
  const next = await service.create(1, 3, 2, { name: 'Siguiente', startDate: '2026-06-01', endDate: '2026-06-30' });
  assert.equal(next.status, 'inactive');
  await assert.rejects(service.create(1, 3, 2, { name: 'Pisa', startDate: '2026-05-20', endDate: '2026-05-25' }), TrainingProgramOverlapError);
  // Un inicio pasado con otro activo queda inactivo hasta que el activo se finalice.
  const waiting = await service.create(1, 3, 2, { name: 'Esperando', startDate: '2026-04-20', endDate: '2026-04-30' });
  assert.equal(waiting.status, 'inactive');

  // Edición: el activo conserva su inicio; el inactivo cambia libremente sin pisar a otros.
  await assert.rejects(service.update(1, 3, 2, current.id, { name: 'x', startDate: '2026-05-02', endDate: '2026-05-20' }), InvalidTrainingProgramError);
  assert.equal((await service.update(1, 3, 2, current.id, { name: 'Extendido', startDate: '2026-05-01', endDate: '2026-05-20' })).name, 'Extendido');
  await assert.rejects(service.update(1, 3, 2, current.id, { name: 'x', startDate: '2026-05-01', endDate: '2026-06-01' }), TrainingProgramOverlapError);
  await assert.rejects(service.update(1, 3, 2, 999, input), TrainingProgramNotFoundError);
  await assert.rejects(service.finish(1, 3, 2, next.id), TrainingProgramStateError);

  // Finalizar activa en el acto al siguiente que ya está en fecha.
  const finished = await service.finish(1, 3, 2, current.id);
  assert.deepEqual([finished.status, finished.finishedOn], ['finished', '2026-05-10']);
  assert.equal((await service.list(1, 3, 2)).find((item) => item.id === waiting.id).status, 'active');
  await assert.rejects(service.update(1, 3, 2, current.id, { name: 'x', startDate: '2026-05-01', endDate: '2026-05-20' }), TrainingProgramStateError);
  await assert.rejects(service.remove(1, 3, 2, current.id), TrainingProgramStateError);

  // Renovar finaliza el activo y crea el nuevo activo desde hoy, copiando rutinas solo si se pide.
  await assert.rejects(service.renew(1, 3, 2, next.id, { name: 'R', endDate: '2026-05-31', copyRoutines: true }), TrainingProgramStateError);
  const renewed = await service.renew(1, 3, 2, waiting.id, { name: ' Renovado ', endDate: '2026-05-31', copyRoutines: true });
  assert.deepEqual(renewed.previous, { ...waiting, status: 'finished', finishedOn: '2026-05-10' });
  assert.deepEqual(renewed.program, { id: renewed.program.id, planId: 2, name: 'Renovado', startDate: '2026-05-10', endDate: '2026-05-31', status: 'active', finishedOn: null });
  assert.deepEqual(renewed.routinesWithoutExercises, ['Rutina vacía']);
  assert.deepEqual(repository.state.copies, [[waiting.id, renewed.program.id]]);
  await assert.rejects(service.renew(1, 3, 2, renewed.program.id, { name: 'Pisa', endDate: '2026-06-15', copyRoutines: false }), TrainingProgramOverlapError);
  await assert.rejects(service.renew(1, 3, 2, renewed.program.id, { name: 'x', endDate: '2026-05-09', copyRoutines: false }), InvalidTrainingProgramError);
  const plain = await service.renew(1, 3, 2, renewed.program.id, { name: 'Sin rutinas', endDate: '2026-05-20', copyRoutines: false });
  assert.deepEqual(plain.routinesWithoutExercises, []);
  assert.equal(repository.state.copies.length, 1);

  // US-010: copiar un programa finalizado o activo crea uno nuevo con sus rutinas; uno inactivo no se copia.
  await assert.rejects(service.copy(1, 3, 2, next.id, { name: 'C', startDate: '2026-07-01', endDate: '2026-07-31' }), TrainingProgramStateError);
  await assert.rejects(service.copy(1, 3, 2, renewed.program.id, { name: 'Pisa', startDate: '2026-06-10', endDate: '2026-06-12' }), TrainingProgramOverlapError);
  await assert.rejects(service.copy(1, 3, 2, 999, { name: 'C', startDate: '2026-07-01', endDate: '2026-07-31' }), TrainingProgramNotFoundError);
  const copied = await service.copy(1, 3, 2, renewed.program.id, { name: ' Copia ', startDate: '2026-07-01', endDate: '2026-07-31' });
  assert.deepEqual(copied, { program: { id: copied.program.id, planId: 2, name: 'Copia', startDate: '2026-07-01', endDate: '2026-07-31', status: 'inactive', finishedOn: null }, routinesWithoutExercises: ['Rutina vacía'] });
  assert.deepEqual(repository.state.copies.at(-1), [renewed.program.id, copied.program.id]);
  await service.copy(1, 3, 2, plain.program.id, { name: 'Del activo', startDate: '2026-08-01', endDate: '2026-08-31' });

  // Eliminar el activo lo retira sin finalizarlo y activa al siguiente en fecha; los inactivos también se eliminan.
  repository.state.rows.push({ ...program(50, '2026-05-05', '2026-05-09'), planId: 2 });
  await service.remove(1, 3, 2, plain.program.id);
  assert.equal(repository.state.rows.find((row) => row.id === plain.program.id).status, 'active');
  assert.equal((await service.list(1, 3, 2)).find((item) => item.id === 50).status, 'active');
  await service.remove(1, 3, 2, next.id);
  assert.ok(!(await service.list(1, 3, 2)).some((item) => item.id === next.id));

  // El historial y su detalle usan la autorización del alumno y no exponen campos internos.
  assert.deepEqual(await service.history(1, 3), [{ ...program(1, '2026-01-01', '2026-01-31', 'finished', '2026-02-01'), planName: 'Plan', deleted: false }]);
  assert.deepEqual(await service.historyProgram(1, 3, 1), { program: { ...program(1, '2026-01-01', '2026-01-31', 'finished', '2026-02-01'), planName: 'Plan', deleted: false }, routines: [] });
  await assert.rejects(service.historyProgram(1, 3, 2), TrainingProgramNotFoundError);
  repository.state.planExists = false;
  await assert.rejects(service.list(1, 3, 2), TrainingPlanNotFoundError);
});

test('el controlador exige campos permitidos, toma el entrenador de la sesión y oculta errores internos', async () => {
  const { TrainingProgramsController, ProgramHistoryController } = await import('../dist/plans/presentation/training-programs.controller.js');
  const { PlanAccessError } = await import('../dist/plans/application/training-plans.js');
  const { TrainingPlanNotFoundError } = await import('../dist/plans/domain/training-plan.js');
  const { InvalidTrainingProgramError, TrainingProgramOverlapError, TrainingProgramStateError } = await import('../dist/plans/domain/training-program.js');
  const { TrainingProgramNotFoundError } = await import('../dist/plans/domain/training-routine.js');
  const calls = [], req = { session: { userId: 7 }, query: { trainerId: 9 } };
  const record = (name) => async (...args) => { calls.push([name, ...args]); };
  const controller = new TrainingProgramsController({ list: record('list'), create: record('create'), update: record('update'), finish: record('finish'), renew: record('renew'), copy: record('copy'), remove: record('remove') });
  for (const id of ['x', '-1', '0', '1.2', '4294967296']) {
    assert.throws(() => controller.list(id, '2', req), (error) => error.getStatus() === 400);
    assert.throws(() => controller.create('3', id, input, req), (error) => error.getStatus() === 400);
    assert.throws(() => controller.update('3', '2', id, input, req), (error) => error.getStatus() === 400);
    assert.throws(() => controller.finish('3', '2', id, req), (error) => error.getStatus() === 400);
    await assert.rejects(controller.remove('3', '2', id, req), (error) => error.getStatus() === 400);
  }
  for (const body of [null, [], {}, { ...input, name: 1 }, { ...input, startDate: null }, { ...input, endDate: [] }, ...['trainerId', 'studentId', 'planId', 'id', 'status', 'active', 'routines', 'finishedOn'].map((field) => ({ ...input, [field]: 1 }))]) {
    assert.throws(() => controller.create('3', '2', body, req), (error) => error.getStatus() === 400);
    assert.throws(() => controller.update('3', '2', '4', body, req), (error) => error.getStatus() === 400);
    assert.throws(() => controller.copy('3', '2', '4', body, req), (error) => error.getStatus() === 400);
  }
  for (const body of [null, [], {}, { name: 'R' }, { endDate: '2026-06-01' }, { name: 'R', endDate: '2026-06-01', copyRoutines: 'true' }, { name: 'R', endDate: '2026-06-01', startDate: '2026-01-01' }, { name: 'R', endDate: '2026-06-01', status: 'active' }]) {
    assert.throws(() => controller.renew('3', '2', '4', body, req), (error) => error.getStatus() === 400);
  }
  await controller.list('3', '2', req); await controller.create('3', '2', input, req); await controller.update('3', '2', '4', input, req);
  await controller.finish('3', '2', '4', req); await controller.remove('3', '2', '4', req);
  await controller.renew('3', '2', '4', { name: 'R', endDate: '2026-06-01' }, req);
  await controller.renew('3', '2', '4', { name: 'R', endDate: '2026-06-01', copyRoutines: false }, req);
  await controller.copy('3', '2', '4', input, req);
  assert.deepEqual(calls, [
    ['list', 7, 3, 2], ['create', 7, 3, 2, input], ['update', 7, 3, 2, 4, input], ['finish', 7, 3, 2, 4], ['remove', 7, 3, 2, 4],
    ['renew', 7, 3, 2, 4, { name: 'R', endDate: '2026-06-01', copyRoutines: true }], ['renew', 7, 3, 2, 4, { name: 'R', endDate: '2026-06-01', copyRoutines: false }],
    ['copy', 7, 3, 2, 4, input],
  ]);
  const overlap = new TrainingProgramOverlapError({ name: 'Otro', startDate: '2026-01-01', endDate: '2026-01-31' });
  for (const [error, status] of [[new PlanAccessError('Sin permiso'), 403], [new TrainingPlanNotFoundError(), 404], [new TrainingProgramNotFoundError(), 404], [new InvalidTrainingProgramError({ endDate: 'Inválida' }), 400], [overlap, 409], [new TrainingProgramStateError('Estado'), 409], [new Error('SQL y credenciales'), 500]]) {
    const failing = new TrainingProgramsController({ list: async () => { throw error; } });
    await assert.rejects(failing.list('3', '2', req), (failure) => failure.getStatus() === status && !JSON.stringify(failure.getResponse()).includes('SQL'));
  }
  await assert.rejects(new TrainingProgramsController({ create: async () => { throw overlap; } }).create('3', '2', input, req),
    (failure) => failure.getStatus() === 409 && failure.getResponse().fieldErrors.startDate === overlap.message);
  const history = new ProgramHistoryController({ history: record('history'), historyProgram: record('historyProgram') });
  assert.throws(() => history.get('3', 'x', req), (error) => error.getStatus() === 400);
  await history.list('3', req); await history.get('3', '5', req);
  assert.deepEqual(calls.slice(-2), [['history', 7, 3], ['historyProgram', 7, 3, 5]]);
});

test('HTTP y MySQL aplican el ciclo de vida, la superposición, la renovación y la eliminación con el plan', { timeout: 60000 }, async (t) => {
  const { NestFactory } = await import('@nestjs/core');
  const { DataSource } = await import('typeorm');
  const { AppModule } = await import('../dist/app.module.js');
  const { UserSchema } = await import('../dist/users/infrastructure/typeorm-user.repository.js');
  const { TrainerAssignmentSchema } = await import('../dist/users/infrastructure/typeorm-trainer-request.repository.js');
  const { TrainingPlanSchema } = await import('../dist/plans/infrastructure/typeorm-training-plan.repository.js');
  const { calendarDateIn, addDays, DEFAULT_TIME_ZONE } = await import('../dist/shared/clock.js');
  const { hashPassword } = await import('../dist/users/infrastructure/hash-password.js');
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  await app.listen(0, '127.0.0.1');
  const db = app.get(DataSource), users = db.getRepository(UserSchema), plans = db.getRepository(TrainingPlanSchema);
  const accounts = [];
  t.after(async () => {
    try {
      for (const account of accounts.filter((user) => user.role === 'student')) {
        const ids = 'SELECT id FROM training_programs WHERE plan_id IN (SELECT id FROM training_plans WHERE student_id = ?)';
        await db.query(`DELETE FROM routine_exercises WHERE routine_id IN (SELECT id FROM training_routines WHERE program_id IN (${ids}))`, [account.id]);
        await db.query(`DELETE FROM training_routines WHERE program_id IN (${ids})`, [account.id]);
        await db.query('DELETE FROM training_programs WHERE plan_id IN (SELECT id FROM training_plans WHERE student_id = ?)', [account.id]);
        await db.query('DELETE FROM training_plans WHERE student_id = ?', [account.id]);
        await db.getRepository(TrainerAssignmentSchema).delete({ studentId: account.id });
      }
      for (const account of accounts) {
        await db.query("DELETE FROM sessions WHERE JSON_UNQUOTE(JSON_EXTRACT(data, '$.userId')) = ?", [String(account.id)]);
        await users.delete({ id: account.id });
      }
    } finally { await app.close(); }
  });
  const password = 'Clave123', passwordHash = await hashPassword(password);
  for (const role of ['trainer', 'trainer', 'student', 'student', 'admin']) accounts.push(await users.save({ firstName: 'Prueba', lastName: 'Programas', email: `training-program-test-${randomUUID()}@example.test`, role, passwordHash }));
  const [trainer, otherTrainer, student, otherStudent, admin] = accounts;
  await db.getRepository(TrainerAssignmentSchema).insert([{ studentId: student.id, trainerId: trainer.id }, { studentId: otherStudent.id, trainerId: trainer.id }]);
  const [plan, otherPlan] = await plans.save([{ studentId: student.id, name: 'Plan prueba', objective: 'Objetivo' }, { studentId: otherStudent.id, name: 'Otro plan', objective: 'Objetivo' }]);
  const call = async (route, method = 'GET', cookie, body, origin = 'http://127.0.0.1:5173') => {
    const response = await fetch(`http://127.0.0.1:${app.getHttpServer().address().port}/users/${route}`, {
      method, headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
  };
  const cookies = [];
  for (const account of [trainer, otherTrainer, student, admin]) {
    const response = await fetch(`http://127.0.0.1:${app.getHttpServer().address().port}/users/session`, { method: 'POST', headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: account.email, password }) });
    assert.equal(response.status, 200); await response.arrayBuffer();
    cookies.push(response.headers.getSetCookie().find((header) => /Path=\/users;/i.test(header)).split(';')[0]);
  }
  const [trainerCookie, otherTrainerCookie, studentCookie, adminCookie] = cookies;
  const today = calendarDateIn(new Date(), DEFAULT_TIME_ZONE), day = (offset) => addDays(today, offset);
  const route = `students/${student.id}/plans/${plan.id}/programs`;
  const row = async (id) => {
    const [{ deleted, activated, ...rest }] = await db.query('SELECT status, finished_on AS finishedOn, deleted_at IS NOT NULL AS deleted, activated_at IS NOT NULL AS activated FROM training_programs WHERE id = ?', [id]);
    return { ...rest, deleted: Number(deleted), activated: Number(activated) };
  };

  // Permisos.
  for (const [path, method, body] of [[route, 'GET'], [route, 'POST', input], [`${route}/1`, 'PUT', input], [`${route}/1/finish`, 'POST'], [`${route}/1/renew`, 'POST', { name: 'R', endDate: day(1) }], [`${route}/1`, 'DELETE'], [`students/${student.id}/program-history`, 'GET']]) {
    assert.equal((await call(path, method, null, body)).status, 401, path);
    for (const cookie of [otherTrainerCookie, studentCookie, adminCookie]) assert.equal((await call(path, method, cookie, body)).status, 403, path);
  }
  assert.equal((await call(`students/${otherStudent.id}/plans/${plan.id}/programs`, 'GET', trainerCookie)).status, 404);
  assert.equal((await call(route, 'POST', trainerCookie, input, 'http://otro.example')).status, 403);
  for (const body of [{ ...input, planId: otherPlan.id }, { ...input, status: 'active' }, { ...input, startDate: '2026-02-29' }, { ...input, endDate: '2026-05-10' }, { ...input, name: ' ' }]) {
    assert.equal((await call(route, 'POST', trainerCookie, body)).status, 400);
  }
  let response = await call(route, 'GET', trainerCookie);
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store'); assert.deepEqual(response.body, []);

  // Crear: inicio pasado sin otro activo → activo; superposición → 409 con el campo; futuro → inactivo.
  response = await call(route, 'POST', trainerCookie, { name: ' Primero ', startDate: day(-10), endDate: day(10) });
  assert.equal(response.status, 201);
  const first = response.body;
  assert.deepEqual(first, { id: first.id, planId: plan.id, name: 'Primero', startDate: day(-10), endDate: day(10), status: 'active', finishedOn: null });
  response = await call(route, 'POST', trainerCookie, { name: 'Pisa', startDate: day(5), endDate: day(15) });
  assert.equal(response.status, 409); assert.match(response.body.fieldErrors.startDate, /«Primero»/u);
  const future = (await call(route, 'POST', trainerCookie, { name: 'Futuro', startDate: day(20), endDate: day(30) })).body;
  assert.equal(future.status, 'inactive');
  // MySQL impide dos activos no eliminados en el mismo plan.
  await assert.rejects(db.query("INSERT INTO training_programs (plan_id, name, start_date, end_date, status, activated_at) VALUES (?, 'Doble', ?, ?, 'active', NOW(3))", [plan.id, day(40), day(41)]), (error) => error.code === 'ER_DUP_ENTRY');
  await assert.rejects(db.query("INSERT INTO training_programs (plan_id, name, start_date, end_date, status) VALUES (?, 'Sin fecha', ?, ?, 'finished')", [plan.id, day(40), day(41)]), (error) => error.code === 'ER_CHECK_CONSTRAINT_VIOLATED');

  // Editar: el activo no cambia su inicio, sí su fin si no pisa a otro.
  assert.equal((await call(`${route}/${first.id}`, 'PUT', trainerCookie, { name: 'Primero', startDate: day(-9), endDate: day(10) })).status, 400);
  assert.equal((await call(`${route}/${first.id}`, 'PUT', trainerCookie, { name: 'Primero', startDate: day(-10), endDate: day(25) })).status, 409);
  response = await call(`${route}/${first.id}`, 'PUT', trainerCookie, { name: 'Primero editado', startDate: day(-10), endDate: day(12) });
  assert.equal(response.status, 200); assert.equal(response.body.endDate, day(12));
  assert.equal((await call(`${route}/${future.id}`, 'PUT', trainerCookie, { name: 'Futuro', startDate: day(21), endDate: day(30) })).body.startDate, day(21));

  // Rutinas del activo, una con ejercicios y otra vacía, para la copia de la renovación.
  const [exercise, otherExercise] = await db.query('SELECT id FROM exercises ORDER BY id LIMIT 2');
  // La rutina con ejercicios es el Día 2 aunque se creó primero: la copia sigue el orden de los días.
  const full = (await db.query('INSERT INTO training_routines (program_id, name, description, position) VALUES (?, ?, ?, 2)', [first.id, 'Día A', 'Fuerza'])).insertId;
  const empty = (await db.query('INSERT INTO training_routines (program_id, name, description, position) VALUES (?, ?, NULL, 1)', [first.id, 'Vacía'])).insertId;
  await db.query(`INSERT INTO routine_exercises (routine_id, exercise_id, set_count, measurement_type, recommended_repetitions, recommended_duration_seconds, recommended_weight_kg, rest_seconds, recommended_rir)
    VALUES (?, ?, 3, 'repetitions', 10, NULL, 20.5, 60, 2), (?, ?, 4, 'repetitions', 8, NULL, NULL, NULL, NULL), (?, ?, 2, 'duration', NULL, 45, NULL, 30, NULL)`, [full, otherExercise.id, full, exercise.id, full, exercise.id]);

  // Renovar: el anterior queda finalizado hoy y el nuevo activo desde hoy con las rutinas copiadas en orden.
  assert.equal((await call(`${route}/${future.id}/renew`, 'POST', trainerCookie, { name: 'R', endDate: day(5) })).status, 409);
  assert.equal((await call(`${route}/${first.id}/renew`, 'POST', trainerCookie, { name: 'Pisa', endDate: day(21) })).status, 409);
  assert.equal((await row(first.id)).status, 'active', 'una renovación rechazada no finaliza el anterior');
  response = await call(`${route}/${first.id}/renew`, 'POST', trainerCookie, { name: ' Renovado ', endDate: day(15) });
  assert.equal(response.status, 201);
  const renewed = response.body;
  assert.deepEqual(renewed.previous, { ...first, name: 'Primero editado', endDate: day(12), status: 'finished', finishedOn: today });
  assert.deepEqual(renewed.program, { id: renewed.program.id, planId: plan.id, name: 'Renovado', startDate: today, endDate: day(15), status: 'active', finishedOn: null });
  assert.deepEqual(renewed.routinesWithoutExercises, ['Vacía']);
  // Las copias conservan el día; la que tiene ejercicios queda lista y la vacía no.
  const copiedRoutines = await db.query('SELECT id, name, description, position, (ready_at IS NOT NULL) AS ready FROM training_routines WHERE program_id = ? ORDER BY position', [renewed.program.id]);
  assert.deepEqual(copiedRoutines.map(({ name, description, position, ready }) => ({ name, description, position, ready: Number(ready) })),
    [{ name: 'Vacía', description: null, position: 1, ready: 0 }, { name: 'Día A', description: 'Fuerza', position: 2, ready: 1 }]);
  const config = 'SELECT exercise_id AS exerciseId, set_count AS sets, measurement_type AS type, recommended_repetitions AS reps, recommended_duration_seconds AS duration, recommended_weight_kg AS kg, rest_seconds AS rest, recommended_rir AS rir FROM routine_exercises WHERE routine_id = ? ORDER BY id';
  assert.deepEqual(await db.query(config, [copiedRoutines[1].id]), await db.query(config, [full]));
  assert.deepEqual((await db.query(config, [copiedRoutines[1].id])).map((entry) => [entry.exerciseId, entry.type, entry.duration]), [[otherExercise.id, 'repetitions', null], [exercise.id, 'repetitions', null], [exercise.id, 'duration', 45]]);

  // Un finalizado es de solo lectura, también en sus rutinas y ejercicios.
  const oldRoutines = `${route}/${first.id}/routines`;
  assert.equal((await call(`${route}/${first.id}`, 'PUT', trainerCookie, { name: 'x', startDate: day(-10), endDate: day(12) })).status, 409);
  assert.equal((await call(`${route}/${first.id}`, 'DELETE', trainerCookie)).status, 409);
  assert.equal((await call(`${route}/${first.id}/finish`, 'POST', trainerCookie)).status, 409);
  assert.equal((await call(oldRoutines, 'POST', trainerCookie, { name: 'Nueva' })).status, 409);
  assert.equal((await call(`${oldRoutines}/${full}`, 'PUT', trainerCookie, { name: 'Cambio' })).status, 409);
  assert.equal((await call(`${oldRoutines}/${full}/exercises`, 'POST', trainerCookie, { exerciseId: exercise.id, setCount: 1, recommendedRepetitions: 1 })).status, 409);
  assert.equal((await call(oldRoutines, 'GET', trainerCookie)).status, 200, 'se puede consultar');

  // Eliminar un inactivo (borrado lógico) y luego el activo: se libera la restricción de un solo activo.
  assert.equal((await call(`${route}/${future.id}`, 'DELETE', trainerCookie)).status, 204);
  assert.deepEqual(await row(future.id), { status: 'inactive', finishedOn: null, deleted: 1, activated: 0 });
  assert.equal((await call(`${route}/${renewed.program.id}`, 'DELETE', trainerCookie)).status, 204);
  assert.deepEqual(await row(renewed.program.id), { status: 'active', finishedOn: null, deleted: 1, activated: 1 }, 'se elimina sin finalizarlo');
  assert.equal((await call(`${route}/${renewed.program.id}`, 'PUT', trainerCookie, { name: 'x', startDate: today, endDate: day(1) })).status, 404);
  response = await call(route, 'POST', trainerCookie, { name: 'Reemplazo', startDate: today, endDate: day(3) });
  assert.equal(response.status, 201); assert.equal(response.body.status, 'active');
  const replacement = response.body;
  assert.deepEqual((await call(route, 'GET', trainerCookie)).body.map((item) => item.id), [first.id, replacement.id]);

  // Finalizar y activar al acceder: un inactivo en fecha se activa en la siguiente consulta.
  assert.equal((await call(`${route}/${replacement.id}/finish`, 'POST', trainerCookie)).body.status, 'finished');
  await db.query("INSERT INTO training_programs (plan_id, name, start_date, end_date) VALUES (?, 'Pendiente', ?, ?)", [plan.id, today, day(2)]);
  const listed = (await call(route, 'GET', trainerCookie)).body;
  assert.equal(listed.find((item) => item.name === 'Pendiente').status, 'active');
  const pending = listed.find((item) => item.name === 'Pendiente');

  // Historial: finalizados y eliminados que llegaron a usarse; no el activo ni los inactivos eliminados.
  response = await call(`students/${student.id}/program-history`, 'GET', trainerCookie);
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.map(({ id, deleted, status }) => [id, deleted, status]).sort((a, b) => a[0] - b[0]),
    [[first.id, false, 'finished'], [renewed.program.id, true, 'active'], [replacement.id, false, 'finished']]);
  assert.deepEqual(Object.keys(response.body[0]).sort(), ['deleted', 'endDate', 'finishedOn', 'id', 'name', 'planId', 'planName', 'startDate', 'status']);
  response = await call(`students/${student.id}/program-history/${first.id}`, 'GET', trainerCookie);
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.routines.map((item) => [item.name, item.position, item.ready, item.exercises.length]), [['Vacía', 1, false, 0], ['Día A', 2, false, 3]]);
  assert.deepEqual(response.body.routines[1].exercises.map((entry) => [entry.measurementType, entry.recommendedRepetitions, entry.recommendedDurationSeconds]), [['repetitions', 10, null], ['repetitions', 8, null], ['duration', null, 45]]);
  assert.deepEqual(response.body.routines[1].exercises[0], {
    id: response.body.routines[1].exercises[0].id, routineId: full, exerciseId: otherExercise.id, setCount: 3, measurementType: 'repetitions', recommendedRepetitions: 10, recommendedDurationSeconds: null,
    recommendedWeightKg: 20.5, restSeconds: 60, recommendedRir: 2,
    exercise: response.body.routines[1].exercises[0].exercise,
  });
  for (const id of [future.id, pending.id, 4294967295]) assert.equal((await call(`students/${student.id}/program-history/${id}`, 'GET', trainerCookie)).status, 404);
  assert.equal((await call(`students/${student.id}/program-history/${first.id}`, 'GET', otherTrainerCookie)).status, 403);

  // Eliminar el plan elimina lógicamente todos sus programas sin finalizar el activo y permite un plan nuevo.
  assert.equal((await call(`students/${student.id}/plans/${plan.id}`, 'DELETE', trainerCookie)).status, 204);
  assert.deepEqual(await row(pending.id), { status: 'active', finishedOn: null, deleted: 1, activated: 1 });
  assert.deepEqual(await row(first.id), { status: 'finished', finishedOn: today, deleted: 1, activated: 1 });
  assert.equal((await db.query('SELECT COUNT(*) AS total FROM training_programs WHERE plan_id = ? AND deleted_at IS NULL', [plan.id]))[0].total, '0');
  assert.equal((await call(route, 'GET', trainerCookie)).status, 404);
  response = await call(`students/${student.id}/program-history`, 'GET', trainerCookie);
  assert.ok(response.body.some((item) => item.id === pending.id && item.deleted), 'el activo del plan eliminado queda en el historial');
  assert.ok(response.body.some((item) => item.id === first.id && item.deleted && item.status === 'finished'));
  const newPlan = (await call(`students/${student.id}/plans`, 'POST', trainerCookie, { name: 'Plan nuevo', objective: 'Objetivo' })).body;
  response = await call(`students/${student.id}/plans/${newPlan.id}/programs`, 'POST', trainerCookie, { name: 'Nuevo', startDate: today, endDate: day(5) });
  assert.equal(response.status, 201); assert.equal(response.body.status, 'active');

  // Dos creaciones simultáneas que se superponen: el bloqueo del plan deja pasar solo una.
  const otherRoute = `students/${otherStudent.id}/plans/${otherPlan.id}/programs`;
  const simultaneous = await Promise.all([call(otherRoute, 'POST', trainerCookie, input), call(otherRoute, 'POST', trainerCookie, input)]);
  assert.deepEqual(simultaneous.map((result) => result.status).sort(), [201, 409]);
});

test('la migración 011 se puede retomar si se interrumpe y no reactiva programas creados después', { timeout: 30000 }, async (t) => {
  const { NestFactory } = await import('@nestjs/core');
  const { DataSource } = await import('typeorm');
  const { DatabaseModule } = await import('../dist/infrastructure/database/database.module.js');
  const { ProgramLifecycle1792800000011 } = await import('../dist/infrastructure/database/migrations/1792800000011-program-lifecycle.js');
  const app = await NestFactory.createApplicationContext(DatabaseModule, { logger: false });
  const db = app.get(DataSource);
  const studentEmail = `migration-011-${randomUUID()}@example.test`;
  const [{ insertId: studentId }] = [await db.query("INSERT INTO users (first_name, last_name, email, password_hash, role) VALUES ('M', 'Igración', ?, 'x', 'student')", [studentEmail])];
  t.after(async () => {
    try {
      await db.query('DELETE FROM training_programs WHERE plan_id IN (SELECT id FROM training_plans WHERE student_id = ?)', [studentId]);
      await db.query('DELETE FROM training_plans WHERE student_id = ?', [studentId]);
      await db.query('DELETE FROM users WHERE id = ?', [studentId]);
    } finally { await app.close(); }
  });
  const runner = db.createQueryRunner();
  try {
    // Simula una interrupción después de agregar las columnas: faltan restricciones y la unicidad del activo.
    await runner.query('ALTER TABLE training_programs DROP INDEX UQ_active_training_program_plan');
    await runner.query('ALTER TABLE training_programs DROP COLUMN active_plan_id');
    await runner.query('ALTER TABLE training_programs DROP CHECK CK_training_program_finish');
    const { insertId: planId } = await runner.query("INSERT INTO training_plans (student_id, name, objective) VALUES (?, 'Plan', 'Objetivo')", [studentId]);
    const { insertId: programId } = await runner.query("INSERT INTO training_programs (plan_id, name, start_date, end_date) VALUES (?, 'Nuevo inactivo', '2030-01-01', '2030-01-31')", [planId]);
    await new ProgramLifecycle1792800000011().up(runner);
    await new ProgramLifecycle1792800000011().up(runner);
    const [created] = await runner.query('SELECT status, activated_at FROM training_programs WHERE id = ?', [programId]);
    assert.deepEqual([created.status, created.activated_at], ['inactive', null]);
    const checks = (await runner.query("SELECT CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'training_programs'")).map((row) => row.name);
    for (const name of ['CK_training_program_status', 'CK_training_program_activation', 'CK_training_program_finish', 'UQ_active_training_program_plan']) assert.ok(checks.includes(name), name);
    await runner.query("UPDATE training_programs SET status = 'active', activated_at = NOW(3) WHERE id = ?", [programId]);
    await assert.rejects(runner.query("INSERT INTO training_programs (plan_id, name, start_date, end_date, status, activated_at) VALUES (?, 'Otro', '2031-01-01', '2031-01-31', 'active', NOW(3))", [planId]), (error) => error.code === 'ER_DUP_ENTRY');
  } finally { await runner.release(); }
});
