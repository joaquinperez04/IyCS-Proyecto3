import type { PublicExercise } from './exercise.js';

/** Un ejercicio se prescribe por repeticiones o por duración (en segundos), nunca por ambas. */
export type MeasurementType = 'repetitions' | 'duration';

export interface RoutineExerciseInput {
  setCount: number;
  measurementType?: MeasurementType;
  recommendedRepetitions: number | null;
  recommendedDurationSeconds?: number | null;
  recommendedWeightKg: number | null;
  restSeconds: number | null;
  recommendedRir?: number | null;
}
export interface RoutineExercise extends RoutineExerciseInput {
  id: number; routineId: number; exerciseId: number;
  measurementType: MeasurementType; recommendedDurationSeconds: number | null; recommendedRir: number | null;
}
export interface RoutineExerciseDetails extends RoutineExercise { exercise: PublicExercise; }
export type RoutineExerciseFieldErrors = Partial<Record<keyof RoutineExerciseInput, string>>;
export class InvalidRoutineExerciseError extends Error {
  constructor(readonly fieldErrors: RoutineExerciseFieldErrors) { super('Revisá las indicaciones del ejercicio.'); }
}

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 65535;

/** Los límites corresponden al almacenamiento; todas las series comparten estas indicaciones. */
export function validateRoutineExercise(input: RoutineExerciseInput): RoutineExerciseInput {
  const { setCount, recommendedWeightKg, restSeconds, recommendedRir } = input;
  const measurementType = input.measurementType ?? 'repetitions';
  const recommendedRepetitions = input.recommendedRepetitions ?? null, recommendedDurationSeconds = input.recommendedDurationSeconds ?? null;
  const errors: RoutineExerciseFieldErrors = {};
  if (!Number.isInteger(setCount) || setCount < 1) errors.setCount = 'Ingresá una cantidad entera mayor que cero.';
  else if (setCount > 65535) errors.setCount = 'Revisá la cantidad de series.';
  if (measurementType === 'repetitions') {
    if (!isCount(recommendedRepetitions)) errors.recommendedRepetitions = 'Ingresá una cantidad de repeticiones entera mayor que cero.';
    if (recommendedDurationSeconds !== null) errors.recommendedDurationSeconds = 'Un ejercicio por repeticiones no lleva duración.';
  } else if (measurementType === 'duration') {
    if (!isCount(recommendedDurationSeconds)) errors.recommendedDurationSeconds = 'Ingresá una duración válida, mayor que cero.';
    if (recommendedRepetitions !== null) errors.recommendedRepetitions = 'Un ejercicio por duración no lleva repeticiones.';
  } else {
    errors.measurementType = 'Elegí repeticiones o duración.';
  }
  if (recommendedWeightKg !== null && (!Number.isFinite(recommendedWeightKg) || recommendedWeightKg < 0 || recommendedWeightKg > 999999.99 || Math.round(recommendedWeightKg * 100) / 100 !== recommendedWeightKg)) errors.recommendedWeightKg = 'Ingresá un peso válido, con hasta dos decimales.';
  if (restSeconds !== null && (!Number.isInteger(restSeconds) || restSeconds < 0 || restSeconds > 65535)) errors.restSeconds = 'Revisá el tiempo de descanso.';
  if (recommendedRir !== undefined && recommendedRir !== null && (!Number.isInteger(recommendedRir) || recommendedRir < 0 || recommendedRir > 65535)) errors.recommendedRir = 'Ingresá un RIR válido, entero y mayor o igual que cero.';
  if (Object.keys(errors).length) throw new InvalidRoutineExerciseError(errors);
  return {
    setCount, measurementType, recommendedRepetitions, recommendedDurationSeconds, recommendedWeightKg, restSeconds,
    ...(recommendedRir !== undefined ? { recommendedRir } : {}),
  };
}
