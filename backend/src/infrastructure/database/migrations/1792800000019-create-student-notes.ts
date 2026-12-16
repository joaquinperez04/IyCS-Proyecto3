import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * US-026: notas privadas del entrenador sobre un alumno. Pertenecen al par entrenador-alumno: se conservan
 * al desvincularse y vuelven a verse si el mismo par se vincula de nuevo.
 */
export class CreateStudentNotes1792800000019 implements MigrationInterface {
  transaction = false;

  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE IF NOT EXISTS student_notes (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        trainer_id INT UNSIGNED NOT NULL,
        student_id INT UNSIGNED NOT NULL,
        text TEXT NOT NULL,
        created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NULL,
        PRIMARY KEY (id),
        KEY IDX_student_note_owner (trainer_id, student_id),
        CONSTRAINT FK_student_note_trainer FOREIGN KEY (trainer_id) REFERENCES users(id),
        CONSTRAINT FK_student_note_student FOREIGN KEY (student_id) REFERENCES users(id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
  }

  async down(): Promise<void> {
    throw new Error('La reversión no es automática para no borrar las notas de los entrenadores.');
  }
}
