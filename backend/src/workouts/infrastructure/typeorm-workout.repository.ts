import { DataSource, QueryFailedError, type EntityManager } from 'typeorm';
import type { MeasurementType } from '../../plans/domain/routine-exercise.js';
import {
  durationSeconds, WorkoutConflictError, WorkoutNotFoundError, type Workout, type WorkoutExercise, type WorkoutSet,
  type WorkoutSetStatus, type WorkoutSourceExercise, type WorkoutSourceRoutine, type WorkoutStatus, type WorkoutSummary,
} from '../domain/workout.js';
import type { ProgressSet } from '../domain/workout-progress.js';
import type { ComplianceSet } from '../domain/workout-compliance.js';
import type { StudentActivityRow } from '../domain/student-activity.js';
import { WorkoutRepository, type WorkoutStartTransaction, type WorkoutsToday, type WorkoutTransaction } from '../domain/workout.repository.js';

const decimal = (value: string | number | null) => value === null ? null : Number(value);
type Row = Record<string, unknown>;

function isDuplicate(error: unknown, index: string): boolean {
  return error instanceof QueryFailedError && error.driverError.code === 'ER_DUP_ENTRY' && String(error.driverError.sqlMessage).includes(index);
}

export class TypeOrmWorkoutRepository extends WorkoutRepository {
  constructor(private readonly db: DataSource) { super(); }

  async withStudent<T>(studentId: number, action: (transaction: WorkoutStartTransaction) => Promise<T>): Promise<T> {
    try {
      return await this.db.transaction(async (manager) => {
        // El mismo bloqueo que usan las solicitudes y la finalización de la vinculación: dos inicios
        // simultáneos del mismo alumno se ordenan y el segundo ve el entrenamiento en curso del primero.
        const [student] = await manager.query("SELECT id FROM users WHERE id = ? AND role = 'student' FOR UPDATE", [studentId]);
        if (!student) throw new WorkoutNotFoundError();
        return action({
          // FOR SHARE espera a una finalización de la vinculación o a una baja del entrenador en curso.
          hasTrainer: async () => (await manager.query('SELECT 1 FROM trainer_assignments WHERE student_id = ? FOR SHARE', [studentId])).length > 0,
          hasInProgress: async () => (await manager.query("SELECT 1 FROM workouts WHERE student_id = ? AND status = 'in_progress'", [studentId])).length > 0,
          activeRoutine: (routineId) => this.activeRoutine(manager, studentId, routineId),
          completedOn: async (routineId, date) => (await manager.query(
            "SELECT 1 FROM workouts WHERE student_id = ? AND routine_id = ? AND workout_date = ? AND status = 'completed'", [studentId, routineId, date])).length > 0,
          insert: (source, date, startedAt) => this.insert(manager, studentId, source, date, startedAt),
        });
      });
    } catch (error: unknown) {
      // Última garantía de MySQL ante solicitudes concurrentes.
      if (isDuplicate(error, 'UQ_workout_in_progress_student')) throw new WorkoutConflictError('in-progress');
      throw error;
    }
  }

