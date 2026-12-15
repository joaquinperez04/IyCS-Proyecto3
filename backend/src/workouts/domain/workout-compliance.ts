import type { MeasurementType } from '../../plans/domain/routine-exercise.js';
import type { WorkoutSetStatus, WorkoutStatus } from './workout.js';

/** Serie prescrita (`set_number <= set_count`) de un entrenamiento cerrado, con la prescripción común del ejercicio. */
export interface ComplianceSet {
  studentId: number;
  workoutId: number;
  workoutDate: string;
  routineName: string;
  workoutStatus: Exclude<WorkoutStatus, 'in_progress'>;
  exercisePosition: number;
  exerciseName: string;
  measurementType: MeasurementType;
  recommendedRepetitions: number | null;
  recommendedDurationSeconds: number | null;
  recommendedWeightKg: number | null;
  status: WorkoutSetStatus;
  repetitions: number | null;
  durationSeconds: number | null;
  weightKg: number | null;
}

export interface ExerciseCompliance {
  position: number;
  exerciseName: string;
  prescribedSets: number;
  /** Porcentaje entero de 0 a 100. */
  compliance: number;
}

export interface WorkoutCompliance {
  workoutId: number;
  workoutDate: string;
  routineName: string;
  status: Exclude<WorkoutStatus, 'in_progress'>;
  prescribedSets: number;
  compliance: number;
  exercises: ExerciseCompliance[];
}

export interface StudentCompliance {
  /** Promedio de todas las series prescritas del período; null sin entrenamientos. */
  compliance: number | null;
  workouts: WorkoutCompliance[];
}

/** El período se pide en días hasta hoy inclusive. */
export const COMPLIANCE_PERIODS = [7, 30, 90] as const;
export type CompliancePeriod = typeof COMPLIANCE_PERIODS[number];

export class InvalidCompliancePeriodError extends Error {
  constructor() { super(`Elegí un período de ${COMPLIANCE_PERIODS.join(', ')} días.`); }
}

export function parseCompliancePeriod(value: unknown): CompliancePeriod {
  if (value === undefined) return 30;
  const days = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!(COMPLIANCE_PERIODS as readonly number[]).includes(days)) throw new InvalidCompliancePeriodError();
  return days as CompliancePeriod;
}

const ratio = (actual: number | null, recommended: number | null) =>
  recommended === null || recommended <= 0 ? null : Math.min(1, Math.max(0, actual ?? 0) / recommended);

/**
 * Cumplimiento de una serie prescrita, de 0 a 1. Una serie no realizada (o que quedó pendiente) vale 0.
 * Una realizada vale la menor proporción alcanzada entre lo indicado: repeticiones o duración y, si hay
 * peso indicado, peso. Superar lo indicado no compensa otra serie: cada proporción tiene tope 1.
 */
export function setCompliance(set: Pick<ComplianceSet, 'measurementType' | 'recommendedRepetitions' | 'recommendedDurationSeconds' |
  'recommendedWeightKg' | 'status' | 'repetitions' | 'durationSeconds' | 'weightKg'>): number {
  if (set.status !== 'done') return 0;
  const amount = set.measurementType === 'duration'
    ? ratio(set.durationSeconds, set.recommendedDurationSeconds)
    : ratio(set.repetitions, set.recommendedRepetitions);
  const weight = ratio(set.weightKg, set.recommendedWeightKg);
  const parts = [amount, weight].filter((value): value is number => value !== null);
  return parts.length ? Math.min(...parts) : 1;
}

const percent = (values: number[]) => Math.round(values.reduce((sum, value) => sum + value, 0) / values.length * 100);

/**
 * Agrupa las series prescritas por entrenamiento (del más reciente al más antiguo) y por ejercicio.
 * El total promedia todas las series prescritas del período: cada serie pesa lo mismo.
 */
export function buildCompliance(sets: ComplianceSet[]): StudentCompliance {
  const workouts = new Map<number, { first: ComplianceSet; exercises: Map<number, { name: string; values: number[] }> }>();
  for (const set of sets) {
    const workout = workouts.get(set.workoutId) ?? { first: set, exercises: new Map() };
    const exercise = workout.exercises.get(set.exercisePosition) ?? { name: set.exerciseName, values: [] };
    exercise.values.push(setCompliance(set));
    workout.exercises.set(set.exercisePosition, exercise);
    workouts.set(set.workoutId, workout);
  }
  const list = [...workouts.values()].map(({ first, exercises }): WorkoutCompliance => {
    const entries = [...exercises.entries()].sort(([a], [b]) => a - b);
    const values = entries.flatMap(([, exercise]) => exercise.values);
    return {
      workoutId: first.workoutId, workoutDate: first.workoutDate, routineName: first.routineName, status: first.workoutStatus,
      prescribedSets: values.length, compliance: percent(values),
      exercises: entries.map(([position, exercise]) => ({
        position, exerciseName: exercise.name, prescribedSets: exercise.values.length, compliance: percent(exercise.values),
      })),
    };
  }).sort((a, b) => b.workoutDate.localeCompare(a.workoutDate) || b.workoutId - a.workoutId);
  const all = sets.map(setCompliance);
  return { compliance: all.length ? percent(all) : null, workouts: list };
}
