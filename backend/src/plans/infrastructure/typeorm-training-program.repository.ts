import { DataSource, EntitySchema, QueryFailedError, type EntityManager } from 'typeorm';
import type { TrainingProgram } from '../domain/training-program.js';
import { TrainingProgramStateError } from '../domain/training-program.js';
import {
  TrainingProgramRepository, type ProgramHistoryEntry, type ProgramRoutineDetails, type SavedTrainingProgram,
  type TrainingProgramTransaction,
} from '../domain/training-program.repository.js';
import { TrainingPlanNotFoundError } from '../domain/training-plan.js';
import { TrainingPlanSchema } from './typeorm-training-plan.repository.js';
import type { MeasurementType } from '../domain/routine-exercise.js';

type StoredTrainingProgram = TrainingProgram & { activatedAt?: Date | null; finishedAt?: Date | null; deletedAt?: Date | null };

export const TrainingProgramSchema = new EntitySchema<StoredTrainingProgram>({
  name: 'TrainingProgram', tableName: 'training_programs',
  // La migración protege con una columna generada que haya un solo programa activo no eliminado por plan.
  columns: {
    id: { type: 'int', unsigned: true, primary: true, generated: 'increment' },
    planId: { name: 'plan_id', type: 'int', unsigned: true },
    name: { type: 'varchar', length: 200 },
    startDate: { name: 'start_date', type: 'date' },
    endDate: { name: 'end_date', type: 'date' },
    status: { type: 'varchar', length: 10, default: 'inactive' },
    finishedOn: { name: 'finished_on', type: 'date', nullable: true },
    activatedAt: { name: 'activated_at', type: 'datetime', precision: 3, nullable: true, select: false },
    finishedAt: { name: 'finished_at', type: 'datetime', precision: 3, nullable: true, select: false },
    deletedAt: { name: 'deleted_at', type: 'datetime', precision: 3, nullable: true, deleteDate: true, select: false },
  },
});

function program({ id, planId, name, startDate, endDate, status, finishedOn }: StoredTrainingProgram): SavedTrainingProgram {
  return { id: id!, planId, name, startDate, endDate, status, finishedOn: finishedOn ?? null };
}

const decimal = (value: string | number | null) => value === null ? null : Number(value);

export class TypeOrmTrainingProgramRepository extends TrainingProgramRepository {
  constructor(private readonly dataSource: DataSource) { super(); }

