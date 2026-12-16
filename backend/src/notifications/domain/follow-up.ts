import { daysBetween } from './expiry-alert.js';

/** Días sin entrenar a partir de los cuales un alumno con programa activo se considera inactivo. */
export const INACTIVE_DAYS = 7;

/** Alumno vinculado al entrenador, con lo necesario para decidir sus avisos. */
export interface FollowUpStudent {
  studentId: number;
  firstName: string;
  lastName: string;
  /** Inicio del programa vigente (activo, o inactivo cuya fecha ya llegó); null si no tiene. */
  programStart: string | null;
  /** Fecha del último entrenamiento finalizado; null si nunca entrenó. */
  lastWorkoutDate: string | null;
}

export interface StudentRef {
  studentId: number;
  firstName: string;
  lastName: string;
}

export interface InactiveStudent extends StudentRef {
  lastWorkoutDate: string | null;
  /** Días sin entrenar: desde el último entrenamiento, o desde el inicio del programa si todavía no entrenó con él. */
  days: number;
}

/** US-024: avisos de seguimiento del entrenador. */
export interface FollowUp {
  pendingRequests: number;
  withoutProgram: StudentRef[];
  inactive: InactiveStudent[];
}

/**
 * Un alumno sin programa vigente recibe ese aviso. Con programa, es inactivo si pasaron INACTIVE_DAYS desde
 * su último entrenamiento o, si es posterior, desde el inicio del programa: un programa recién empezado no
 * cuenta como inactividad.
 */
export function buildFollowUp(pendingRequests: number, students: FollowUpStudent[], today: string): FollowUp {
  const ref = ({ studentId, firstName, lastName }: FollowUpStudent): StudentRef => ({ studentId, firstName, lastName });
  const inactive = students.flatMap((student): InactiveStudent[] => {
    if (student.programStart === null) return [];
    const since = student.lastWorkoutDate !== null && student.lastWorkoutDate > student.programStart ? student.lastWorkoutDate : student.programStart;
    const days = daysBetween(since, today);
    return days >= INACTIVE_DAYS ? [{ ...ref(student), lastWorkoutDate: student.lastWorkoutDate, days }] : [];
  });
  return {
    pendingRequests,
    withoutProgram: students.filter((student) => student.programStart === null).map(ref),
    inactive: inactive.sort((a, b) => b.days - a.days || a.studentId - b.studentId),
  };
}
