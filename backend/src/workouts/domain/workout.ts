import type { MeasurementType } from '../../plans/domain/routine-exercise.js';

/** US-015: un entrenamiento está en curso hasta que el alumno lo finaliza; si lo descarta, se borra. */
export type WorkoutStatus = 'in_progress' | 'completed';
/** Una serie sin registrar queda pendiente; al cerrar el entrenamiento pasa a no realizada. */
export type WorkoutSetStatus = 'pending' | 'done' | 'not_done';

export interface WorkoutSet {
  id: number;
  /** Orden dentro del ejercicio: 1..N. Las que superan la cantidad prescrita son adicionales. */
  setNumber: number;
  extra: boolean;
  status: WorkoutSetStatus;
  repetitions: number | null;
  durationSeconds: number | null;
  weightKg: number | null;
}

/** Copia de la prescripción tomada al iniciar: los cambios posteriores de la rutina no la alteran. */
export interface WorkoutExercise {
  id: number;
  position: number;
  exerciseId: number;
  exerciseName: string;
  /** Músculo principal y equipamiento, tomados del catálogo al consultar (pueden estar vacíos). */
  target: string;
  equipment: string;
  /** Cómo se hace, según el catálogo. */
  instructions: string;
  /** PR antes de este entrenamiento: mayor peso en los finalizados anteriores; null si no hay. */
  previousBestWeightKg: number | null;
  measurementType: MeasurementType;
  setCount: number;
  recommendedRepetitions: number | null;
  recommendedDurationSeconds: number | null;
  recommendedWeightKg: number | null;
  restSeconds: number | null;
  recommendedRir: number | null;
  /** US-015: observación opcional del alumno sobre este ejercicio. */
  comment: string | null;
  sets: WorkoutSet[];
}

export interface Workout {
  id: number;
  programId: number;
  routineId: number;
  routineName: string;
  routineDescription: string | null;
  routinePosition: number;
  status: WorkoutStatus;
  /** Día de calendario del gimnasio en que se inició. */
  workoutDate: string;
  startedAt: string;
  endedAt: string | null;
  /** Segundos entre el inicio y el cierre. */
  durationSeconds: number | null;
  comment: string | null;
  exercises: WorkoutExercise[];
}

/** US-016: entrenamiento cerrado, resumido para el historial. */
export interface WorkoutSummary {
  id: number;
  programId: number;
  routineId: number;
  routineName: string;
  routinePosition: number;
  status: Exclude<WorkoutStatus, 'in_progress'>;
  workoutDate: string;
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
  /** Series prescritas realizadas; las adicionales no se cuentan acá. */
  doneSets: number;
  prescribedSets: number;
  /** Series adicionales realizadas además de las prescritas. */
  extraSets: number;
  /** Ejercicios en los que se superó el PR. */
  personalRecords: number;
  /** US-008: comentarios del alumno, el general y los de cada ejercicio, para destacarlos. */
  comments: number;
}

/** Ejercicio de la rutina de origen, con lo necesario para copiar su prescripción. */
export interface WorkoutSourceExercise {
  routineExerciseId: number;
  exerciseId: number;
  exerciseName: string;
  measurementType: MeasurementType;
  setCount: number;
  recommendedRepetitions: number | null;
  recommendedDurationSeconds: number | null;
  recommendedWeightKg: number | null;
  restSeconds: number | null;
  recommendedRir: number | null;
}

export interface WorkoutSourceRoutine {
  programId: number;
  routineId: number;
  name: string;
  description: string | null;
  position: number;
  ready: boolean;
  exercises: WorkoutSourceExercise[];
}

export interface WorkoutSetRecord {
  status: WorkoutSetStatus;
  repetitions: number | null;
  durationSeconds: number | null;
  weightKg: number | null;
}

export type WorkoutSetInput = { status?: unknown; repetitions?: unknown; durationSeconds?: unknown; weightKg?: unknown };
export type WorkoutSetFieldErrors = Partial<Record<keyof WorkoutSetRecord, string>>;

export class WorkoutNotFoundError extends Error {
  constructor(message = 'El entrenamiento no está disponible.') { super(message); }
}

/** La rutina no pertenece al programa activo del alumno (o ya no existe). */
export class WorkoutRoutineNotFoundError extends Error {
  constructor() { super('La rutina no está disponible en tu programa activo.'); }
}

export class WorkoutSetNotFoundError extends Error {
  constructor() { super('La serie no está disponible.'); }
}