  async withPlan<T>(planId: number, action: (transaction: TrainingProgramTransaction) => Promise<T>): Promise<T> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        // El mismo bloqueo ordena las operaciones de programas con la eliminación lógica del plan.
        const plan = await manager.getRepository(TrainingPlanSchema).findOne({ where: { id: planId }, lock: { mode: 'pessimistic_write' } });
        if (!plan) throw new TrainingPlanNotFoundError();
        const programs = manager.getRepository(TrainingProgramSchema);
        return action({
          programs: async () => (await programs.find({ where: { planId }, order: { startDate: 'ASC', id: 'ASC' } })).map(program),
          insert: async (input, activatedAt) => program(await programs.save({ ...input, activatedAt })),
          update: async (id, details) => { await programs.update({ id, planId }, details); },
          activate: async (id, at) => { await programs.update({ id, planId }, { status: 'active', activatedAt: at }); },
          finish: async (id, at, on) => { await programs.update({ id, planId }, { status: 'finished', finishedAt: at, finishedOn: on }); },
          remove: async (id, at) => { await programs.update({ id, planId }, { deletedAt: at }); },
          copyRoutines: (from, to) => this.copyRoutines(manager, from, to),
        });
      });
    } catch (error: unknown) {
      if (error instanceof QueryFailedError && error.driverError.code === 'ER_DUP_ENTRY') throw new TrainingProgramStateError('El plan ya tiene un programa activo.');
      throw error;
    }
  }

  async history(studentId: number): Promise<ProgramHistoryEntry[]> {
    // Solo los programas que alguna vez se usaron: finalizados o eliminados después de activarse.
    const rows: (Omit<ProgramHistoryEntry, 'deleted'> & { deleted: number | string })[] = await this.dataSource.query(`
      SELECT p.id, p.plan_id AS planId, p.name, p.start_date AS startDate, p.end_date AS endDate, p.status,
             p.finished_on AS finishedOn, pl.name AS planName, (p.deleted_at IS NOT NULL) AS deleted
      FROM training_programs p JOIN training_plans pl ON pl.id = p.plan_id
      WHERE pl.student_id = ? AND p.activated_at IS NOT NULL AND (p.status = 'finished' OR p.deleted_at IS NOT NULL)
      ORDER BY p.start_date DESC, p.id DESC
    `, [studentId]);
    return rows.map((row) => ({ ...row, finishedOn: row.finishedOn ?? null, deleted: Number(row.deleted) === 1 }));
  }

  async historyRoutines(programId: number): Promise<ProgramRoutineDetails[]> {
    const rows: (Omit<ProgramRoutineDetails, 'exercises' | 'ready'> & { ready: number | string })[] = await this.dataSource.query(
      'SELECT id, program_id AS programId, name, description, position, (ready_at IS NOT NULL) AS ready FROM training_routines WHERE program_id = ? ORDER BY position', [programId]);
    if (!rows.length) return [];
    const routines = rows.map((row) => ({ ...row, ready: Number(row.ready) === 1 }));
    const entries: Record<string, unknown>[] = await this.dataSource.query(`
      SELECT e.id, e.routine_id AS routineId, e.exercise_id AS exerciseId, e.set_count AS setCount, e.measurement_type AS measurementType,
             e.recommended_repetitions AS recommendedRepetitions, e.recommended_duration_seconds AS recommendedDurationSeconds,
             e.recommended_weight_kg AS recommendedWeightKg,
             e.rest_seconds AS restSeconds, e.recommended_rir AS recommendedRir,
             x.name, x.body_part AS bodyPart, x.equipment, x.target, x.instructions
      FROM routine_exercises e JOIN exercises x ON x.id = e.exercise_id
      WHERE e.routine_id IN (?) ORDER BY e.id
    `, [routines.map((routine) => routine.id)]);
    return routines.map((routine) => ({
      ...routine,
      exercises: entries.filter((entry) => entry.routineId === routine.id).map((entry) => ({
        id: entry.id as number, routineId: entry.routineId as number, exerciseId: entry.exerciseId as number,
        setCount: entry.setCount as number, measurementType: entry.measurementType as MeasurementType,
        recommendedRepetitions: entry.recommendedRepetitions as number | null, recommendedDurationSeconds: entry.recommendedDurationSeconds as number | null,
        recommendedWeightKg: decimal(entry.recommendedWeightKg as string | null), restSeconds: entry.restSeconds as number | null,
        recommendedRir: entry.recommendedRir as number | null,
        exercise: {
          id: entry.exerciseId as number, name: entry.name as string, bodyPart: entry.bodyPart as string,
          equipment: entry.equipment as string, target: entry.target as string, instructions: entry.instructions as string,
        },
      })),
    }));
  }

  /**
   * Copia las rutinas con su día, con sus ejercicios en su orden y todas las recomendaciones.
   * Las copias con ejercicios quedan listas; las vacías quedan sin preparar y se informan.
   */
  private async copyRoutines(manager: EntityManager, from: number, to: number): Promise<{ withoutExercises: string[] }> {
    const routines: { id: number; name: string; description: string | null; position: number }[] = await manager.query(
      'SELECT id, name, description, position FROM training_routines WHERE program_id = ? ORDER BY position', [from]);
    const withoutExercises: string[] = [];
    for (const routine of routines) {
      const inserted: { insertId: number } = await manager.query(
        'INSERT INTO training_routines (program_id, name, description, position) VALUES (?, ?, ?, ?)', [to, routine.name, routine.description, routine.position]);
      const copied: { affectedRows: number } = await manager.query(`
        INSERT INTO routine_exercises (routine_id, exercise_id, set_count, measurement_type, recommended_repetitions, recommended_duration_seconds, recommended_weight_kg, rest_seconds, recommended_rir)
        SELECT ?, exercise_id, set_count, measurement_type, recommended_repetitions, recommended_duration_seconds, recommended_weight_kg, rest_seconds, recommended_rir
        FROM routine_exercises WHERE routine_id = ? ORDER BY id
      `, [inserted.insertId, routine.id]);
      if (copied.affectedRows) await manager.query('UPDATE training_routines SET ready_at = CURRENT_TIMESTAMP(3) WHERE id = ?', [inserted.insertId]);
      else withoutExercises.push(routine.name);
    }
    return { withoutExercises };
  }
}
