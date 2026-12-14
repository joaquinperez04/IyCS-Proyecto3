import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Orden secuencial de las rutinas (Día 1, Día 2…) y marca de rutina lista para entrenar.
 * Cada paso comprueba el esquema antes de actuar para que la migración pueda retomarse si se interrumpe.
 */
export class RoutineOrderReadiness1792800000012 implements MigrationInterface {
  transaction = false;

  async up(runner: QueryRunner): Promise<void> {
    const columns = async (): Promise<string[]> => (await runner.query(
      "SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'training_routines'",
    )).map((row: { name: string }) => row.name);
    const indexes = async (): Promise<string[]> => (await runner.query(
      "SELECT DISTINCT INDEX_NAME AS name FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'training_routines'",
    )).map((row: { name: string }) => row.name);
    const nullable = async (column: string): Promise<boolean> => (await runner.query(
      "SELECT IS_NULLABLE AS nullable FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'training_routines' AND COLUMN_NAME = ?", [column],
    ))[0]?.nullable === 'YES';

    // 1. Columnas nuevas; la posición empieza admitiendo nulos para completarla con los datos existentes.
    const existing = await columns();
    const additions = [
      ['position', 'ADD COLUMN position SMALLINT UNSIGNED NULL'],
      ['ready_at', 'ADD COLUMN ready_at DATETIME(3) NULL'],
    ].filter(([name]) => !existing.includes(name)).map(([, clause]) => clause);
    if (additions.length) await runner.query(`ALTER TABLE training_routines ${additions.join(', ')}`);

    // 2. Datos existentes, mientras no exista la unicidad final (último paso): al retomar se vuelven a calcular igual.
    if (!(await indexes()).includes('UQ_training_routine_position')) {
      // El orden de creación pasa a ser el día de cada rutina dentro de su programa.
      await runner.query(`
        UPDATE training_routines r JOIN (
          SELECT id, ROW_NUMBER() OVER (PARTITION BY program_id ORDER BY id) AS day FROM training_routines
        ) numbered ON numbered.id = r.id
        SET r.position = numbered.day
      `);
      // Las rutinas que ya tienen ejercicios quedan listas; las vacías, no.
      await runner.query(`
        UPDATE training_routines r SET r.ready_at = CURRENT_TIMESTAMP(3)
        WHERE r.ready_at IS NULL AND EXISTS (SELECT 1 FROM routine_exercises e WHERE e.routine_id = r.id)
      `);
    }

    // 3. Restricciones: posición obligatoria, positiva y única dentro del programa.
    if (await nullable('position')) await runner.query('ALTER TABLE training_routines MODIFY position SMALLINT UNSIGNED NOT NULL');
    const checks = (await runner.query(
      "SELECT CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'training_routines' AND CONSTRAINT_TYPE = 'CHECK'",
    )).map((row: { name: string }) => row.name);
    if (!checks.includes('CK_training_routine_position')) {
      await runner.query('ALTER TABLE training_routines ADD CONSTRAINT CK_training_routine_position CHECK (position > 0)');
    }
    // La clave foránea conserva un índice propio, para no depender de la unicidad compuesta.
    if (!(await indexes()).includes('IDX_training_routine_program')) {
      await runner.query('ALTER TABLE training_routines ADD INDEX IDX_training_routine_program (program_id)');
    }
    if (!(await indexes()).includes('UQ_training_routine_position')) {
      await runner.query('ALTER TABLE training_routines ADD CONSTRAINT UQ_training_routine_position UNIQUE (program_id, position)');
    }
  }

  async down(): Promise<void> {
    throw new Error('La reversión requiere conservar el orden y el estado de las rutinas; no se eliminan automáticamente.');
  }
}
