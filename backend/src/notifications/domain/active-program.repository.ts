import type { ActiveProgram } from './expiry-alert.js';

export abstract class ActiveProgramRepository {
  /** Programas activos (no eliminados, de planes vigentes) de los alumnos vinculados al entrenador. */
  abstract findForTrainer(trainerId: number): Promise<ActiveProgram[]>;
}
