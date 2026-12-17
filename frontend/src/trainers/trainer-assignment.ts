import { apiBaseUrl } from '../api.ts';

/** US-019: finalización de la vinculación entre alumno y entrenador. */
export class TrainerAssignmentError extends Error {
  readonly status: number;
  constructor(message: string, status = 0) { super(message); this.status = status; }
}

const isId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 4_294_967_295;

async function end(path: string, signal: AbortSignal): Promise<void> {
  let response: Response;

  try {
    response = await fetch(apiBaseUrl + '/users/trainer-assignments/' + path, {
      method: 'DELETE',
      credentials: 'include',
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
  } catch {
    throw new TrainerAssignmentError('No se pudo confirmar la operación. Actualizá el estado antes de reintentar.');
  }

  if (!response.ok) {
    throw new TrainerAssignmentError(
      response.status === 401 ? 'Tu sesión venció. Volvé a iniciar sesión.' :
        response.status === 403 ? 'No tenés permiso para realizar esta operación.' :
          response.status === 404 ? 'La vinculación ya no está vigente.' :
            'No se pudo finalizar la vinculación. Intentá nuevamente.',
      response.status,
    );
  }

  if (response.status !== 204) {
    throw new TrainerAssignmentError('No se pudo confirmar el resultado: la respuesta del servidor no es válida.');
  }
}

/** El alumno finaliza la vinculación con su entrenador. */
export function endOwnTrainerAssignment(signal: AbortSignal): Promise<void> {
  return end('current', signal);
}

/** El entrenador finaliza la vinculación con uno de sus alumnos. */
export async function endStudentAssignment(studentId: number, signal: AbortSignal): Promise<void> {
  if (!isId(studentId)) {
    throw new TrainerAssignmentError('Seleccioná un alumno válido.');
  }

  await end(String(studentId), signal);
}
