import { apiBaseUrl } from '../api.ts';
import { isRecordWithKeys } from '../validation.ts';

/** `position` identifica la rutina como «Día N» dentro del programa; `ready` indica si puede ejecutarse. */
export interface TrainingRoutine { id: number; programId: number; name: string; description: string | null; position: number; ready: boolean; }
export interface TrainingRoutineInput { name: string; description?: string | null; }
export type TrainingRoutineFieldErrors = Partial<Record<'name' | 'description', string>>;

export class TrainingRoutineError extends Error {
  readonly status: number;
  constructor(message: string, status = 0) { super(message); this.status = status; }
}

export function routineDay(routine: Pick<TrainingRoutine, 'position'>): string {
  return 'Día ' + routine.position;
}

export function getTrainingRoutineFieldErrors(input: TrainingRoutineInput): TrainingRoutineFieldErrors {
  const errors: TrainingRoutineFieldErrors = {};
  if ([...input.name.trim()].length < 1 || [...input.name.trim()].length > 200) errors.name = 'Ingresá entre 1 y 200 caracteres.';
  if ([...(input.description?.trim() || '')].length > 5000) errors.description = 'Ingresá hasta 5000 caracteres.';
  return errors;
}

function isId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 4_294_967_295;
}

function isRoutine(value: unknown, programId: number): value is TrainingRoutine {
  return isRecordWithKeys(value, ['id', 'programId', 'name', 'description', 'position', 'ready']) &&
    isId(value.id) && value.programId === programId && typeof value.name === 'string' && (value.description === null || typeof value.description === 'string') &&
    typeof value.position === 'number' && Number.isInteger(value.position) && value.position >= 1 && value.position <= 65535 && typeof value.ready === 'boolean' &&
    Object.keys(getTrainingRoutineFieldErrors({ name: value.name, description: value.description })).length === 0;
}

export { isRoutine as isTrainingRoutine };

/** Los días de un programa son consecutivos desde 1, sin repetirse. */
export function hasSequentialDays(routines: TrainingRoutine[]): boolean {
  return routines.every((routine, index) => routine.position === index + 1);
}

function invalidResponse(): never { throw new TrainingRoutineError('No se pudo confirmar el resultado: la respuesta del servidor no es válida.'); }

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

async function request(path: string, method: Method, expected: number, signal: AbortSignal, body?: unknown): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}/users/students/${path}`, {
      credentials: 'include', method,
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
  } catch {
    throw new TrainingRoutineError(method === 'GET'
      ? 'No se pudieron consultar las rutinas. Revisá la conexión.'
      : 'No se pudo confirmar el resultado. Se volverá a consultar el listado; revisalo antes de intentar otra vez.');
  }
  if (!response.ok) {
    // En los conflictos, el servidor explica el motivo con un texto propio (rutina sin ejercicios o programa finalizado).
    const details: unknown = response.status === 409 ? await response.json().catch(() => null) : null;
    const serverMessage = typeof details === 'object' && details !== null && typeof (details as { message?: unknown }).message === 'string' &&
      ((details as { message: string }).message.length <= 300) ? (details as { message: string }).message : '';
    throw new TrainingRoutineError(
      response.status === 400 ? 'Revisá el nombre y la descripción de la rutina.' :
        response.status === 401 ? 'Tu sesión venció. Volvé a iniciar sesión.' :
          response.status === 403 ? 'No tenés permiso para acceder a las rutinas de este alumno.' :
            response.status === 404 ? 'El plan, el programa o la rutina ya no está disponible.' :
              response.status === 409 ? serverMessage || 'El programa está finalizado: sus rutinas son de solo lectura.' : 'No se pudo completar la operación con las rutinas. Intentá nuevamente.', response.status,
    );
  }
  if (response.status !== expected) invalidResponse();
  if (expected === 204) return null;
  return response.json().catch(() => invalidResponse());
}

function routinesPath(studentId: number, planId: number, programId: number): string {
  if (![studentId, planId, programId].every(isId)) throw new TrainingRoutineError('Seleccioná un alumno, un plan y un programa válidos.');
  return `${studentId}/plans/${planId}/programs/${programId}/routines`;
}

/** Las operaciones sobre una rutina concreta exigen su identificador: nunca caen sobre el listado. */
function routinePath(studentId: number, planId: number, programId: number, routineId: number): string {
  const path = routinesPath(studentId, planId, programId);
  if (!isId(routineId)) throw new TrainingRoutineError('Seleccioná una rutina válida.');
  return path + '/' + routineId;
}

function payload(input: TrainingRoutineInput) {
  return { name: input.name, description: input.description?.trim() || null };
}

export async function getTrainingRoutines(studentId: number, planId: number, programId: number, signal: AbortSignal): Promise<TrainingRoutine[]> {
  const body = await request(routinesPath(studentId, planId, programId), 'GET', 200, signal);
  if (!Array.isArray(body) || body.some((routine) => !isRoutine(routine, programId)) || !hasSequentialDays(body)) invalidResponse();
  return body as TrainingRoutine[];
}

export async function createTrainingRoutine(studentId: number, planId: number, programId: number, input: TrainingRoutineInput, signal: AbortSignal): Promise<TrainingRoutine> {
  const path = routinesPath(studentId, planId, programId);
  if (Object.keys(getTrainingRoutineFieldErrors(input)).length) throw new TrainingRoutineError('Revisá los datos de la rutina.');
  const body = await request(path, 'POST', 201, signal, payload(input));
  // Una rutina nueva todavía no está lista.
  if (!isRoutine(body, programId) || body.name !== input.name.trim() || body.description !== (input.description?.trim() || null) || body.ready) invalidResponse();
  return body;
}

export async function updateTrainingRoutine(studentId: number, planId: number, programId: number, routineId: number, input: TrainingRoutineInput, signal: AbortSignal): Promise<TrainingRoutine> {
  if (Object.keys(getTrainingRoutineFieldErrors(input)).length) throw new TrainingRoutineError('Revisá los datos de la rutina.');
  const body = await request(routinePath(studentId, planId, programId, routineId), 'PUT', 200, signal, payload(input));
  if (!isRoutine(body, programId) || body.id !== routineId || body.name !== input.name.trim() || body.description !== (input.description?.trim() || null)) invalidResponse();
  return body;
}

export async function markTrainingRoutineReady(studentId: number, planId: number, programId: number, routineId: number, signal: AbortSignal): Promise<TrainingRoutine> {
  const body = await request(routinePath(studentId, planId, programId, routineId) + '/ready', 'POST', 200, signal);
  if (!isRoutine(body, programId) || body.id !== routineId || !body.ready) invalidResponse();
  return body;
}

export async function deleteTrainingRoutine(studentId: number, planId: number, programId: number, routineId: number, signal: AbortSignal): Promise<void> {
  await request(routinePath(studentId, planId, programId, routineId), 'DELETE', 204, signal);
}
