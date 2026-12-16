import { apiBaseUrl } from '../api.ts';
import { isRecordWithKeys } from '../validation.ts';
import { formatDuration, formatRestTime, parseRestTime, type MeasurementType } from '../plans/routine-exercises.ts';

/** US-015: registro de la ejecución de una rutina. */
export type WorkoutStatus = 'in_progress' | 'completed';
export type WorkoutSetStatus = 'pending' | 'done' | 'not_done';

export interface WorkoutSet {
  id: number;
  setNumber: number;
  extra: boolean;
  status: WorkoutSetStatus;
  repetitions: number | null;
  durationSeconds: number | null;
  weightKg: number | null;
}

/** Copia de la prescripción tomada al iniciar el entrenamiento. */
export interface WorkoutExercise {
  id: number;
  position: number;
  exerciseId: number;
  exerciseName: string;
  /** Músculo principal y equipamiento del catálogo; pueden estar vacíos. */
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
  /** US-015: observación del alumno sobre este ejercicio. */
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
  workoutDate: string;
  startedAt: string;
  endedAt: string | null;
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
  doneSets: number;
  prescribedSets: number;
  extraSets: number;
  /** Ejercicios en los que se superó el PR. */
  personalRecords: number;
  /** US-008: comentarios del alumno (el general y los de cada ejercicio). */
  comments: number;
}

export interface WorkoutsToday {
  inProgress: Workout | null;
  completedRoutineIds: number[];
}

/** Resultado real de una serie realizada. */
export interface SetResult {
  repetitions: number | null;
  durationSeconds: number | null;
  weightKg: number | null;
}

export type SetResultErrors = Partial<Record<'amount' | 'weightKg', string>>;

export const workoutStatusLabel: Record<WorkoutStatus, string> = { in_progress: 'En curso', completed: 'Finalizado' };
export const setStatusLabel: Record<WorkoutSetStatus, string> = { pending: 'Pendiente', done: 'Realizada', not_done: 'No realizada' };
export const MAX_COMMENT_LENGTH = 2000;

export class WorkoutError extends Error {
  readonly status: number;
  readonly code: string | null;

