import { apiBaseUrl } from '../api.ts';

export interface AssignedStudent {
  id: number;
  firstName: string;
  lastName: string;
  /** Fin del programa activo; null si no tiene uno. */
  activeProgramEnd: string | null;
  /** Último entrenamiento finalizado; null si nunca entrenó. */
  lastWorkoutDate: string | null;
}

const isDateOrNull = (value: unknown) => value === null || typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const daysSince = (date: string, today: string) => Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(date + 'T00:00:00Z')) / 86_400_000);

/** Estado del alumno en «Mis alumnos»; `attention` marca lo que conviene revisar (sin programa, programa vencido o 7 días sin entrenar). */
export function studentStatus(student: Pick<AssignedStudent, 'activeProgramEnd' | 'lastWorkoutDate'>, today: string): { program: string; workout: string; attention: boolean } {
  const days = student.lastWorkoutDate === null ? null : daysSince(student.lastWorkoutDate, today);
  const [year, month, day] = (student.activeProgramEnd ?? '').split('-');
  return {
    program: student.activeProgramEnd === null ? 'Sin programa activo' :
      (student.activeProgramEnd < today ? 'Programa vencido el ' : 'Programa hasta el ') + `${day}/${month}/${year}`,
    workout: days === null ? 'Todavía no entrenó' : days <= 0 ? 'Entrenó hoy' : days === 1 ? 'Entrenó ayer' : `Entrenó hace ${days} días`,
    attention: student.activeProgramEnd === null || student.activeProgramEnd < today || days === null || days >= 7,
  };
}

export function isAssignedStudent(item: unknown): item is AssignedStudent {
  if (typeof item !== 'object' || item === null || Array.isArray(item)) return false;
  const student = item as Record<string, unknown>;
  return !(Object.keys(student).length !== 5 || Object.keys(student).some((key) => !['id', 'firstName', 'lastName', 'activeProgramEnd', 'lastWorkoutDate'].includes(key)) ||
    !isDateOrNull(student.activeProgramEnd) || !isDateOrNull(student.lastWorkoutDate) ||
    !Number.isSafeInteger(student.id) || Number(student.id) < 1 || Number(student.id) > 4_294_967_295 ||
    typeof student.firstName !== 'string' || [...student.firstName.trim()].length < 1 || [...student.firstName].length > 100 ||
    typeof student.lastName !== 'string' || [...student.lastName.trim()].length < 1 || [...student.lastName].length > 100);
}

/** La identidad del entrenador viaja en la cookie; la pantalla no puede elegir otra. */
export async function getAssignedStudents(signal: AbortSignal): Promise<AssignedStudent[]> {
  let response: Response;
  try {
    response = await fetch(apiBaseUrl + '/users/students', {
      credentials: 'include',
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
  } catch {
    throw new Error('No se pudo consultar el listado de alumnos. Revisá la conexión e intentá nuevamente.');
  }
  if (!response.ok) {
    throw new Error(response.status === 401 ? 'Tu sesión venció. Volvé a iniciar sesión.' :
      response.status === 403 ? 'No tenés permiso para consultar alumnos.' : 'No se pudo consultar el listado de alumnos. Intentá nuevamente.');
  }
  const body: unknown = await response.json().catch(() => null);
  if (response.status !== 200 || !Array.isArray(body) || !body.every(isAssignedStudent)) {
    throw new Error('No se pudo consultar el listado de alumnos: la respuesta del servidor no es válida.');
  }
  return body as AssignedStudent[];
}
