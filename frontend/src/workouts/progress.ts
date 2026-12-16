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

/** Métrica que se grafica en la evolución de un ejercicio. */
export type ProgressMetric = 'weight' | 'oneRepMax' | 'volume' | 'repetitions' | 'duration';

/** Métricas que tienen sentido para el ejercicio: por peso, por repeticiones sin peso o por tiempo. */
export function progressMetrics(entry: ExerciseProgress): { metric: ProgressMetric; label: string }[] {
  if (entry.measurementType === 'duration') return [{ metric: 'duration', label: 'Tiempo' }];
  if (entry.bestWeightKg === null) return [{ metric: 'repetitions', label: 'Repeticiones' }];
  return [{ metric: 'weight', label: 'Peso máximo' }, { metric: 'oneRepMax', label: '1RM estimado' }, { metric: 'volume', label: 'Volumen' }];
}

/** Un punto por entrenamiento con dato, del más antiguo al más reciente. */
export function progressPoints(entry: ExerciseProgress, metric: ProgressMetric): { workoutId: number; date: string; value: number }[] {
  const pick: Record<ProgressMetric, (session: ExerciseSession) => number | null> = {
    weight: session => session.maxWeightKg,
    oneRepMax: session => session.estimatedOneRepMaxKg,
    volume: session => session.volumeKg,
    repetitions: session => session.repetitions,
    duration: session => session.maxDurationSeconds,
  };
  return entry.sessions.flatMap(session => {
    const value = pick[metric](session);
    return value === null ? [] : [{ workoutId: session.workoutId, date: session.workoutDate, value }];
  });
}

export function formatMetric(metric: ProgressMetric, value: number): string {
  if (metric === 'duration') return formatDuration(value);
  if (metric === 'repetitions') return value + ' rep.';
  return formatKg(value);
}

/** Períodos de la gráfica, en meses; null es todo el historial. */
export const PROGRESS_RANGES = [
  { months: 1, label: 'Último mes' }, { months: 3, label: '3 meses' }, { months: 6, label: '6 meses' }, { months: 12, label: '1 año' }, { months: null, label: 'Todo' },
] as const;

/** Primer día incluido en el período, contando desde hoy (fechas «AAAA-MM-DD»); null si es todo el historial. */
export function rangeStart(months: number | null, today: string): string | null {
  if (months === null) return null;
  const [year, month, day] = today.split('-').map(Number);
  // Si el mes de destino es más corto (31/3 menos un mes), se usa su último día.
  const target = new Date(Date.UTC(year, month - 1 - months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return target.toISOString().slice(0, 10);
}

/** Marcas redondas del eje (pasos de 1, 2, 2,5 o 5 por potencia de 10) que cubren el rango. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(factor => factor * power).find(candidate => candidate >= raw)!;
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let index = 0; start + index * step <= end + step * 1e-9; index++) ticks.push(Math.round((start + index * step) * 1e6) / 1e6);
  return ticks;
}
