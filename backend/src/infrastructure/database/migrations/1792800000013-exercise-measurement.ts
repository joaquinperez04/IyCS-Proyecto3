import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Un ejercicio de rutina se prescribe por repeticiones o por duración, nunca por ambas.
 * Cada paso comprueba el esquema antes de actuar para que la migración pueda retomarse si se interrumpe.
 */
export class ExerciseMeasurement1792800000013 implements MigrationInterface {
  transaction = false;

  async up(runner: QueryRunner): Promise<void> {
    const columns = async (): Promise<Record<string, string>> => Object.fromEntries((await runner.query(
      "SELECT COLUMN_NAME AS name, IS_NULLABLE AS nullable FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'routine_exercises'",
    )).map((row: { name: string; nullable: string }) => [row.name, row.nullable]));

    // 1. Tipo de medida (las indicaciones existentes son por repeticiones) y duración prescrita en segundos.
    const existing = await columns();
    const additions = [
      ['measurement_type', "ADD COLUMN measurement_type VARCHAR(12) NOT NULL DEFAULT 'repetitions'"],
      ['recommended_duration_seconds', 'ADD COLUMN recommended_duration_seconds SMALLINT UNSIGNED NULL'],
    ].filter(([name]) => !(name in existing)).map(([, clause]) => clause);
    if (additions.length) await runner.query(`ALTER TABLE routine_exercises ${additions.join(', ')}`);

    // 2. Las repeticiones dejan de ser obligatorias: no corresponden a un ejercicio por duración.
    if ((await columns()).recommended_repetitions === 'NO') {
      await runner.query('ALTER TABLE routine_exercises MODIFY recommended_repetitions SMALLINT UNSIGNED NULL');
    }

    // 3. Coherencia entre el tipo y el valor prescrito.
    const checks = (await runner.query(
      "SELECT CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'routine_exercises' AND CONSTRAINT_TYPE = 'CHECK'",
    )).map((row: { name: string }) => row.name);
    if (!checks.includes('CK_routine_exercise_measurement')) {
      await runner.query(`
        ALTER TABLE routine_exercises ADD CONSTRAINT CK_routine_exercise_measurement CHECK (
          (measurement_type = 'repetitions' AND recommended_repetitions IS NOT NULL AND recommended_duration_seconds IS NULL) OR
          (measurement_type = 'duration' AND recommended_duration_seconds > 0 AND recommended_repetitions IS NULL)
        )
      `);
    }
  }

  async down(): Promise<void> {
    throw new Error('La reversión requiere convertir los ejercicios por duración; no se modifican automáticamente.');
  }
}