  async withWorkout<T>(studentId: number, workoutId: number, action: (transaction: WorkoutTransaction) => Promise<T>): Promise<T> {
    try {
      return await this.db.transaction(async (manager) => {
        // Filtrar por alumno impide operar sobre entrenamientos ajenos sin revelar si existen.
        const [workout] = await manager.query('SELECT id, status FROM workouts WHERE id = ? AND student_id = ? FOR UPDATE', [workoutId, studentId]);
        if (!workout) throw new WorkoutNotFoundError();
        const findSet = async (setId: number) => {
          const [row] = await manager.query(`
            SELECT s.id, s.workout_exercise_id AS workoutExerciseId, s.set_number AS setNumber, (s.set_number > e.set_count) AS extra,
                   e.measurement_type AS measurementType
            FROM workout_sets s JOIN workout_exercises e ON e.id = s.workout_exercise_id
            WHERE s.id = ? AND e.workout_id = ?
          `, [setId, workoutId]);
          return row ? { ...row, extra: Number(row.extra) === 1 } : null;
        };
        return action({
          status: workout.status as WorkoutStatus,
          findSet,
          findExercise: async (id) => {
            const [row] = await manager.query('SELECT id, measurement_type AS measurementType FROM workout_exercises WHERE id = ? AND workout_id = ?', [id, workoutId]);
            return row ?? null;
          },
          updateSet: async (setId, record, recordedAt) => {
            await manager.query('UPDATE workout_sets SET status = ?, repetitions = ?, duration_seconds = ?, weight_kg = ?, recorded_at = ? WHERE id = ?',
              [record.status, record.repetitions, record.durationSeconds, record.weightKg, record.status === 'pending' ? null : recordedAt, setId]);
          },
          addSet: async (workoutExerciseId, record, recordedAt) => {
            const [{ last }] = await manager.query('SELECT COALESCE(MAX(set_number), 0) AS last FROM workout_sets WHERE workout_exercise_id = ?', [workoutExerciseId]);
            await manager.query(`INSERT INTO workout_sets (workout_exercise_id, set_number, status, repetitions, duration_seconds, weight_kg, recorded_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)`, [workoutExerciseId, Number(last) + 1, record.status, record.repetitions, record.durationSeconds, record.weightKg, recordedAt]);
          },
          removeSet: async (set) => {
            await manager.query('DELETE FROM workout_sets WHERE id = ?', [set.id]);
            // En orden ascendente para respetar la unicidad del número de serie dentro del ejercicio.
            await manager.query('UPDATE workout_sets SET set_number = set_number - 1 WHERE workout_exercise_id = ? AND set_number > ? ORDER BY set_number ASC',
              [set.workoutExerciseId, set.setNumber]);
          },
          setComment: async (comment) => { await manager.query('UPDATE workouts SET comment = ? WHERE id = ?', [comment, workoutId]); },
          setExerciseComment: async (workoutExerciseId, comment) => {
            await manager.query('UPDATE workout_exercises SET comment = ? WHERE id = ? AND workout_id = ?', [comment, workoutExerciseId, workoutId]);
          },
          hasDoneSets: async () => (await manager.query(
            "SELECT 1 FROM workout_exercises e JOIN workout_sets s ON s.workout_exercise_id = e.id WHERE e.workout_id = ? AND s.status = 'done' LIMIT 1",
            [workoutId])).length > 0,
          complete: (endedAt) => this.complete(manager, workoutId, endedAt),
          discard: () => this.discard(manager, workoutId),
        });
      });
    } catch (error: unknown) {
      if (isDuplicate(error, 'UQ_workout_completed_routine_day')) throw new WorkoutConflictError('completed-today');
      throw error;
    }
  }