/** Motivos de conflicto; el frontend muestra su propio mensaje para cada uno. */
export type WorkoutConflictCode = 'program-ended' | 'routine-not-ready' | 'in-progress' | 'completed-today' | 'not-in-progress' | 'not-extra' | 'nothing-done';

const conflictMessages: Record<WorkoutConflictCode, string> = {
  'program-ended': 'Tu programa terminó. Vinculate con un entrenador para seguir entrenando.',
  'routine-not-ready': 'La rutina todavía no está lista para entrenar.',
  'in-progress': 'Ya tenés un entrenamiento en curso.',
  'completed-today': 'Ya completaste esta rutina hoy.',
  'not-in-progress': 'El entrenamiento ya no está en curso: es de solo lectura.',
  'not-extra': 'Solo se pueden quitar las series adicionales.',
  'nothing-done': 'Para finalizar registrá al menos una serie realizada; si no, descartá el entrenamiento.',
};

export class WorkoutConflictError extends Error {
  constructor(readonly code: WorkoutConflictCode) { super(conflictMessages[code]); }
}

export class InvalidWorkoutSetError extends Error {
  constructor(readonly fieldErrors: WorkoutSetFieldErrors) { super('Revisá los datos de la serie.'); }
}

export class InvalidWorkoutCommentError extends Error {
  constructor() { super('Ingresá un comentario de hasta 2000 caracteres.'); }
}

export const MAX_COMMENT_LENGTH = 2000;

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 65535;
const isWeight = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 999999.99 &&
  Math.round(value * 100) / 100 === value;

/**
 * Valida el resultado real de una serie según cómo se prescribió el ejercicio. Los valores reales pueden
 * diferir de la recomendación; solo se exige que correspondan al tipo de medida. Las series adicionales
 * existen porque se realizaron, así que siempre se registran como realizadas.
 */
export function validateSetRecord(measurementType: MeasurementType, input: WorkoutSetInput, extra: boolean): WorkoutSetRecord {
  const status = input.status ?? 'done';
  const repetitions = input.repetitions ?? null, durationSeconds = input.durationSeconds ?? null, weightKg = input.weightKg ?? null;
  const errors: WorkoutSetFieldErrors = {};
  if (status !== 'pending' && status !== 'done' && status !== 'not_done') errors.status = 'Indicá si la serie se realizó.';
  else if (extra && status !== 'done') errors.status = 'Una serie adicional se registra como realizada; si no la hiciste, quitala.';
  else if (status === 'done') {
    if (measurementType === 'repetitions') {
      if (!isCount(repetitions)) errors.repetitions = 'Ingresá las repeticiones realizadas: un entero mayor que cero.';
      if (durationSeconds !== null) errors.durationSeconds = 'Un ejercicio por repeticiones no lleva duración.';
    } else {
      if (!isCount(durationSeconds)) errors.durationSeconds = 'Ingresá el tiempo realizado, mayor que cero.';
      if (repetitions !== null) errors.repetitions = 'Un ejercicio por duración no lleva repeticiones.';
    }
    if (weightKg !== null && !isWeight(weightKg)) errors.weightKg = 'Ingresá un peso válido, con hasta dos decimales.';
  } else if (repetitions !== null || durationSeconds !== null || weightKg !== null) {
    // Una serie pendiente o no realizada no tiene resultados.
    errors.status = 'Solo una serie realizada lleva resultados.';
  }
  if (Object.keys(errors).length) throw new InvalidWorkoutSetError(errors);
  return {
    status: status as WorkoutSetStatus,
    repetitions: repetitions as number | null,
    durationSeconds: durationSeconds as number | null,
    weightKg: weightKg as number | null,
  };
}

/** Un comentario sin contenido se guarda como ausencia de valor. */
export function validateComment(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') throw new InvalidWorkoutCommentError();
  const comment = value.trim();
  if ([...comment].length > MAX_COMMENT_LENGTH) throw new InvalidWorkoutCommentError();
  return comment || null;
}

export function assertInProgress(workout: { status: WorkoutStatus }): void {
  if (workout.status !== 'in_progress') throw new WorkoutConflictError('not-in-progress');
}

/** Solo se puede entrenar una rutina lista; una rutina lista siempre tiene ejercicios. */
export function assertCanStart(source: WorkoutSourceRoutine): void {
  if (!source.ready || source.exercises.length === 0) throw new WorkoutConflictError('routine-not-ready');
}

export function durationSeconds(startedAt: Date, endedAt: Date | null): number | null {
  return endedAt === null ? null : Math.max(0, Math.floor((endedAt.getTime() - startedAt.getTime()) / 1000));
}