  constructor(message: string, status = 0, code: string | null = null) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Mensajes propios para cada motivo de conflicto: nunca se muestra el texto del servidor. */
const conflictMessages: Record<string, string> = {
  'program-ended': 'Tu programa terminó. Vinculate con un entrenador para seguir entrenando.',
  'routine-not-ready': 'Tu entrenador todavía no dejó lista esta rutina.',
  'in-progress': 'Ya tenés un entrenamiento en curso. Retomalo o descartalo antes de empezar otro.',
  'completed-today': 'Ya completaste esta rutina hoy.',
  'not-in-progress': 'El entrenamiento ya terminó: es de solo lectura.',
  'not-extra': 'Solo se pueden quitar las series adicionales.',
  'nothing-done': 'Para finalizar registrá al menos una serie realizada; si no, descartá el entrenamiento.',
};

const isId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 4_294_967_295;
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 65535;
const isOptional = (value: unknown, check: (value: unknown) => boolean) => value === null || check(value);
const isWeight = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 999999.99 &&
  Math.round(value * 100) / 100 === value;
const isSmall = (value: unknown) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 65535;
const isDate = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isInstant = (value: unknown) => typeof value === 'string' && !Number.isNaN(Date.parse(value));

function isWorkoutSet(value: unknown, exercise: { measurementType: MeasurementType; setCount: number }): value is WorkoutSet {
  if (!isRecordWithKeys(value, ['id', 'setNumber', 'extra', 'status', 'repetitions', 'durationSeconds', 'weightKg']) ||
    !isId(value.id) || !isCount(value.setNumber) || value.extra !== value.setNumber > exercise.setCount) {
    return false;
  }

  if (value.status === 'done') {
    const amountOk = exercise.measurementType === 'repetitions'
      ? isCount(value.repetitions) && value.durationSeconds === null
      : isCount(value.durationSeconds) && value.repetitions === null;

    return amountOk && isOptional(value.weightKg, isWeight);
  }

  // Una serie pendiente o no realizada no tiene resultados; las adicionales siempre están realizadas.
  return (value.status === 'pending' || value.status === 'not_done') && !value.extra &&
    value.repetitions === null && value.durationSeconds === null && value.weightKg === null;
}

function isComment(value: unknown): boolean {
  return value === null || (typeof value === 'string' && value.trim() !== '' && [...value].length <= MAX_COMMENT_LENGTH);
}

function isWorkoutExercise(value: unknown, position: number): value is WorkoutExercise {
  if (!isRecordWithKeys(value, [
    'id', 'position', 'exerciseId', 'exerciseName', 'target', 'equipment', 'instructions', 'previousBestWeightKg', 'measurementType', 'setCount', 'recommendedRepetitions',
    'recommendedDurationSeconds', 'recommendedWeightKg', 'restSeconds', 'recommendedRir', 'comment', 'sets',
  ])) {
    return false;
  }

  const measurementType = value.measurementType;

  if (!isId(value.id) || value.position !== position || !isId(value.exerciseId) ||
    typeof value.exerciseName !== 'string' || value.exerciseName.trim() === '' || typeof value.target !== 'string' || typeof value.equipment !== 'string' || typeof value.instructions !== 'string' ||
    (measurementType !== 'repetitions' && measurementType !== 'duration') || !isCount(value.setCount) ||
    !isOptional(value.recommendedRepetitions, isCount) || !isOptional(value.recommendedDurationSeconds, isCount) ||
    !isOptional(value.recommendedWeightKg, isWeight) || !isOptional(value.restSeconds, isSmall) || !isOptional(value.recommendedRir, isSmall) ||
    !isOptional(value.previousBestWeightKg, isWeight) || !isComment(value.comment) || !Array.isArray(value.sets)) {
    return false;
  }

  const exercise = { measurementType: measurementType as MeasurementType, setCount: value.setCount };

  // Las series conservan su orden: 1..N, primero las prescritas y luego las adicionales.
  return value.sets.length >= value.setCount &&
    value.sets.every((set, index) => isWorkoutSet(set, exercise) && set.setNumber === index + 1);
}

export function isWorkout(value: unknown): value is Workout {
  if (!isRecordWithKeys(value, [
    'id', 'programId', 'routineId', 'routineName', 'routineDescription', 'routinePosition', 'status', 'workoutDate',
    'startedAt', 'endedAt', 'durationSeconds', 'comment', 'exercises',
  ])) {
    return false;
  }

  const inProgress = value.status === 'in_progress';

  return isId(value.id) && isId(value.programId) && isId(value.routineId) &&
    typeof value.routineName === 'string' && (value.routineDescription === null || typeof value.routineDescription === 'string') &&
    isCount(value.routinePosition) && (inProgress || value.status === 'completed') &&
    isDate(value.workoutDate) && isInstant(value.startedAt) &&
    // Mientras está en curso no tiene cierre ni duración; después, siempre los tiene.
    (inProgress
      ? value.endedAt === null && value.durationSeconds === null
      : isInstant(value.endedAt) && typeof value.durationSeconds === 'number' && Number.isSafeInteger(value.durationSeconds) && value.durationSeconds >= 0) &&
    isComment(value.comment) && Array.isArray(value.exercises) && value.exercises.length > 0 &&
    value.exercises.every((exercise, index) => isWorkoutExercise(exercise, index + 1)) &&
    // Al cerrar, ninguna serie queda pendiente.
    (inProgress || value.exercises.every(exercise => (exercise as WorkoutExercise).sets.every(set => set.status !== 'pending')));
}

const isTotal = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export function isWorkoutSummary(value: unknown): value is WorkoutSummary {
  return isRecordWithKeys(value, [
    'id', 'programId', 'routineId', 'routineName', 'routinePosition', 'status', 'workoutDate', 'startedAt', 'endedAt',
    'durationSeconds', 'doneSets', 'prescribedSets', 'extraSets', 'personalRecords', 'comments',
  ]) &&
    isId(value.id) && isId(value.programId) && isId(value.routineId) && typeof value.routineName === 'string' &&
    isCount(value.routinePosition) && value.status === 'completed' &&
    isDate(value.workoutDate) && isInstant(value.startedAt) && isInstant(value.endedAt) && isTotal(value.durationSeconds) &&
    isTotal(value.doneSets) && isTotal(value.prescribedSets) && isTotal(value.extraSets) && isTotal(value.personalRecords) && isTotal(value.comments) && value.doneSets <= value.prescribedSets;
}

function isWorkoutsToday(value: unknown): value is WorkoutsToday {
  return isRecordWithKeys(value, ['inProgress', 'completedRoutineIds']) &&
    (value.inProgress === null || (isWorkout(value.inProgress) && value.inProgress.status === 'in_progress')) &&
    Array.isArray(value.completedRoutineIds) && value.completedRoutineIds.every(isId);
}

export function invalid(): never {
  throw new WorkoutError('No se pudo confirmar el resultado: la respuesta del servidor no es válida.');
}

export async function request(path: string, signal: AbortSignal, method = 'GET', expectedStatus = 200, body?: unknown): Promise<unknown> {
  const writing = method !== 'GET';
  let response: Response;

  try {
    response = await fetch(apiBaseUrl + '/users/me/workouts' + path, {
      method,
      credentials: 'include',
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    // Lo confirmado antes queda guardado en el servidor: el alumno puede reintentar o retomar.
    throw new WorkoutError(writing
      ? 'No se pudo confirmar el guardado. Revisá la conexión e intentá de nuevo: lo ya registrado no se pierde.'
      : 'No se pudo consultar el entrenamiento. Revisá la conexión.');
  }

  if (!response.ok) {
    let message = 'No se pudo completar la operación. Intentá nuevamente.';
    let code: string | null = null;

    switch (response.status) {
      case 400:
        message = 'Revisá los datos ingresados.';
        break;
      case 401:
        message = 'Tu sesión venció. Volvé a iniciar sesión.';
        break;
      case 403:
        message = 'No tenés permiso para registrar entrenamientos.';
        break;
      case 404:
        message = 'El entrenamiento o la rutina ya no está disponible.';
        break;
      case 409: {
        const value: unknown = await response.json().catch(() => null);
        code = typeof value === 'object' && value !== null && typeof (value as { code?: unknown }).code === 'string' ? (value as { code: string }).code : null;
        message = (code && conflictMessages[code]) || 'El estado del entrenamiento cambió. Actualizá la pantalla.';
        break;
      }
    }

    throw new WorkoutError(message, response.status, code);
  }

  if (response.status !== expectedStatus) {
    invalid();
  }

  if (response.status === 204) {
    return null;
  }

  return response.json().catch(() => invalid());
}

async function workoutFrom(promise: Promise<unknown>, id?: number): Promise<Workout> {
  const value = await promise;

  if (!isWorkout(value) || (id !== undefined && value.id !== id)) {
    invalid();
  }

  return value;
}

function checkId(...ids: number[]) {
  if (!ids.every(isId)) {
    throw new WorkoutError('Seleccioná un entrenamiento válido.', 400);
  }
}

export async function getWorkoutsToday(signal: AbortSignal): Promise<WorkoutsToday> {
  const value = await request('/today', signal);

  if (!isWorkoutsToday(value)) {
    invalid();
  }

  return value;
}

/** US-016: entrenamientos cerrados propios, del más reciente al más antiguo. */
export async function getWorkoutHistory(signal: AbortSignal): Promise<WorkoutSummary[]> {
  const value = await request('/history', signal);

  if (!Array.isArray(value) || !value.every(isWorkoutSummary)) {
    invalid();
  }

  return value;
}

/** Fecha de calendario AAAA-MM-DD en formato local, sin depender de la zona horaria del navegador. */
export function formatWorkoutDate(value: string): string {
  return isDate(value) ? value.split('-').reverse().join('/') : '';
}

export async function getWorkout(id: number, signal: AbortSignal): Promise<Workout> {
  checkId(id);
  return workoutFrom(request('/' + id, signal), id);
}

export async function startWorkout(routineId: number, signal: AbortSignal): Promise<Workout> {
  checkId(routineId);
  const workout = await workoutFrom(request('', signal, 'POST', 201, { routineId }));

  if (workout.routineId !== routineId || workout.status !== 'in_progress') {
    invalid();
  }

  return workout;
}

/** Registra el resultado de una serie: realizada con sus valores, no realizada o de nuevo pendiente. */
export async function recordWorkoutSet(
  workoutId: number,
  setId: number,
  record: { status: 'done'; result: SetResult } | { status: 'pending' | 'not_done' },
  signal: AbortSignal,
): Promise<Workout> {
  checkId(workoutId, setId);
  const body = record.status === 'done' ? { status: 'done', ...record.result } : { status: record.status };
  return workoutFrom(request(`/${workoutId}/sets/${setId}`, signal, 'PUT', 200, body), workoutId);
}

export async function addExtraSet(workoutId: number, workoutExerciseId: number, result: SetResult, signal: AbortSignal): Promise<Workout> {
  checkId(workoutId, workoutExerciseId);
  return workoutFrom(request(`/${workoutId}/exercises/${workoutExerciseId}/sets`, signal, 'POST', 201, result), workoutId);
}

export async function removeExtraSet(workoutId: number, setId: number, signal: AbortSignal): Promise<Workout> {
  checkId(workoutId, setId);
  return workoutFrom(request(`/${workoutId}/sets/${setId}`, signal, 'DELETE'), workoutId);
}

export async function saveWorkoutComment(workoutId: number, comment: string, signal: AbortSignal): Promise<Workout> {
  checkId(workoutId);

  if ([...comment.trim()].length > MAX_COMMENT_LENGTH) {
    throw new WorkoutError(`Ingresá un comentario de hasta ${MAX_COMMENT_LENGTH} caracteres.`, 400);
  }

  return workoutFrom(request(`/${workoutId}/comment`, signal, 'PUT', 200, { comment: comment.trim() || null }), workoutId);
}

/** US-015: comentario sobre un ejercicio; vacío lo borra. */
export async function saveExerciseComment(workoutId: number, workoutExerciseId: number, comment: string, signal: AbortSignal): Promise<Workout> {
  checkId(workoutId, workoutExerciseId);

  if ([...comment.trim()].length > MAX_COMMENT_LENGTH) {
    throw new WorkoutError(`Ingresá un comentario de hasta ${MAX_COMMENT_LENGTH} caracteres.`, 400);
  }

  return workoutFrom(request(`/${workoutId}/exercises/${workoutExerciseId}/comment`, signal, 'PUT', 200, { comment: comment.trim() || null }), workoutId);
}

export async function completeWorkout(workoutId: number, signal: AbortSignal): Promise<Workout> {
  checkId(workoutId);
  const workout = await workoutFrom(request(`/${workoutId}/complete`, signal, 'POST', 200), workoutId);

  if (workout.status !== 'completed') {
    invalid();
  }

  return workout;
}

/** Descartar borra el entrenamiento: no queda nada registrado. */
export async function discardWorkout(workoutId: number, signal: AbortSignal): Promise<void> {
  checkId(workoutId);
  await request(`/${workoutId}`, signal, 'DELETE', 204);
}

/** Interpreta lo que el alumno escribió: repeticiones enteras o duración en minutos:segundos, y peso opcional. */
export function parseSetResult(measurementType: MeasurementType, amount: string, weight: string): { result: SetResult; errors: SetResultErrors } {
  const errors: SetResultErrors = {};
  const value = amount.trim();
  let repetitions: number | null = null;
  let durationSeconds: number | null = null;

  if (measurementType === 'repetitions') {
    repetitions = /^\d+$/.test(value) ? Number(value) : NaN;

    if (!isCount(repetitions)) {
      errors.amount = 'Ingresá las repeticiones realizadas: un entero mayor que cero.';
    }
  } else {
    durationSeconds = /^\d+$/.test(value) ? Number(value) : parseRestTime(value);

    if (!isCount(durationSeconds)) {
      errors.amount = 'Ingresá el tiempo realizado en minutos:segundos, por ejemplo 0:45.';
    }
  }

  const weightText = weight.trim().replace(',', '.');
  const weightKg = weightText === '' ? null : /^\d+(\.\d{1,2})?$/.test(weightText) ? Number(weightText) : NaN;

  if (weightKg !== null && !isWeight(weightKg)) {
    errors.weightKg = 'Ingresá un peso válido, con hasta dos decimales.';
  }

  return { result: { repetitions, durationSeconds, weightKg }, errors };
}

/**
 * Botones − y + de una serie: 2,5 kg de peso, 1 repetición o 5 segundos. Devuelve el texto como lo escribiría el
 * alumno, así el campo se puede seguir editando a mano.
 */
export function stepSetValue(measurementType: MeasurementType, field: 'amount' | 'weight', value: string, direction: 1 | -1): string {
  const text = value.trim();

  if (field === 'weight') {
    // Restar a un peso vacío lo deja vacío: el ejercicio puede no llevar peso.
    if (text === '' && direction < 0) {
      return '';
    }

    const current = Number(text.replace(',', '.'));
    const next = Math.max(0, Math.round(((Number.isFinite(current) ? current : 0) + direction * 2.5) * 100) / 100);

    return String(next).replace('.', ',');
  }

  if (measurementType === 'repetitions') {
    return String(Math.max(1, (/^\d+$/.test(text) ? Number(text) : 0) + direction));
  }

  const seconds = /^\d+$/.test(text) ? Number(text) : parseRestTime(text);

  return formatRestTime(Math.max(5, (Number.isFinite(seconds) ? seconds : 0) + direction * 5));
}

/** Valores iniciales de una serie: lo ya registrado o, si no, lo recomendado por el entrenador. */
export function setResultDraft(exercise: WorkoutExercise, set?: WorkoutSet): { amount: string; weight: string } {
  const weight = set?.status === 'done' ? set.weightKg : exercise.recommendedWeightKg;
  const amount = exercise.measurementType === 'repetitions'
    ? (set?.status === 'done' ? set.repetitions : exercise.recommendedRepetitions)
    : (set?.status === 'done' ? set.durationSeconds : exercise.recommendedDurationSeconds);

  return {
    amount: amount === null ? '' : exercise.measurementType === 'duration' ? formatRestTime(amount) : String(amount),
    weight: weight === null ? '' : String(weight).replace('.', ','),
  };
}

export function setResultSummary(exercise: Pick<WorkoutExercise, 'measurementType'>, set: WorkoutSet): string {
  if (set.status !== 'done') {
    return setStatusLabel[set.status];
  }

  const amount = exercise.measurementType === 'duration' ? formatDuration(set.durationSeconds ?? 0) : `${set.repetitions} rep.`;

  return amount + (set.weightKg === null ? '' : ` · ${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 }).format(set.weightKg)} kg`);
}

/** Avance sobre las series prescritas; las adicionales no cambian lo prescrito. */
export function workoutProgress(workout: Workout): { registered: number; prescribed: number; pending: number } {
  const prescribed = workout.exercises.flatMap(exercise => exercise.sets.filter(set => !set.extra));
  const pending = prescribed.filter(set => set.status === 'pending').length;

  return { registered: prescribed.length - pending, prescribed: prescribed.length, pending };
}

export interface WorkoutReport {
  minutes: number;
  /** Repeticiones × peso de las series realizadas con peso, incluidas las adicionales. */
  volumeKg: number;
  doneSets: number;
  totalSets: number;
  /** Por ejercicio, cada serie realizada como «60 kg × 8», y el nuevo PR si lo superó. */
  exercises: { id: number; name: string; sets: string[]; record: number | null }[];
}

/** PR: un peso mayor que el mayor de los entrenamientos finalizados anteriores. La primera vez no cuenta. */
export function isPersonalRecord(exercise: WorkoutExercise, weightKg: number | null): boolean {
  return exercise.previousBestWeightKg !== null && weightKg !== null && weightKg > exercise.previousBestWeightKg;
}

/** Reporte que se muestra al finalizar un entrenamiento. */
export function workoutReport(workout: Workout): WorkoutReport {
  const kg = (value: number) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 }).format(value) + ' kg';
  const sets = workout.exercises.flatMap(exercise => exercise.sets);
  const done = sets.filter(set => set.status === 'done');

  return {
    minutes: Math.round((workout.durationSeconds ?? 0) / 60),
    volumeKg: Math.round(done.reduce((total, set) => total + (set.repetitions ?? 0) * (set.weightKg ?? 0), 0) * 100) / 100,
    doneSets: done.length,
    totalSets: sets.length,
    exercises: workout.exercises.map(exercise => ({
      id: exercise.id,
      name: exercise.exerciseName,
      sets: exercise.sets.filter(set => set.status === 'done').map(set => {
        const amount = exercise.measurementType === 'duration' ? formatDuration(set.durationSeconds ?? 0) : String(set.repetitions);
        return set.weightKg === null ? amount + (exercise.measurementType === 'duration' ? '' : ' rep.') : `${kg(set.weightKg)} × ${amount}`;
      }),
      record: exercise.sets.reduce<number | null>((record, set) =>
        set.status === 'done' && isPersonalRecord(exercise, set.weightKg) && set.weightKg! > (record ?? 0) ? set.weightKg : record, null),
    })),
  };
}

export function formatElapsed(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, '0');

  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}