  async find(studentId: number, workoutId: number): Promise<Workout | null> {
    const [row]: Row[] = await this.db.query(`
      SELECT id, program_id AS programId, routine_id AS routineId, routine_name AS routineName, routine_description AS routineDescription,
             routine_position AS routinePosition, status, workout_date AS workoutDate, started_at AS startedAt, ended_at AS endedAt, comment
      FROM workouts WHERE id = ? AND student_id = ?
    `, [workoutId, studentId]);
    if (!row) return null;
    const exercises: Row[] = await this.db.query(`
      SELECT e.id, e.position, e.exercise_id AS exerciseId, e.exercise_name AS exerciseName, x.target, x.equipment, x.instructions,
             e.measurement_type AS measurementType, e.set_count AS setCount,
             e.recommended_repetitions AS recommendedRepetitions, e.recommended_duration_seconds AS recommendedDurationSeconds,
             e.recommended_weight_kg AS recommendedWeightKg, e.rest_seconds AS restSeconds, e.recommended_rir AS recommendedRir, e.comment,
             -- PR antes de este entrenamiento: mismo orden cronológico que el progreso (inicio y, a igualdad, id).
             (SELECT MAX(s2.weight_kg) FROM workout_exercises e2
                JOIN workouts w2 ON w2.id = e2.workout_id JOIN workout_sets s2 ON s2.workout_exercise_id = e2.id
              WHERE e2.exercise_id = e.exercise_id AND w2.student_id = ? AND w2.status = 'completed' AND s2.status = 'done' AND s2.weight_kg > 0
                AND (w2.started_at < ? OR (w2.started_at = ? AND w2.id < ?))) AS previousBestWeightKg
      FROM workout_exercises e JOIN exercises x ON x.id = e.exercise_id WHERE e.workout_id = ? ORDER BY e.position
    `, [studentId, row.startedAt, row.startedAt, workoutId, workoutId]);
    const sets: Row[] = await this.db.query(`
      SELECT s.id, s.workout_exercise_id AS workoutExerciseId, s.set_number AS setNumber, s.status, s.repetitions,
             s.duration_seconds AS durationSeconds, s.weight_kg AS weightKg
      FROM workout_sets s JOIN workout_exercises e ON e.id = s.workout_exercise_id
      WHERE e.workout_id = ? ORDER BY s.workout_exercise_id, s.set_number
    `, [workoutId]);
    const startedAt = row.startedAt as Date, endedAt = row.endedAt as Date | null;
    return {
      id: row.id as number, programId: row.programId as number, routineId: row.routineId as number,
      routineName: row.routineName as string, routineDescription: row.routineDescription as string | null, routinePosition: row.routinePosition as number,
      status: row.status as WorkoutStatus, workoutDate: row.workoutDate as string,
      startedAt: startedAt.toISOString(), endedAt: endedAt ? endedAt.toISOString() : null, durationSeconds: durationSeconds(startedAt, endedAt),
      comment: row.comment as string | null,
      exercises: exercises.map((exercise): WorkoutExercise => ({
        id: exercise.id as number, position: exercise.position as number, exerciseId: exercise.exerciseId as number,
        exerciseName: exercise.exerciseName as string, target: (exercise.target as string | null) ?? '', equipment: (exercise.equipment as string | null) ?? '',
        instructions: (exercise.instructions as string | null) ?? '',
        previousBestWeightKg: decimal(exercise.previousBestWeightKg as string | null),
        measurementType: exercise.measurementType as MeasurementType,
        setCount: exercise.setCount as number, recommendedRepetitions: exercise.recommendedRepetitions as number | null,
        recommendedDurationSeconds: exercise.recommendedDurationSeconds as number | null,
        recommendedWeightKg: decimal(exercise.recommendedWeightKg as string | null), restSeconds: exercise.restSeconds as number | null,
        recommendedRir: exercise.recommendedRir as number | null,
        comment: exercise.comment as string | null,
        sets: sets.filter((set) => set.workoutExerciseId === exercise.id).map((set): WorkoutSet => ({
          id: set.id as number, setNumber: set.setNumber as number, extra: (set.setNumber as number) > (exercise.setCount as number),
          status: set.status as WorkoutSetStatus, repetitions: set.repetitions as number | null,
          durationSeconds: set.durationSeconds as number | null, weightKg: decimal(set.weightKg as string | null),
        })),
      })),
    };
  }

  async today(studentId: number, date: string): Promise<WorkoutsToday> {
    const [current] = await this.db.query("SELECT id FROM workouts WHERE student_id = ? AND status = 'in_progress'", [studentId]);
    const completed: { routineId: number }[] = await this.db.query(
      "SELECT DISTINCT routine_id AS routineId FROM workouts WHERE student_id = ? AND workout_date = ? AND status = 'completed' ORDER BY routine_id", [studentId, date]);
    return { inProgress: current ? await this.find(studentId, current.id) : null, completedRoutineIds: completed.map((row) => row.routineId) };
  }

