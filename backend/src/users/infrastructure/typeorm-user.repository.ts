import { DataSource, EntitySchema, IsNull, QueryFailedError } from 'typeorm';
import type { User } from '../domain/user.js';
import { EmailAlreadyRegisteredError, UserRepository, type SavedUser, type TrainerAccount } from '../domain/user.repository.js';

// El mapeo queda en infraestructura para que User no importe decoradores del ORM.
export const UserSchema = new EntitySchema<User>({
  name: 'User',
  tableName: 'users',
  columns: {
    id: { type: 'int', unsigned: true, primary: true, generated: 'increment' },
    firstName: { name: 'first_name', type: 'varchar', length: 100 },
    lastName: { name: 'last_name', type: 'varchar', length: 100 },
    email: { type: 'varchar', length: 254, collation: 'utf8mb4_0900_as_ci' },
    passwordHash: { name: 'password_hash', type: 'varchar', length: 255 },
    role: { type: 'varchar', length: 16 },
    availability: { type: 'varchar', length: 255, nullable: true },
    disabledAt: { name: 'disabled_at', type: 'datetime', precision: 3, nullable: true },
  },
  uniques: [{ name: 'UQ_users_email', columns: ['email'] }],
  checks: [{ name: 'CHK_users_role', expression: "role IN ('student', 'trainer', 'admin')" }],
});

export class TypeOrmUserRepository extends UserRepository {
  constructor(private readonly dataSource: DataSource) { super(); }

  findByEmail(email: string): Promise<User | null> {
    return this.dataSource.getRepository(UserSchema).findOneBy({ email });
  }

  findById(id: number): Promise<User | null> {
    return this.dataSource.getRepository(UserSchema).findOneBy({ id });
  }

  findTrainers(): Promise<SavedUser[]> {
    return this.dataSource.getRepository(UserSchema).find({
      where: { role: 'trainer', disabledAt: IsNull() },
      order: { lastName: 'ASC', firstName: 'ASC', id: 'ASC' },
    }) as Promise<SavedUser[]>;
  }

  async findTrainerAccounts(activeSince: string, today: string): Promise<TrainerAccount[]> {
    type Counts = 'studentCount' | 'activeStudents' | 'expiredPrograms';
    const rows: (Omit<TrainerAccount, 'disabled' | Counts> & { disabledAt: Date | null } & Record<Counts, string | number>)[] = await this.dataSource.query(`
      SELECT u.id, u.first_name AS firstName, u.last_name AS lastName, u.email, u.availability,
             u.disabled_at AS disabledAt, COUNT(s.studentId) AS studentCount,
             COALESCE(SUM(s.lastWorkoutDate > ?), 0) AS activeStudents, COALESCE(SUM(s.activeProgramEnd < ?), 0) AS expiredPrograms
      FROM users u
      LEFT JOIN (
        SELECT a.trainer_id AS trainerId, a.student_id AS studentId,
               (SELECT MAX(w.workout_date) FROM workouts w WHERE w.student_id = a.student_id AND w.status = 'completed') AS lastWorkoutDate,
               (SELECT p.end_date FROM training_plans pl JOIN training_programs p ON p.plan_id = pl.id AND p.deleted_at IS NULL AND p.status = 'active'
                WHERE pl.student_id = a.student_id AND pl.deleted_at IS NULL LIMIT 1) AS activeProgramEnd
        FROM trainer_assignments a
      ) s ON s.trainerId = u.id
      WHERE u.role = 'trainer'
      GROUP BY u.id
      ORDER BY u.disabled_at IS NOT NULL, u.last_name, u.first_name, u.id
    `, [activeSince, today]);
    return rows.map(({ disabledAt, studentCount, activeStudents, expiredPrograms, ...trainer }) => ({
      ...trainer, disabled: disabledAt !== null,
      studentCount: Number(studentCount), activeStudents: Number(activeStudents), expiredPrograms: Number(expiredPrograms),
    }));
  }

  disableTrainer(id: number, now: Date): Promise<{ status: 'disabled'; endedAssignments: number } | { status: 'not-found' | 'already-disabled' }> {
    return this.dataSource.transaction(async (manager) => {
      // Bloquear la cuenta evita que acepte una solicitud mientras se la da de baja.
      const trainer = await manager.getRepository(UserSchema).findOne({ where: { id, role: 'trainer' }, lock: { mode: 'pessimistic_write' } });
      if (!trainer) return { status: 'not-found' as const };
      if (trainer.disabledAt) return { status: 'already-disabled' as const };
      await manager.getRepository(UserSchema).update({ id }, { disabledAt: now });
      const ended = await manager.query('DELETE FROM trainer_assignments WHERE trainer_id = ?', [id]);
      await manager.query("UPDATE trainer_requests SET status = 'cancelled' WHERE trainer_id = ? AND status = 'pending'", [id]);
      // Cerrar sus sesiones impide que siga operando con una sesión ya iniciada.
      await manager.query("DELETE FROM sessions WHERE JSON_UNQUOTE(JSON_EXTRACT(data, '$.userId')) = ?", [String(id)]);
      return { status: 'disabled' as const, endedAssignments: Number(ended.affectedRows ?? 0) };
    });
  }

  async save(user: User): Promise<SavedUser> {
    try {
      return await this.dataSource.getRepository(UserSchema).save(user) as SavedUser;
    } catch (error: unknown) {
      // UNIQUE resuelve también dos altas simultáneas con el mismo correo.
      if (error instanceof QueryFailedError &&
          error.driverError.code === 'ER_DUP_ENTRY' &&
          String(error.driverError.sqlMessage).includes('UQ_users_email')) {
        throw new EmailAlreadyRegisteredError();
      }
      throw error;
    }
  }
}
