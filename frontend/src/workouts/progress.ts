import { isRecordWithKeys } from '../validation.ts';
import { formatDuration, type MeasurementType } from '../plans/routine-exercises.ts';
import { invalid, request } from './workouts.ts';

/** US-017: resultado de un ejercicio en un entrenamiento cerrado. */
export interface ExerciseSession {
  workoutId: number;
  workoutDate: string;
  sets: number;
  repetitions: number;
  maxWeightKg: number | null;
  estimatedOneRepMaxKg: number | null;
  volumeKg: number;
  maxDurationSeconds: number | null;
}

/** US-017: evolución de un ejercicio, con sus marcas y un punto por entrenamiento (del más antiguo al más reciente). */
export interface ExerciseProgress {
  exerciseId: number;
  exerciseName: string;
  measurementType: MeasurementType;
  bestWeightKg: number | null;
  bestEstimatedOneRepMaxKg: number | null;
  bestVolumeKg: number;
  bestDurationSeconds: number | null;
  sessions: ExerciseSession[];
}

const isId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
const isTotal = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isKg = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isOptional = (value: unknown, check: (value: unknown) => boolean) => value === null || check(value);
const isDate = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

function isExerciseSession(value: unknown): value is ExerciseSession {
  return isRecordWithKeys(value, ['workoutId', 'workoutDate', 'sets', 'repetitions', 'maxWeightKg', 'estimatedOneRepMaxKg', 'volumeKg', 'maxDurationSeconds']) &&
    isId(value.workoutId) && isDate(value.workoutDate) && isId(value.sets) && isTotal(value.repetitions) &&
    isOptional(value.maxWeightKg, isKg) && isOptional(value.estimatedOneRepMaxKg, isKg) && isKg(value.volumeKg) &&
    isOptional(value.maxDurationSeconds, isTotal);
}

export function isExerciseProgress(value: unknown): value is ExerciseProgress {
  return isRecordWithKeys(value, [
    'exerciseId', 'exerciseName', 'measurementType', 'bestWeightKg', 'bestEstimatedOneRepMaxKg', 'bestVolumeKg', 'bestDurationSeconds', 'sessions',
  ]) &&
    isId(value.exerciseId) && typeof value.exerciseName === 'string' &&
    (value.measurementType === 'repetitions' || value.measurementType === 'duration') &&
    isOptional(value.bestWeightKg, isKg) && isOptional(value.bestEstimatedOneRepMaxKg, isKg) && isKg(value.bestVolumeKg) &&
    isOptional(value.bestDurationSeconds, isTotal) &&
    Array.isArray(value.sessions) && value.sessions.length > 0 && value.sessions.every(isExerciseSession);
}

/** Valida la respuesta de progreso, propia o de un alumno vinculado (US-008). */
export function parseProgress(value: unknown): ExerciseProgress[] {
  if (!Array.isArray(value) || !value.every(isExerciseProgress)) {
    invalid();
  }

  return value;
}

/** US-017: progreso propio por ejercicio. */
export async function getWorkoutProgress(signal: AbortSignal): Promise<ExerciseProgress[]> {
  return parseProgress(await request('/progress', signal));
}

const kg = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });

export function formatKg(value: number | null): string {
  return value === null ? '—' : kg.format(value) + ' kg';
}

/** Marca principal del ejercicio: 1RM estimado si hay peso; si no, la mayor duración o el total de repeticiones. */
export function progressHeadline(entry: ExerciseProgress): string {
  if (entry.measurementType === 'duration') {
    return entry.bestDurationSeconds === null ? 'Sin marcas' : 'Mejor tiempo ' + formatDuration(entry.bestDurationSeconds);
  }

  if (entry.bestEstimatedOneRepMaxKg !== null) {
    return `1RM estimado ${formatKg(entry.bestEstimatedOneRepMaxKg)} · Peso máximo ${formatKg(entry.bestWeightKg)}`;
  }

  const repetitions = Math.max(...entry.sessions.map(session => session.repetitions));
  return `Mejor sesión ${repetitions} repeticiones`;
}

/**
 * Variación entre el primer y el último entrenamiento de la métrica principal (1RM estimado, duración
 * o repeticiones). Null con un solo entrenamiento o sin datos comparables.
 */
export function progressChange(entry: ExerciseProgress): { value: number; label: string } | null {
  const metric = (session: ExerciseSession) => entry.measurementType === 'duration'
    ? session.maxDurationSeconds
    : entry.bestEstimatedOneRepMaxKg !== null ? session.estimatedOneRepMaxKg : session.repetitions;
  const values = entry.sessions.map(metric).filter((value): value is number => value !== null);

  if (values.length < 2) {
    return null;
  }

  const value = Math.round((values[values.length - 1] - values[0]) * 100) / 100;
  const sign = value > 0 ? '+' : value < 0 ? '−' : '±';
  const amount = Math.abs(value);
  const text = entry.measurementType === 'duration'
    ? formatDuration(amount)
    : entry.bestEstimatedOneRepMaxKg !== null ? formatKg(amount) : `${amount} repeticiones`;

  return { value, label: `${sign}${text} desde el primer entrenamiento` };
}
