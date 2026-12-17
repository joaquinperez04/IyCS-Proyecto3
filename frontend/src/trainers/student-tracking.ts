import { apiBaseUrl } from '../api.ts';
import { isWorkout, isWorkoutSummary, type Workout, type WorkoutSummary } from '../workouts/workouts.ts';
import { isExerciseProgress, type ExerciseProgress } from '../workouts/progress.ts';

/** US-008: error de consulta del seguimiento, con el estado HTTP para distinguir el motivo. */
export class StudentTrackingError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.status = status;
  }
}

export const isId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 4294967295;

export function invalid(): never {
  throw new StudentTrackingError('No se pudo confirmar el resultado: la respuesta del servidor no es válida.');
}

/** Consulta de solo lectura del seguimiento de un alumno vinculado. Los mensajes son propios, nunca los del servidor. */
export async function trackingRequest(studentId: number, path: string, signal: AbortSignal): Promise<unknown> {
  if (!isId(studentId)) throw new StudentTrackingError('Seleccioná un alumno válido.');
  return getJson(`students/${studentId}/${path}`, signal);
}

export async function getJson(path: string, signal: AbortSignal): Promise<unknown> {
  let response: Response;

  try {
    response = await fetch(`${apiBaseUrl}/users/${path}`, {
      method: 'GET',
      credentials: 'include',
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
  } catch {
    throw new StudentTrackingError('No se pudo consultar el seguimiento del alumno. Revisá la conexión.');
  }

  if (!response.ok) {
    throw new StudentTrackingError(
      response.status === 401 ? 'Tu sesión venció. Volvé a iniciar sesión.' :
        response.status === 403 ? 'No tenés permiso para ver el seguimiento de este alumno. Puede que ya no esté vinculado.' :
          response.status === 404 ? 'El entrenamiento ya no está disponible.' : 'No se pudo consultar el seguimiento del alumno. Intentá nuevamente.',
      response.status,
    );
  }

  if (response.status !== 200) invalid();
  return response.json().catch(() => invalid());
}

/** Entrenamientos cerrados del alumno, del más reciente al más antiguo. */
export async function getStudentWorkouts(studentId: number, signal: AbortSignal): Promise<WorkoutSummary[]> {
  const value = await trackingRequest(studentId, 'workouts', signal);
  if (!Array.isArray(value) || !value.every(isWorkoutSummary)) invalid();
  return value;
}

/** Detalle de un entrenamiento cerrado del alumno. */
export async function getStudentWorkout(studentId: number, workoutId: number, signal: AbortSignal): Promise<Workout> {
  if (!isId(workoutId)) throw new StudentTrackingError('Seleccioná un entrenamiento válido.');
  const value = await trackingRequest(studentId, 'workouts/' + workoutId, signal);
  if (!isWorkout(value) || value.id !== workoutId || value.status === 'in_progress') invalid();
  return value;
}

/** Progreso del alumno por ejercicio. */
export async function getStudentProgress(studentId: number, signal: AbortSignal): Promise<ExerciseProgress[]> {
  const value = await trackingRequest(studentId, 'workouts/progress', signal);
  if (!Array.isArray(value) || !value.every(isExerciseProgress)) invalid();
  return value;
}
