import type { DataSource } from 'typeorm';
import type { FollowUpStudent } from '../domain/follow-up.js';
import { FollowUpRepository } from '../domain/follow-up.repository.js';

export class TypeOrmFollowUpRepository extends FollowUpRepository {
  constructor(private readonly db: DataSource) {
    super();
  }

  async findForTrainer(trainerId: number, today: string): Promise<{ pendingRequests: number; students: FollowUpStudent[] }> {
    const [{ pending }] = await this.db.query("SELECT COUNT(*) AS pending FROM trainer_requests WHERE trainer_id = ? AND status = 'pending'", [trainerId]);
    // Los programas se activan al consultarlos: uno inactivo cuya fecha ya llegó cuenta como vigente.
    const rows: Record<string, unknown>[] = await this.db.query(`
      SELECT u.id AS studentId, u.first_name AS firstName, u.last_name AS lastName,
             (SELECT p.start_date FROM training_plans pl
                JOIN training_programs p ON p.plan_id = pl.id AND p.deleted_at IS NULL
              WHERE pl.student_id = u.id AND pl.deleted_at IS NULL
                AND (p.status = 'active' OR (p.status = 'inactive' AND p.start_date <= ?))
              ORDER BY p.status = 'active' DESC, p.start_date LIMIT 1) AS programStart,
             (SELECT MAX(w.workout_date) FROM workouts w WHERE w.student_id = u.id AND w.status = 'completed') AS lastWorkoutDate
      FROM trainer_assignments ta
      JOIN users u ON u.id = ta.student_id
      WHERE ta.trainer_id = ?
      ORDER BY u.last_name, u.first_name, u.id
    `, [today, trainerId]);
    return {
      pendingRequests: Number(pending),
      students: rows.map((row) => ({
        studentId: row.studentId as number, firstName: row.firstName as string, lastName: row.lastName as string,
        programStart: (row.programStart as string | null) ?? null, lastWorkoutDate: (row.lastWorkoutDate as string | null) ?? null,
      })),
    };
  }
}
