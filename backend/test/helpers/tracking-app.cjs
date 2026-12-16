/**
 * Utilidades de los tests HTTP + MySQL de seguimiento (US-008, US-016, US-017, US-021, US-022 y US-023).
 * Levanta la aplicación, crea cuentas con sesión, planificación y entrenamientos cargados directamente en
 * la base, y borra todo lo creado al terminar el test. Las cuentas usan el dominio @example.test.
 */
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

async function startTrackingApp(t, prefix) {
  const { NestFactory } = await import('@nestjs/core');
  const { DataSource } = await import('typeorm');
  const { AppModule } = await import('../../dist/app.module.js');
  const { UserSchema } = await import('../../dist/users/infrastructure/typeorm-user.repository.js');
  const { hashPassword } = await import('../../dist/users/infrastructure/hash-password.js');
  const { Clock } = await import('../../dist/shared/clock.js');
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  await app.listen(0, '127.0.0.1');
  const db = app.get(DataSource), today = app.get(Clock).today();
  const accounts = [], plans = [], exercises = [];
  const password = 'Clave123', passwordHash = await hashPassword(password);
  const port = app.getHttpServer().address().port;

  t.after(async () => {
    try {
      const ids = accounts.map((account) => account.id);
      if (ids.length) {
        await db.query('DELETE s FROM workout_sets s JOIN workout_exercises e ON e.id = s.workout_exercise_id JOIN workouts w ON w.id = e.workout_id WHERE w.student_id IN (?)', [ids]);
        await db.query('DELETE e FROM workout_exercises e JOIN workouts w ON w.id = e.workout_id WHERE w.student_id IN (?)', [ids]);
        await db.query('DELETE FROM workouts WHERE student_id IN (?)', [ids]);
      }
      for (const plan of plans) {
        await db.query('DELETE e FROM routine_exercises e JOIN training_routines r ON r.id = e.routine_id JOIN training_programs p ON p.id = r.program_id WHERE p.plan_id = ?', [plan]);
        await db.query('DELETE r FROM training_routines r JOIN training_programs p ON p.id = r.program_id WHERE p.plan_id = ?', [plan]);
        await db.query('DELETE FROM training_programs WHERE plan_id = ?', [plan]);
        await db.query('DELETE FROM training_plans WHERE id = ?', [plan]);
      }
      if (ids.length) await db.query('DELETE FROM trainer_assignments WHERE student_id IN (?) OR trainer_id IN (?)', [ids, ids]);
      if (ids.length) await db.query('DELETE FROM trainer_requests WHERE student_id IN (?) OR trainer_id IN (?)', [ids, ids]);
      if (ids.length) await db.query('DELETE FROM student_notes WHERE student_id IN (?) OR trainer_id IN (?)', [ids, ids]);
      for (const account of accounts) {
        await db.query("DELETE FROM sessions WHERE JSON_UNQUOTE(JSON_EXTRACT(data, '$.userId')) = ?", [String(account.id)]);
        await db.getRepository(UserSchema).delete({ id: account.id });
      }
      for (const id of exercises) await db.query('DELETE FROM exercises WHERE id = ?', [id]);
    } finally { await app.close(); }
  });

  /** Llamada HTTP con el origen del frontend; el cuerpo se envía como JSON. */
  const call = (path, cookie, method = 'GET', body) => fetch(`http://127.0.0.1:${port}/users/${path}`, {
    method, headers: { Origin: 'http://127.0.0.1:5173', ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  /** Crea una cuenta y, salvo `login: false`, inicia sesión y devuelve también la cookie (el login tiene límite de intentos). */
  async function account(role, firstName = 'Prueba', lastName = 'Seguimiento', { login = true } = {}) {
    const saved = await db.getRepository(UserSchema).save({ firstName, lastName, email: `${prefix}-${randomUUID()}@example.test`, role, passwordHash });
    accounts.push(saved);
    if (!login) return { id: saved.id, firstName, lastName, cookie: null };
    const response = await call('session', null, 'POST', { email: saved.email, password });
    assert.equal(response.status, 200); await response.arrayBuffer();
    const cookie = response.headers.getSetCookie().find((header) => /Path=\/users;/i.test(header)).split(';')[0];
    return { id: saved.id, firstName, lastName, cookie };
  }

  const link = (student, trainer) => db.query('INSERT INTO trainer_assignments (student_id, trainer_id) VALUES (?, ?)', [student.id, trainer.id]);

  /** Plan con un programa; por defecto activo y vigente. */
  async function planning(student, program = {}) {
    const { insertId: plan } = await db.query("INSERT INTO training_plans (student_id, name, objective) VALUES (?, 'Plan', 'Objetivo')", [student.id]);
    plans.push(plan);
    const status = program.status ?? 'active';
    const { insertId: programId } = await db.query(
      `INSERT INTO training_programs (plan_id, name, start_date, end_date, status, activated_at, finished_at, finished_on)
       VALUES (?, ?, ?, ?, ?, ${status === 'inactive' ? 'NULL' : 'NOW(3)'}, ${status === 'finished' ? 'NOW(3)' : 'NULL'}, ?)`,
      [plan, program.name ?? 'Programa', program.startDate ?? '2026-01-01', program.endDate ?? '2097-12-31', status, status === 'finished' ? program.finishedOn ?? today : null]);
    return { plan, program: programId };
  }

  async function exercise(name) {
    const { insertId } = await db.query(
      "INSERT INTO exercises (source, source_id, name, body_part, equipment, target, instructions) VALUES ('test', ?, ?, 'legs', 'barbell', 'quads', 'Instrucciones')",
      [randomUUID(), name]);
    exercises.push(insertId);
    return insertId;
  }

  /**
   * Inserta un entrenamiento con su copia de la prescripción y sus series. Cada ejercicio indica sus
   * series en orden; las que superan `setCount` son adicionales.
   */
  async function workout(student, program, data) {
    const status = data.status ?? 'completed';
    const startedAt = data.startedAt ?? `${data.date ?? today}T15:00:00.000Z`;
    const endedAt = status === 'in_progress' ? null : data.endedAt ?? new Date(Date.parse(startedAt) + 3600_000).toISOString();
    const { insertId: workoutId } = await db.query(`
      INSERT INTO workouts (student_id, program_id, routine_id, routine_name, routine_description, routine_position, status, workout_date, started_at, ended_at, comment)
      VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)
    `, [student.id, program, data.routineId ?? 4_000_000_000 + Math.floor(Math.random() * 290_000_000), data.routineName ?? 'Día A', data.routinePosition ?? 1, status, data.date ?? today,
      new Date(startedAt), endedAt === null ? null : new Date(endedAt), data.comment ?? null]);
    for (const [index, entry] of (data.exercises ?? []).entries()) {
      const { insertId: entryId } = await db.query(`
        INSERT INTO workout_exercises (workout_id, position, exercise_id, exercise_name, measurement_type, set_count,
          recommended_repetitions, recommended_duration_seconds, recommended_weight_kg, rest_seconds, recommended_rir, comment)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)
      `, [workoutId, index + 1, entry.exerciseId, entry.name ?? 'Ejercicio', entry.measurementType ?? 'repetitions', entry.setCount,
        entry.recommendedRepetitions ?? null, entry.recommendedDurationSeconds ?? null, entry.recommendedWeightKg ?? null, entry.comment ?? null]);
      for (const [setIndex, set] of entry.sets.entries()) {
        await db.query('INSERT INTO workout_sets (workout_exercise_id, set_number, status, repetitions, duration_seconds, weight_kg) VALUES (?, ?, ?, ?, ?, ?)',
          [entryId, setIndex + 1, set.status ?? 'done', set.repetitions ?? null, set.durationSeconds ?? null, set.weightKg ?? null]);
      }
    }
    return workoutId;
  }

  return { app, db, today, call, account, link, planning, exercise, workout };
}

module.exports = { startTrackingApp };
