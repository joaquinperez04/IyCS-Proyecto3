import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * US-015: entrenamientos con una copia de la planificación usada y los resultados reales por serie.
 * Cada CREATE TABLE IF NOT EXISTS es atómico en MySQL 8, así que la migración puede retomarse.
 */
export class CreateWorkouts1792800000015 implements MigrationInterface {
  transaction = false;

  async up(runner: QueryRunner): Promise<void> {
    // routine_id identifica la rutina de origen sin clave foránea: las rutinas se eliminan físicamente y
    // el entrenamiento debe conservarse. Las columnas generadas garantizan, incluso con solicitudes
    // concurrentes, un solo entrenamiento en curso por alumno y una sola rutina completada por día.
    await runner.query(`
      CREATE TABLE IF NOT EXISTS workouts (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        student_id INT UNSIGNED NOT NULL,
        program_id INT UNSIGNED NOT NULL,
        routine_id INT UNSIGNED NOT NULL,
        routine_name VARCHAR(200) NOT NULL,
        routine_description TEXT NULL,
        routine_position SMALLINT UNSIGNED NOT NULL,
        status VARCHAR(12) NOT NULL DEFAULT 'in_progress',
        workout_date DATE NOT NULL,
        started_at DATETIME(3) NOT NULL,
        ended_at DATETIME(3) NULL,
        comment TEXT NULL,
        in_progress_student_id INT UNSIGNED GENERATED ALWAYS AS (CASE WHEN status = 'in_progress' THEN student_id ELSE NULL END) STORED,
        completed_routine_id INT UNSIGNED GENERATED ALWAYS AS (CASE WHEN status = 'completed' THEN routine_id ELSE NULL END) STORED,
        PRIMARY KEY (id),
        UNIQUE KEY UQ_workout_in_progress_student (in_progress_student_id),
        UNIQUE KEY UQ_workout_completed_routine_day (completed_routine_id, workout_date),
        KEY IDX_workout_student_date (student_id, workout_date),
        KEY IDX_workout_program (program_id),
        CONSTRAINT FK_workout_student FOREIGN KEY (student_id) REFERENCES users(id),
        CONSTRAINT FK_workout_program FOREIGN KEY (program_id) REFERENCES training_programs(id),
        CONSTRAINT CK_workout_status CHECK (status IN ('in_progress', 'completed', 'abandoned')),
        CONSTRAINT CK_workout_end CHECK ((status = 'in_progress') = (ended_at IS NULL))
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    // Copia de cada ejercicio de la rutina con su prescripción. La clave foránea al catálogo es RESTRICT:
    // un ejercicio usado en entrenamientos no puede eliminarse (US-018).
    await runner.query(`
      CREATE TABLE IF NOT EXISTS workout_exercises (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        workout_id INT UNSIGNED NOT NULL,
        position SMALLINT UNSIGNED NOT NULL,
        routine_exercise_id INT UNSIGNED NULL,
        exercise_id INT UNSIGNED NOT NULL,
        exercise_name VARCHAR(300) NOT NULL,
        measurement_type VARCHAR(12) NOT NULL,
        set_count SMALLINT UNSIGNED NOT NULL,
        recommended_repetitions SMALLINT UNSIGNED NULL,
        recommended_duration_seconds SMALLINT UNSIGNED NULL,
        recommended_weight_kg DECIMAL(8,2) NULL,
        rest_seconds SMALLINT UNSIGNED NULL,
        recommended_rir SMALLINT UNSIGNED NULL,
        PRIMARY KEY (id),
        UNIQUE KEY UQ_workout_exercise_position (workout_id, position),
        KEY IDX_workout_exercise_catalog (exercise_id),
        CONSTRAINT FK_workout_exercise_workout FOREIGN KEY (workout_id) REFERENCES workouts(id),
        CONSTRAINT FK_workout_exercise_catalog FOREIGN KEY (exercise_id) REFERENCES exercises(id) ON DELETE RESTRICT,
        CONSTRAINT CK_workout_exercise_measurement CHECK (measurement_type IN ('repetitions', 'duration')),
        CONSTRAINT CK_workout_exercise_sets CHECK (set_count >= 1)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    // Una fila por serie: las prescritas se crean pendientes al iniciar; las adicionales tienen número mayor
    // que set_count. Solo una serie realizada lleva resultados, y por repeticiones o por duración.
    await runner.query(`
      CREATE TABLE IF NOT EXISTS workout_sets (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        workout_exercise_id INT UNSIGNED NOT NULL,
        set_number SMALLINT UNSIGNED NOT NULL,
        status VARCHAR(10) NOT NULL DEFAULT 'pending',
        repetitions SMALLINT UNSIGNED NULL,
        duration_seconds SMALLINT UNSIGNED NULL,
        weight_kg DECIMAL(8,2) NULL,
        PRIMARY KEY (id),
        UNIQUE KEY UQ_workout_set_number (workout_exercise_id, set_number),
        CONSTRAINT FK_workout_set_exercise FOREIGN KEY (workout_exercise_id) REFERENCES workout_exercises(id),
        CONSTRAINT CK_workout_set_status CHECK (status IN ('pending', 'done', 'not_done')),
        CONSTRAINT CK_workout_set_results CHECK (status = 'done' OR (repetitions IS NULL AND duration_seconds IS NULL AND weight_kg IS NULL)),
        CONSTRAINT CK_workout_set_measure CHECK (status <> 'done' OR ((repetitions IS NULL) <> (duration_seconds IS NULL)))
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
  }

  async down(): Promise<void> {
    throw new Error('La reversión borraría entrenamientos registrados; no se eliminan automáticamente.');
  }
}
