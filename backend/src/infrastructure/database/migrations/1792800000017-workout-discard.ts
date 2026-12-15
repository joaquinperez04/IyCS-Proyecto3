import { QueryFailedError, type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * US-015: un entrenamiento se finaliza o se descarta; desaparece el estado abandonado.
 * - `workout_sets.recorded_at`: cuándo se registró cada serie; da la hora de fin del cierre automático.
 * - Los abandonados con series realizadas pasan a completados; el resto se borra como un descarte.
 * Cada paso comprueba su estado, así que la migración puede retomarse si se interrumpe.
 */
export class WorkoutDiscard1792800000017 implements MigrationInterface {
  transaction = false;

  async up(runner: QueryRunner): Promise<void> {
    const [column] = await runner.query(
      "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'workout_sets' AND COLUMN_NAME = 'recorded_at'",
    );
    if (!column) await runner.query('ALTER TABLE workout_sets ADD COLUMN recorded_at DATETIME(3) NULL');

    const abandoned: { id: number; done: string }[] = await runner.query(`
      SELECT w.id, (SELECT COUNT(*) FROM workout_exercises e JOIN workout_sets s ON s.workout_exercise_id = e.id
                    WHERE e.workout_id = w.id AND s.status = 'done') AS done
      FROM workouts w WHERE w.status = 'abandoned' ORDER BY w.id
    `);
    for (const workout of abandoned) {
      if (Number(workout.done) > 0) {
        try {
          await runner.query("UPDATE workouts SET status = 'completed' WHERE id = ?", [workout.id]);
          continue;
        } catch (error: unknown) {
          // Esa rutina ya tiene otro completado ese día: el abandonado se descarta.
          if (!(error instanceof QueryFailedError && error.driverError.code === 'ER_DUP_ENTRY')) throw error;
        }
      }
      await runner.query('DELETE s FROM workout_sets s JOIN workout_exercises e ON e.id = s.workout_exercise_id WHERE e.workout_id = ?', [workout.id]);
      await runner.query('DELETE FROM workout_exercises WHERE workout_id = ?', [workout.id]);
      await runner.query('DELETE FROM workouts WHERE id = ?', [workout.id]);
    }

    const [check] = await runner.query(
      "SELECT CHECK_CLAUSE AS clause FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = 'CK_workout_status'",
    );
    if (String(check?.clause ?? '').includes('abandoned')) {
      await runner.query("ALTER TABLE workouts DROP CHECK CK_workout_status, ADD CONSTRAINT CK_workout_status CHECK (status IN ('in_progress', 'completed'))");
    }
  }

  async down(): Promise<void> {
    throw new Error('La reversión no es automática: los entrenamientos descartados no se pueden recuperar.');
  }
}