  async history(studentId: number): Promise<Omit<WorkoutSummary, 'personalRecords'>[]> {
    // Las series se cuentan en una subconsulta agrupada para no multiplicar filas por ejercicio.
    const rows: Row[] = await this.db.query(`
      SELECT w.id, w.program_id AS programId, w.routine_id AS routineId, w.routine_name AS routineName,
             w.routine_position AS routinePosition, w.status, w.workout_date AS workoutDate, w.started_at AS startedAt, w.ended_at AS endedAt,
             COALESCE(c.doneSets, 0) AS doneSets, COALESCE(c.prescribedSets, 0) AS prescribedSets, COALESCE(c.extraSets, 0) AS extraSets,
             (w.comment IS NOT NULL) + (SELECT COUNT(*) FROM workout_exercises ce WHERE ce.workout_id = w.id AND ce.comment IS NOT NULL) AS comments
      FROM workouts w
      LEFT JOIN (
        SELECT e.workout_id,
               SUM(s.status = 'done' AND s.set_number <= e.set_count) AS doneSets,
               SUM(s.set_number <= e.set_count) AS prescribedSets,
               SUM(s.status = 'done' AND s.set_number > e.set_count) AS extraSets
        FROM workout_exercises e JOIN workout_sets s ON s.workout_exercise_id = e.id
        GROUP BY e.workout_id
      ) c ON c.workout_id = w.id
      WHERE w.student_id = ? AND w.status <> 'in_progress'
      ORDER BY w.started_at DESC, w.id DESC
    `, [studentId]);
    return rows.map((row) => {
      const startedAt = row.startedAt as Date, endedAt = row.endedAt as Date;
      return {
        id: row.id as number, programId: row.programId as number, routineId: row.routineId as number,
        routineName: row.routineName as string, routinePosition: row.routinePosition as number,
        status: row.status as WorkoutSummary['status'], workoutDate: row.workoutDate as string,
        startedAt: startedAt.toISOString(), endedAt: endedAt.toISOString(), durationSeconds: durationSeconds(startedAt, endedAt) ?? 0,
        doneSets: Number(row.doneSets), prescribedSets: Number(row.prescribedSets), extraSets: Number(row.extraSets),
        comments: Number(row.comments),
      };
    });
  }

  async progressSets(studentId: number): Promise<ProgressSet[]> {
    const rows: Row[] = await this.db.query(`
      SELECT w.id AS workoutId, w.workout_date AS workoutDate, w.started_at AS startedAt, e.exercise_id AS exerciseId,
             e.exercise_name AS exerciseName, e.measurement_type AS measurementType,
             s.repetitions, s.duration_seconds AS durationSeconds, s.weight_kg AS weightKg
      FROM workouts w
      JOIN workout_exercises e ON e.workout_id = w.id
      JOIN workout_sets s ON s.workout_exercise_id = e.id
      WHERE w.student_id = ? AND w.status <> 'in_progress' AND s.status = 'done'
      ORDER BY w.started_at, w.id, e.position, s.set_number
    `, [studentId]);
    return rows.map((row) => ({
      workoutId: row.workoutId as number, workoutDate: row.workoutDate as string, startedAt: (row.startedAt as Date).toISOString(),
      exerciseId: row.exerciseId as number, exerciseName: row.exerciseName as string, measurementType: row.measurementType as MeasurementType,
      repetitions: row.repetitions as number | null, durationSeconds: row.durationSeconds as number | null,
      weightKg: decimal(row.weightKg as string | null),
    }));
  }

