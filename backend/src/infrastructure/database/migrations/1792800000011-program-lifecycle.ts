import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Varios programas por plan, con estado inactivo/activo/finalizado y eliminación lógica.
 * MySQL confirma cada DDL por separado: cada paso comprueba el esquema antes de actuar para que la
 * migración pueda retomarse si se interrumpe.
 */
export class ProgramLifecycle1792800000011 implements MigrationInterface {
  transaction = false;

  async up(runner: QueryRunner): Promise<void> {
    const indexes = async (): Promise<string[]> => (await runner.query(
      "SELECT DISTINCT INDEX_NAME AS name FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'training_programs'",
    )).map((row: { name: string }) => row.name);
    const columns = async (): Promise<string[]> => (await runner.query(
      "SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'training_programs'",
    )).map((row: { name: string }) => row.name);
    const checks = async (): Promise<string[]> => (await runner.query(
      "SELECT CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'training_programs' AND CONSTRAINT_TYPE = 'CHECK'",
    )).map((row: { name: string }) => row.name);

    // 1. La clave foránea necesita un índice propio antes de retirar la unicidad por plan.
    if (!(await indexes()).includes('IDX_training_program_plan')) await runner.query('ALTER TABLE training_programs ADD INDEX IDX_training_program_plan (plan_id)');
    if ((await indexes()).includes('UQ_training_program_plan')) await runner.query('ALTER TABLE training_programs DROP INDEX UQ_training_program_plan');

    // 2. Columnas del ciclo de vida.
    const existing = await columns();
    const additions = [
      ['status', "ADD COLUMN status VARCHAR(10) NOT NULL DEFAULT 'inactive'"],
      ['activated_at', 'ADD COLUMN activated_at DATETIME(3) NULL'],
      ['finished_at', 'ADD COLUMN finished_at DATETIME(3) NULL'],
      ['finished_on', 'ADD COLUMN finished_on DATE NULL'],
      ['deleted_at', 'ADD COLUMN deleted_at DATETIME(3) NULL'],
    ].filter(([name]) => !existing.includes(name)).map(([, clause]) => clause);
    if (additions.length) await runner.query(`ALTER TABLE training_programs ${additions.join(', ')}`);

    // 3. Datos existentes: hasta ahora un programa quedaba vigente al guardarlo, así que se considera activo.
    //    Corre solo antes de crear la restricción de activación: al retomar, no activa programas creados después.
    if (!(await checks()).includes('CK_training_program_activation')) {
      await runner.query("UPDATE training_programs SET status = 'active', activated_at = CURRENT_TIMESTAMP(3) WHERE activated_at IS NULL AND status = 'inactive' AND finished_on IS NULL");
    }
    //    Los programas de planes ya eliminados quedan eliminados con el plan, igual que con la regla nueva.
    await runner.query(`
      UPDATE training_programs p JOIN training_plans pl ON pl.id = p.plan_id
      SET p.deleted_at = pl.deleted_at
      WHERE pl.deleted_at IS NOT NULL AND p.deleted_at IS NULL
    `);

    // 4. Restricciones de estado coherentes con sus fechas.
    const present = await checks();
    if (!present.includes('CK_training_program_status')) {
      await runner.query("ALTER TABLE training_programs ADD CONSTRAINT CK_training_program_status CHECK (status IN ('inactive', 'active', 'finished'))");
    }
    if (!present.includes('CK_training_program_activation')) {
      await runner.query("ALTER TABLE training_programs ADD CONSTRAINT CK_training_program_activation CHECK ((status = 'inactive') = (activated_at IS NULL))");
    }
    if (!present.includes('CK_training_program_finish')) {
      await runner.query("ALTER TABLE training_programs ADD CONSTRAINT CK_training_program_finish CHECK ((status = 'finished') = (finished_on IS NOT NULL AND finished_at IS NOT NULL))");
    }

    // 5. Un solo programa activo no eliminado por plan; eliminar el activo libera la restricción.
    if (!(await columns()).includes('active_plan_id')) {
      await runner.query(`
        ALTER TABLE training_programs ADD COLUMN active_plan_id INT UNSIGNED GENERATED ALWAYS AS
          (CASE WHEN status = 'active' AND deleted_at IS NULL THEN plan_id ELSE NULL END) STORED
      `);
    }
    if (!(await indexes()).includes('UQ_active_training_program_plan')) {
      await runner.query('ALTER TABLE training_programs ADD CONSTRAINT UQ_active_training_program_plan UNIQUE (active_plan_id)');
    }
  }

  async down(): Promise<void> {
    throw new Error('La reversión requiere decidir qué programa conservar por plan; no se eliminan programas automáticamente.');
  }
}
