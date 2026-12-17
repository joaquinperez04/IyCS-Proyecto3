import { apiBaseUrl } from '../api.ts';
import { isRecordWithKeys } from '../validation.ts';

/** US-029: actividad de los alumnos al día de hoy, para el administrador. */
export interface AtRiskStudent {
  id: number;
  firstName: string;
  lastName: string;
  trainerName: string | null;
  lastWorkoutDate: string;
  daysWithoutTraining: number;
}

export interface StudentActivity {
  students: number;
  withTrainer: number;
  withoutTrainer: number;
  active: number;
  inactive: number;
  neverTrained: number;
  atRisk: AtRiskStudent[];
}

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isName = (value: unknown) => typeof value === 'string' && value.trim().length > 0 && [...value].length <= 201;
const isDate = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

export function isStudentActivity(value: unknown): value is StudentActivity {
  if (!isRecordWithKeys(value, ['students', 'withTrainer', 'withoutTrainer', 'active', 'inactive', 'neverTrained', 'atRisk'])) return false;
  const { students, withTrainer, withoutTrainer, active, inactive, neverTrained, atRisk } = value;
  return isCount(students) && isCount(withTrainer) && isCount(withoutTrainer) && isCount(active) && isCount(inactive) && isCount(neverTrained) &&
    withTrainer + withoutTrainer === students && active + inactive + neverTrained === students &&
    Array.isArray(atRisk) && atRisk.length <= inactive && atRisk.every(item =>
      isRecordWithKeys(item, ['id', 'firstName', 'lastName', 'trainerName', 'lastWorkoutDate', 'daysWithoutTraining']) &&
      Number.isSafeInteger(item.id) && Number(item.id) > 0 && isName(item.firstName) && isName(item.lastName) &&
      (item.trainerName === null || isName(item.trainerName)) && isDate(item.lastWorkoutDate) && isCount(item.daysWithoutTraining));
}

export async function getStudentActivity(signal: AbortSignal): Promise<StudentActivity> {
  let response: Response;
  try {
    response = await fetch(apiBaseUrl + '/users/attendance/students', {
      credentials: 'include',
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
  } catch {
    throw new Error('No se pudo consultar la actividad de los alumnos. Revisá la conexión.');
  }
  if (!response.ok) {
    throw new Error(response.status === 401 ? 'Tu sesión venció. Volvé a iniciar sesión.' :
      response.status === 403 ? 'No tenés permiso para ver los reportes.' : 'No se pudo consultar la actividad de los alumnos. Intentá nuevamente.');
  }
  const value: unknown = await response.json().catch(() => null);
  if (!isStudentActivity(value)) throw new Error('No se pudo confirmar el resultado: la respuesta del servidor no es válida.');
  return value;
}
