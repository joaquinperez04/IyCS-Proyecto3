import type { MeasurementType as WorkoutMeasurementType } from '../../plans/domain/routine-exercise.js';

/** Serie realizada (`done`) de un entrenamiento cerrado, tal como la lee el repositorio. */
export interface ProgressSet {
  workoutId: number;
  workoutDate: string;
  startedAt: string;
  exerciseId: number;
  exerciseName: string;
  measurementType: WorkoutMeasurementType;
  repetitions: number | null;
  durationSeconds: number | null;
  weightKg: number | null;
}

/** Resultado de un ejercicio en un entrenamiento. */
export interface ExerciseSession {
  workoutId: number;
  workoutDate: string;
  sets: number;
  repetitions: number;
  /** Mayor peso levantado; null si ninguna serie llevó peso. */
  maxWeightKg: number | null;
  /** Mejor 1RM estimado entre las series con repeticiones y peso. */
  estimatedOneRepMaxKg: number | null;
  /** Suma de repeticiones × peso. */
  volumeKg: number;
  /** Mayor duración de una serie, para ejercicios por tiempo. */
  maxDurationSeconds: number | null;
}

/** US-017: evolución de un ejercicio, con sus marcas y un punto por entrenamiento. */
export interface ExerciseProgress {
  exerciseId: number;
  exerciseName: string;
  measurementType: WorkoutMeasurementType;
  bestWeightKg: number | null;
  bestEstimatedOneRepMaxKg: number | null;
  bestVolumeKg: number;
  bestDurationSeconds: number | null;
  sessions: ExerciseSession[];
}

const round = (value: number) => Math.round(value * 100) / 100;
const best = (values: (number | null)[]) => values.reduce<number | null>((max, value) => value !== null && (max === null || value > max) ? value : max, null);

/**
 * 1RM estimado con la fórmula de Epley: peso × (1 + repeticiones / 30). Con 1 repetición es el mismo peso
 * levantado. Sin peso o sin repeticiones no hay estimación.
 */
export function estimateOneRepMax(repetitions: number | null, weightKg: number | null): number | null {
  if (!repetitions || !weightKg || repetitions < 1 || weightKg <= 0) return null;
  return round(repetitions === 1 ? weightKg : weightKg * (1 + repetitions / 30));
}

/**
 * Agrupa las series realizadas por ejercicio del catálogo y, dentro de cada uno, por entrenamiento.
 * Los ejercicios se ordenan por nombre y los entrenamientos del más antiguo al más reciente. El nombre
 * y el tipo de medida son los del entrenamiento más reciente.
 */
export function buildProgress(sets: ProgressSet[]): ExerciseProgress[] {
  const ordered = [...sets].sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.workoutId - b.workoutId);
  const exercises = new Map<number, { latest: ProgressSet; sessions: Map<number, ExerciseSession> }>();
  for (const set of ordered) {
    const exercise = exercises.get(set.exerciseId) ?? { latest: set, sessions: new Map() };
    exercise.latest = set;
    const session = exercise.sessions.get(set.workoutId) ?? {
      workoutId: set.workoutId, workoutDate: set.workoutDate, sets: 0, repetitions: 0,
      maxWeightKg: null, estimatedOneRepMaxKg: null, volumeKg: 0, maxDurationSeconds: null,
    };
    session.sets += 1;
    session.repetitions += set.repetitions ?? 0;
    session.maxWeightKg = best([session.maxWeightKg, set.weightKg && set.weightKg > 0 ? set.weightKg : null]);
    session.estimatedOneRepMaxKg = best([session.estimatedOneRepMaxKg, estimateOneRepMax(set.repetitions, set.weightKg)]);
    session.volumeKg = round(session.volumeKg + (set.repetitions ?? 0) * (set.weightKg ?? 0));
    session.maxDurationSeconds = best([session.maxDurationSeconds, set.durationSeconds]);
    exercise.sessions.set(set.workoutId, session);
    exercises.set(set.exerciseId, exercise);
  }
  return [...exercises.entries()].map(([exerciseId, { latest, sessions }]) => {
    const list = [...sessions.values()];
    return {
      exerciseId, exerciseName: latest.exerciseName, measurementType: latest.measurementType,
      bestWeightKg: best(list.map((session) => session.maxWeightKg)),
      bestEstimatedOneRepMaxKg: best(list.map((session) => session.estimatedOneRepMaxKg)),
      bestVolumeKg: best(list.map((session) => session.volumeKg)) ?? 0,
      bestDurationSeconds: best(list.map((session) => session.maxDurationSeconds)),
      sessions: list,
    };
  }).sort((a, b) => a.exerciseName.localeCompare(b.exerciseName, 'es') || a.exerciseId - b.exerciseId);
}
