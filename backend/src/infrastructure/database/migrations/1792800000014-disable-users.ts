import type { MigrationInterface, QueryRunner } from 'typeorm';

/** US-020: la baja de un entrenador deshabilita la cuenta sin borrar sus datos. */
export class DisableUsers1792800000014 implements MigrationInterface {
  transaction = false;

  async up(runner: QueryRunner): Promise<void> {
    // Comprobar la columna permite retomar la migración si se interrumpe.
    const [column] = await runner.query(
      "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'disabled_at'",
    );
    if (!column) await runner.query('ALTER TABLE users ADD COLUMN disabled_at DATETIME(3) NULL');
  }

  async down(): Promise<void> {
    throw new Error('La reversión no es automática para no rehabilitar cuentas dadas de baja.');
  }
}
