import type { MigrationInterface, QueryRunner } from 'typeorm';

/** US-015: comentario opcional del alumno sobre cada ejercicio del entrenamiento. */
export class WorkoutExerciseComment1792800000016 implements MigrationInterface {
  transaction = false;

  async up(runner: QueryRunner): Promise<void> {
    // Comprobar la columna permite retomar la migración si se interrumpe.
    const [column] = await runner.query(
      "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'workout_exercises' AND COLUMN_NAME = 'comment'",
    );
    if (!column) await runner.query('ALTER TABLE workout_exercises ADD COLUMN comment TEXT NULL');
  }

  async down(): Promise<void> {
    throw new Error('La reversión no es automática para no borrar los comentarios de los alumnos.');
  }
}
