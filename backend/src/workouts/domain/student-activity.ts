import { daysBetween } from './attendance.js';

/** US-029: un alumno con su entrenador (si tiene) y su último entrenamiento finalizado. */
export interface StudentActivityRow {
  id: number;
  firstName: string;
  lastName: string;
  trainerName: string | null;
  lastWorkoutDate: string | null;
}

export const ACTIVE_DAYS = 7;
export const AT_RISK_DAYS = 14;

export interface AtRiskStudent {
  id: number;
  firstName: string;
  lastName: string;
  trainerName: string | null;
  lastWorkoutDate: string;
  daysWithoutTraining: number;
}

export interface StudentActivity {
  students: number;
  withTrainer: number;
  withoutTrainer: number;
  /** Entrenaron en los últimos 7 días. */
  active: number;
  /** Entrenaron alguna vez, pero no en los últimos 7 días. */
  inactive: number;
  neverTrained: number;
  /** 14 días o más sin entrenar, de más a menos días. */
  atRisk: AtRiskStudent[];
}

/** US-029: resumen de la actividad de los alumnos al día de hoy. */
export function buildStudentActivity(rows: StudentActivityRow[], today: string): StudentActivity {
  const trained = rows.filter((row): row is StudentActivityRow & { lastWorkoutDate: string } => row.lastWorkoutDate !== null)
    .map((row) => ({ ...row, daysWithoutTraining: daysBetween(row.lastWorkoutDate, today) }));
  const active = trained.filter((row) => row.daysWithoutTraining < ACTIVE_DAYS).length;
  return {
    students: rows.length,
    withTrainer: rows.filter((row) => row.trainerName !== null).length,
    withoutTrainer: rows.filter((row) => row.trainerName === null).length,
    active,
    inactive: trained.length - active,
    neverTrained: rows.length - trained.length,
    atRisk: trained.filter((row) => row.daysWithoutTraining >= AT_RISK_DAYS)
      .sort((a, b) => b.daysWithoutTraining - a.daysWithoutTraining || a.lastName.localeCompare(b.lastName))
      .map(({ id, firstName, lastName, trainerName, lastWorkoutDate, daysWithoutTraining }) => ({ id, firstName, lastName, trainerName, lastWorkoutDate, daysWithoutTraining })),
  };
}