  async complianceSets(studentIds: number[], from: string, to: string): Promise<ComplianceSet[]> {
    if (!studentIds.length) return [];
    // Solo las series prescritas: las adicionales no entran en el cumplimiento.
    const rows: Row[] = await this.db.query(`
      SELECT w.student_id AS studentId, w.id AS workoutId, w.workout_date AS workoutDate, w.routine_name AS routineName, w.status AS workoutStatus,
             e.position AS exercisePosition, e.exercise_name AS exerciseName, e.measurement_type AS measurementType,
             e.recommended_repetitions AS recommendedRepetitions, e.recommended_duration_seconds AS recommendedDurationSeconds,
             e.recommended_weight_kg AS recommendedWeightKg,
             s.status, s.repetitions, s.duration_seconds AS durationSeconds, s.weight_kg AS weightKg
      FROM workouts w
      JOIN workout_exercises e ON e.workout_id = w.id
      JOIN workout_sets s ON s.workout_exercise_id = e.id AND s.set_number <= e.set_count
      WHERE w.student_id IN (?) AND w.status <> 'in_progress' AND w.workout_date BETWEEN ? AND ?
      ORDER BY w.workout_date, w.id, e.position, s.set_number
    `, [studentIds, from, to]);
    return rows.map((row) => ({
      studentId: row.studentId as number, workoutId: row.workoutId as number, workoutDate: row.workoutDate as string,
      routineName: row.routineName as string, workoutStatus: row.workoutStatus as ComplianceSet['workoutStatus'],
      exercisePosition: row.exercisePosition as number, exerciseName: row.exerciseName as string, measurementType: row.measurementType as MeasurementType,
      recommendedRepetitions: row.recommendedRepetitions as number | null, recommendedDurationSeconds: row.recommendedDurationSeconds as number | null,
      recommendedWeightKg: decimal(row.recommendedWeightKg as string | null),
      status: row.status as WorkoutSetStatus, repetitions: row.repetitions as number | null, durationSeconds: row.durationSeconds as number | null,
      weightKg: decimal(row.weightKg as string | null),
    }));
  }

  async closeIdle(idleSince: Date): Promise<number> {
    // El índice único de la columna generada encuentra los entrenamientos en curso sin recorrer el resto.
    const candidates: Row[] = await this.db.query(`
      SELECT w.id FROM workouts w
      LEFT JOIN workout_exercises e ON e.workout_id = w.id
      LEFT JOIN workout_sets s ON s.workout_exercise_id = e.id
      WHERE w.in_progress_student_id IS NOT NULL
      GROUP BY w.id, w.started_at
      HAVING COALESCE(MAX(s.recorded_at), w.started_at) < ?
    `, [idleSince]);
    let closed = 0, failure: unknown = null;
    for (const { id } of candidates) {
      try {
        closed += await this.db.transaction(async (manager) => {
          // Bajo el bloqueo se vuelve a comprobar: el alumno pudo registrar o cerrar entretanto.
          const [workout] = await manager.query("SELECT started_at AS startedAt FROM workouts WHERE id = ? AND status = 'in_progress' FOR UPDATE", [id]);
          if (!workout) return 0;
          const [activity] = await manager.query(`
            SELECT MAX(s.recorded_at) AS lastRecorded, MAX(CASE WHEN s.status = 'done' THEN s.recorded_at END) AS lastDone, SUM(s.status = 'done') AS done
            FROM workout_exercises e JOIN workout_sets s ON s.workout_exercise_id = e.id WHERE e.workout_id = ?
          `, [id]);
          if ((activity.lastRecorded ?? workout.startedAt) >= idleSince) return 0;
          // La hora de fin es la de la última serie realizada; las registradas antes de guardar la hora usan el inicio.
          if (Number(activity.done) > 0) await this.complete(manager, id as number, activity.lastDone ?? workout.startedAt);
          else await this.discard(manager, id as number);
          return 1;
        });
      } catch (error: unknown) {
        // Un entrenamiento que falla no frena a los demás.
        failure ??= error;
      }
    }
    if (failure) throw failure;
    return closed;
  }

  async attendanceStarts(from: string, to: string): Promise<{ studentId: number; date: string; firstStartedAt: Date }[]> {
    // Solo cuentan los entrenamientos finalizados: uno descartado no queda registrado.
    // Solo alumnos: la asistencia de entrenadores sigue pendiente.
    const rows: Row[] = await this.db.query(`
      SELECT w.student_id AS studentId, w.workout_date AS date, MIN(w.started_at) AS firstStartedAt
      FROM workouts w JOIN users u ON u.id = w.student_id AND u.role = 'student'
      WHERE w.status = 'completed' AND w.workout_date BETWEEN ? AND ?
      GROUP BY w.student_id, w.workout_date
      ORDER BY w.workout_date, w.student_id
    `, [from, to]);
    return rows.map((row) => ({ studentId: row.studentId as number, date: row.date as string, firstStartedAt: row.firstStartedAt as Date }));
  }

