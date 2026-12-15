import { addDays } from '../../shared/clock.js';

/** Programa activo de un alumno vinculado al entrenador. */
export interface ActiveProgram {
  studentId: number;
  firstName: string;
  lastName: string;
  planId: number;
  programId: number;
  programName: string;
  endDate: string;
}

export type ExpiryAlertKind = 'expired' | 'expiring';

/** US-023: aviso al entrenador sobre el vencimiento de un programa activo. */
export interface ExpiryAlert {
  kind: ExpiryAlertKind;
  studentId: number;
  firstName: string;
  lastName: string;
  planId: number;
  programId: number;
  programName: string;
  endDate: string;
  /** Días que faltan para vencer (`expiring`, 0 = vence hoy) o que pasaron desde el vencimiento (`expired`). */
  days: number;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to + 'T00:00:00.000Z') - Date.parse(from + 'T00:00:00.000Z')) / 86_400_000);
}

/**
 * Patrón Strategy: cada regla decide por su cuenta si un programa merece un aviso. El caso de uso solo
 * conoce esta abstracción (inversión de dependencias); una regla nueva se agrega sin modificarlo
 * (abierto/cerrado).
 */
export abstract class ExpiryRule {
  abstract evaluate(program: ActiveProgram, today: string): ExpiryAlert | null;
}

const alert = (program: ActiveProgram, kind: ExpiryAlertKind, days: number): ExpiryAlert => ({ kind, ...program, days });

/** El programa ya venció y sigue activo: hay que renovarlo o finalizarlo (US-010). */
export class ExpiredProgramRule extends ExpiryRule {
  evaluate(program: ActiveProgram, today: string): ExpiryAlert | null {
    return program.endDate < today ? alert(program, 'expired', daysBetween(program.endDate, today)) : null;
  }
}

/** El programa vence dentro de los próximos `windowDays` días (hoy incluido). */
export class ExpiringSoonRule extends ExpiryRule {
  constructor(private readonly windowDays: number) {
    super();
  }

  evaluate(program: ActiveProgram, today: string): ExpiryAlert | null {
    return program.endDate >= today && program.endDate <= addDays(today, this.windowDays)
      ? alert(program, 'expiring', daysBetween(today, program.endDate))
      : null;
  }
}

/** Anticipación por defecto del aviso de próximo vencimiento. */
export const EXPIRING_SOON_DAYS = 7;
