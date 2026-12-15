import { Clock } from '../../shared/clock.js';
import { ActiveProgramRepository } from '../domain/active-program.repository.js';
import type { ExpiryAlert, ExpiryRule } from '../domain/expiry-alert.js';

/** Token de inyección de la lista de reglas: el módulo decide qué estrategias se aplican. */
export const EXPIRY_RULES = Symbol('EXPIRY_RULES');

/**
 * US-023: avisos de vencimiento de programas para el entrenador. Se calculan al consultar con la fecha
 * del gimnasio, así siempre reflejan el estado actual sin tareas programadas ni tablas de avisos.
 */
export class ExpiryAlerts {
  constructor(
    private readonly programs: ActiveProgramRepository,
    private readonly rules: readonly ExpiryRule[],
    private readonly clock: Clock,
  ) {}

  /** Cada programa recibe a lo sumo un aviso: el de la primera regla que aplica. Primero los vencidos (más atrasados primero), luego los próximos. */
  async list(trainerId: number): Promise<ExpiryAlert[]> {
    const today = this.clock.today();
    const alerts = (await this.programs.findForTrainer(trainerId))
      .map((program) => this.rules.reduce<ExpiryAlert | null>((found, rule) => found ?? rule.evaluate(program, today), null))
      .filter((alert): alert is ExpiryAlert => alert !== null);
    return alerts.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'expired' ? -1 : 1) ||
      (a.kind === 'expired' ? b.days - a.days : a.days - b.days) || a.programId - b.programId);
  }
}