  async studentActivity(): Promise<StudentActivityRow[]> {
    const rows: Row[] = await this.db.query(`
      SELECT u.id, u.first_name AS firstName, u.last_name AS lastName,
             CONCAT(t.first_name, ' ', t.last_name) AS trainerName,
             (SELECT MAX(w.workout_date) FROM workouts w WHERE w.student_id = u.id AND w.status = 'completed') AS lastWorkoutDate
      FROM users u
      LEFT JOIN trainer_assignments a ON a.student_id = u.id
      LEFT JOIN users t ON t.id = a.trainer_id
      WHERE u.role = 'student' AND u.disabled_at IS NULL
    `);
    return rows.map((row) => ({
      id: row.id as number, firstName: row.firstName as string, lastName: row.lastName as string,
      trainerName: (row.trainerName as string | null) ?? null, lastWorkoutDate: (row.lastWorkoutDate as string | null) ?? null,
    }));
  }

  async equipmentUses(from: string, to: string): Promise<{ equipment: string; date: string; usedAt: Date }[]> {
    // Una fila por ejercicio con al menos una serie hecha; series viejas sin hora toman el inicio del entrenamiento.
    const rows: Row[] = await this.db.query(`
      SELECT x.equipment, w.workout_date AS date, COALESCE(MIN(s.recorded_at), w.started_at) AS usedAt
      FROM workouts w
      JOIN users u ON u.id = w.student_id AND u.role = 'student'
      JOIN workout_exercises e ON e.workout_id = w.id
      JOIN workout_sets s ON s.workout_exercise_id = e.id AND s.status = 'done'
      JOIN exercises x ON x.id = e.exercise_id
      WHERE w.status = 'completed' AND w.workout_date BETWEEN ? AND ?
      GROUP BY e.id, x.equipment, w.workout_date, w.started_at
    `, [from, to]);
    return rows.map((row) => ({ equipment: row.equipment as string, date: row.date as string, usedAt: row.usedAt as Date }));
  }

  async completedVisits(from: string, to: string): Promise<{ studentId: number; date: string; startedAt: Date; endedAt: Date }[]> {
    const rows: Row[] = await this.db.query(`
      SELECT w.student_id AS studentId, w.workout_date AS date, w.started_at AS startedAt, w.ended_at AS endedAt
      FROM workouts w JOIN users u ON u.id = w.student_id AND u.role = 'student'
      WHERE w.status = 'completed' AND w.ended_at IS NOT NULL AND w.workout_date BETWEEN ? AND ?
    `, [from, to]);
    return rows.map((row) => ({ studentId: row.studentId as number, date: row.date as string, startedAt: row.startedAt as Date, endedAt: row.endedAt as Date }));
  }

  private async complete(manager: EntityManager, workoutId: number, endedAt: Date): Promise<void> {
    await manager.query(`
      UPDATE workout_sets s JOIN workout_exercises e ON e.id = s.workout_exercise_id
      SET s.status = 'not_done' WHERE e.workout_id = ? AND s.status = 'pending'
    `, [workoutId]);
    await manager.query("UPDATE workouts SET status = 'completed', ended_at = ? WHERE id = ?", [endedAt, workoutId]);
  }

  private async discard(manager: EntityManager, workoutId: number): Promise<void> {
    await manager.query('DELETE s FROM workout_sets s JOIN workout_exercises e ON e.id = s.workout_exercise_id WHERE e.workout_id = ?', [workoutId]);
    await manager.query('DELETE FROM workout_exercises WHERE workout_id = ?', [workoutId]);
    await manager.query('DELETE FROM workouts WHERE id = ?', [workoutId]);
  }

