import { apiBaseUrl } from '../api.ts';
import { isAssignedStudent, type AssignedStudent } from './assigned-students.ts';

/** US-020: cuentas de entrenadores administradas por el administrador. US-028: con su carga. */
export interface TrainerAccount {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  availability: string | null;
  disabled: boolean;
  studentCount: number;
  /** Alumnos que entrenaron en los últimos 7 días. */
  activeStudents: number;
  expiredPrograms: number;
}

/** US-028: ficha del entrenador para el administrador. */
export interface TrainerDetail extends TrainerAccount {
  pendingRequests: number;
  students: AssignedStudent[];
}

export class TrainerAccountError extends Error {
  readonly status: number;
  constructor(message: string, status = 0) { super(message); this.status = status; }
}

const isId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 4_294_967_295;

const text = (value: unknown, limit: number) =>
  typeof value === 'string' && [...value.trim()].length > 0 && [...value].length <= limit;

export function isTrainerAccount(value: unknown): value is TrainerAccount {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const account = value as Record<string, unknown>;
  const keys = ['id', 'firstName', 'lastName', 'email', 'availability', 'disabled', 'studentCount', 'activeStudents', 'expiredPrograms'];

  return Object.keys(account).length === keys.length && keys.every(key => Object.hasOwn(account, key)) &&
    isId(account.id) && text(account.firstName, 100) && text(account.lastName, 100) && text(account.email, 254) &&
    (account.availability === null || (typeof account.availability === 'string' && [...account.availability].length <= 255)) &&
    typeof account.disabled === 'boolean' &&
    isCount(account.studentCount) && isCount(account.activeStudents) && isCount(account.expiredPrograms) &&
    account.activeStudents <= account.studentCount && account.expiredPrograms <= account.studentCount;
}

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

function invalid(): never {
  throw new TrainerAccountError('No se pudo confirmar el resultado: la respuesta del servidor no es válida.');
}

async function request(path: string, method: 'GET' | 'POST', signal: AbortSignal): Promise<unknown> {
  let response: Response;

  try {
    response = await fetch(apiBaseUrl + '/users/trainer-accounts' + path, {
      method,
      credentials: 'include',
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
  } catch {
    throw new TrainerAccountError(method === 'GET'
      ? 'No se pudo consultar el listado. Revisá la conexión.'
      : 'No se pudo confirmar la baja. Actualizá el listado antes de reintentar.');
  }

  if (!response.ok) {
    throw new TrainerAccountError(
      response.status === 401 ? 'Tu sesión venció. Volvé a iniciar sesión.' :
        response.status === 403 ? 'No tenés permiso para gestionar entrenadores.' :
          response.status === 404 ? 'El entrenador ya no está disponible.' :
            response.status === 409 ? 'El entrenador ya fue dado de baja.' :
              'No se pudo completar la operación. Intentá nuevamente.',
      response.status,
    );
  }

  if (response.status !== 200) {
    invalid();
  }

  return response.json().catch(() => invalid());
}

export async function getTrainerAccounts(signal: AbortSignal): Promise<TrainerAccount[]> {
  const value = await request('', 'GET', signal);

  if (!Array.isArray(value) || !value.every(isTrainerAccount)) {
    invalid();
  }

  return value;
}

export async function getTrainerDetail(id: number, signal: AbortSignal): Promise<TrainerDetail> {
  if (!isId(id)) {
    throw new TrainerAccountError('Seleccioná un entrenador válido.', 404);
  }

  const value = await request(`/${id}`, 'GET', signal);

  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    invalid();
  }

  const { pendingRequests, students, ...account } = value as Record<string, unknown>;

  if (!isTrainerAccount(account) || account.id !== id || !isCount(pendingRequests) ||
    !Array.isArray(students) || !students.every(isAssignedStudent) || students.length !== account.studentCount) {
    invalid();
  }

  return { ...account, pendingRequests, students };
}

/** Da de baja al entrenador; devuelve cuántas vinculaciones se finalizaron. */
export async function disableTrainer(id: number, signal: AbortSignal): Promise<{ endedAssignments: number }> {
  if (!isId(id)) {
    throw new TrainerAccountError('Seleccioná un entrenador válido.');
  }

  const value = await request(`/${id}/disable`, 'POST', signal);

  if (typeof value !== 'object' || value === null || Array.isArray(value) || Object.keys(value).length !== 1) {
    invalid();
  }

  const ended = (value as Record<string, unknown>).endedAssignments;

  if (typeof ended !== 'number' || !Number.isSafeInteger(ended) || ended < 0) {
    invalid();
  }

  return { endedAssignments: ended };
}
