import type { DataSource } from 'typeorm';
import { ActiveProgramRepository } from '../domain/active-program.repository.js';
import type { ActiveProgram } from '../domain/expiry-alert.js';

export class TypeOrmActiveProgramRepository extends ActiveProgramRepository {
  constructor(private readonly db: DataSource) {
    super();
  }

  async findForTrainer(trainerId: number): Promise<ActiveProgram[]> {
    const rows: Record<string, unknown>[] = await this.db.query(`
      SELECT u.id AS studentId, u.first_name AS firstName, u.last_name AS lastName, pl.id AS planId, p.id AS programId,
             p.name AS programName, p.end_date AS endDate
      FROM trainer_assignments ta
      JOIN users u ON u.id = ta.student_id
      JOIN training_plans pl ON pl.student_id = ta.student_id AND pl.deleted_at IS NULL
      JOIN training_programs p ON p.plan_id = pl.id AND p.deleted_at IS NULL AND p.status = 'active'
      WHERE ta.trainer_id = ?
      ORDER BY p.end_date, p.id
    `, [trainerId]);
    return rows.map((row) => ({
      studentId: row.studentId as number, firstName: row.firstName as string, lastName: row.lastName as string,
      planId: row.planId as number, programId: row.programId as number, programName: row.programName as string, endDate: row.endDate as string,
    }));
  }
}
