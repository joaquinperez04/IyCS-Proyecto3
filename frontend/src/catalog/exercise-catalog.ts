import { apiBaseUrl } from '../api.ts';
import { isExercise, type Exercise } from '../plans/routine-exercises.ts';

/** Información general del ejercicio que mantiene el administrador. */
export type ExerciseInput = Omit<Exercise, 'id'>;
export type ExerciseFieldErrors = Partial<Record<keyof ExerciseInput, string>>;

export const exerciseFields: readonly { name: keyof ExerciseInput; label: string; limit: number }[] = [
  { name: 'name', label: 'Nombre', limit: 300 },
  { name: 'bodyPart', label: 'Grupo muscular', limit: 100 },
  { name: 'target', label: 'Músculo objetivo', limit: 100 },
  { name: 'equipment', label: 'Equipamiento', limit: 100 },
  { name: 'instructions', label: 'Descripción', limit: 5000 },
];

export const emptyExercise: ExerciseInput = { name: '', bodyPart: '', equipment: '', target: '', instructions: '' };

export class CatalogError extends Error {
  readonly status: number;
  readonly fieldErrors: ExerciseFieldErrors;
  readonly uncertain: boolean;

  constructor(message: string, status = 0, fieldErrors: ExerciseFieldErrors = {}, uncertain = false) {
    super(message);
    this.status = status;
    this.fieldErrors = fieldErrors;
    this.uncertain = uncertain;
  }
}

export function getExerciseFieldErrors(input: ExerciseInput): ExerciseFieldErrors {
  const errors: ExerciseFieldErrors = {};

  for (const { name, limit } of exerciseFields) {
    const value = input[name].trim();

    if (!value) {
      errors[name] = 'Completá este campo.';
    } else if ([...value].length > limit) {
      errors[name] = `Ingresá hasta ${limit} caracteres.`;
    }
  }

  return errors;
}

const isId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 4_294_967_295;

function readFieldErrors(value: unknown): ExerciseFieldErrors {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {};
  }

  const errors: ExerciseFieldErrors = {};

  for (const { name } of exerciseFields) {
    const message = (value as Record<string, unknown>)[name];

    if (typeof message === 'string' && message.length <= 300) {
      errors[name] = message;
    }
  }

  return errors;
}

async function request(path: string, method: 'POST' | 'PUT' | 'DELETE', signal: AbortSignal, body?: ExerciseInput): Promise<unknown> {
  let response: Response;

  try {
    response = await fetch(apiBaseUrl + '/users/exercises' + path, {
      method,
      credentials: 'include',
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new CatalogError('No se pudo confirmar el cambio. Revisá el catálogo antes de intentar otra vez.', 0, {}, true);
  }

  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const fieldErrors = response.status === 400 && typeof payload === 'object' && payload !== null
      ? readFieldErrors((payload as Record<string, unknown>).fieldErrors)
      : {};
    const messages: Record<number, string> = {
      400: 'Revisá los datos del ejercicio.',
      401: 'Tu sesión venció. Volvé a iniciar sesión.',
      403: 'No tenés permiso para modificar el catálogo.',
      404: 'El ejercicio ya no está disponible.',
      409: 'El ejercicio está incluido en rutinas o en entrenamientos registrados y no se puede eliminar.',
    };

    throw new CatalogError(messages[response.status] ?? 'No se pudo guardar el catálogo. Intentá nuevamente.', response.status, fieldErrors, response.status >= 500);
  }

  if (method === 'DELETE') {
    if (response.status !== 204) {
      throw new CatalogError('No se pudo confirmar el resultado: la respuesta del servidor no es válida.', 0, {}, true);
    }

    return null;
  }

  return response.json().catch(() => null);
}

/** Crea el ejercicio, o lo modifica si se indica su identificador. */
export async function saveExercise(input: ExerciseInput, signal: AbortSignal, id?: number): Promise<Exercise> {
  if (id !== undefined && !isId(id)) {
    throw new CatalogError('Seleccioná un ejercicio válido.');
  }

  const fieldErrors = getExerciseFieldErrors(input);

  if (Object.keys(fieldErrors).length) {
    throw new CatalogError('Revisá los datos del ejercicio.', 0, fieldErrors);
  }

  const details = Object.fromEntries(exerciseFields.map(({ name }) => [name, input[name].trim()])) as ExerciseInput;
  const value = await request(id === undefined ? '' : '/' + id, id === undefined ? 'POST' : 'PUT', signal, details);

  if (!isExercise(value) || (id !== undefined && value.id !== id) || exerciseFields.some(({ name }) => value[name] !== details[name])) {
    throw new CatalogError('No se pudo confirmar el resultado: la respuesta del servidor no es válida.', 0, {}, true);
  }

  return value;
}

export async function deleteExercise(id: number, signal: AbortSignal): Promise<void> {
  if (!isId(id)) {
    throw new CatalogError('Seleccioná un ejercicio válido.');
  }

  await request('/' + id, 'DELETE', signal);
}