  /**
   * Lee la rutina en el programa activo del plan vigente con bloqueos compartidos, en el mismo orden que
   * la edición de la planificación (plan → programa → rutina → ejercicios). Así la copia no puede
   * mezclar un estado anterior y uno posterior a un cambio del entrenador.
   */
  private async activeRoutine(manager: EntityManager, studentId: number, routineId: number): Promise<WorkoutSourceRoutine | null> {
    const [plan] = await manager.query('SELECT id FROM training_plans WHERE student_id = ? AND deleted_at IS NULL FOR SHARE', [studentId]);
    if (!plan) return null;
    const [program] = await manager.query("SELECT id FROM training_programs WHERE plan_id = ? AND status = 'active' AND deleted_at IS NULL FOR SHARE", [plan.id]);
    if (!program) return null;
    const [routine] = await manager.query(
      'SELECT id, name, description, position, (ready_at IS NOT NULL) AS ready FROM training_routines WHERE id = ? AND program_id = ? FOR SHARE', [routineId, program.id]);
    if (!routine) return null;
    const exercises: Row[] = await manager.query(`
      SELECT e.id AS routineExerciseId, e.exercise_id AS exerciseId, x.name AS exerciseName, e.measurement_type AS measurementType,
             e.set_count AS setCount, e.recommended_repetitions AS recommendedRepetitions,
             e.recommended_duration_seconds AS recommendedDurationSeconds, e.recommended_weight_kg AS recommendedWeightKg,
             e.rest_seconds AS restSeconds, e.recommended_rir AS recommendedRir
      FROM routine_exercises e JOIN exercises x ON x.id = e.exercise_id
      WHERE e.routine_id = ? ORDER BY e.id FOR SHARE
    `, [routineId]);
    return {
      programId: program.id, routineId: routine.id, name: routine.name, description: routine.description, position: routine.position,
      ready: Number(routine.ready) === 1,
      exercises: exercises.map((entry) => ({ ...entry, recommendedWeightKg: decimal(entry.recommendedWeightKg as string | null) }) as WorkoutSourceExercise),
    };
  }

  private async insert(manager: EntityManager, studentId: number, source: WorkoutSourceRoutine, date: string, startedAt: Date): Promise<number> {
    const { insertId: workoutId }: { insertId: number } = await manager.query(`
      INSERT INTO workouts (student_id, program_id, routine_id, routine_name, routine_description, routine_position, status, workout_date, started_at)
      VALUES (?, ?, ?, ?, ?, ?, 'in_progress', ?, ?)
    `, [studentId, source.programId, source.routineId, source.name, source.description, source.position, date, startedAt]);
    for (const [index, entry] of source.exercises.entries()) {
      // La posición conserva el orden de la rutina (por id) aunque luego se quiten o agreguen ejercicios.
      const { insertId: exerciseId }: { insertId: number } = await manager.query(`
        INSERT INTO workout_exercises (workout_id, position, routine_exercise_id, exercise_id, exercise_name, measurement_type, set_count,
          recommended_repetitions, recommended_duration_seconds, recommended_weight_kg, rest_seconds, recommended_rir)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [workoutId, index + 1, entry.routineExerciseId, entry.exerciseId, entry.exerciseName, entry.measurementType, entry.setCount,
        entry.recommendedRepetitions, entry.recommendedDurationSeconds, entry.recommendedWeightKg, entry.restSeconds, entry.recommendedRir]);
      // Una fila pendiente por serie prescrita, en bloques para no superar el límite de parámetros.
      for (let first = 1; first <= entry.setCount; first += 1000) {
        const numbers = Array.from({ length: Math.min(1000, entry.setCount - first + 1) }, (_, offset) => first + offset);
        await manager.query(`INSERT INTO workout_sets (workout_exercise_id, set_number) VALUES ${numbers.map(() => '(?, ?)').join(', ')}`,
          numbers.flatMap((number) => [exerciseId, number]));
      }
    }
    return workoutId;
  }
}
