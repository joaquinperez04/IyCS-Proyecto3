import { isRecordWithKeys } from '../validation.ts';
import { getJson, invalid, isId } from './student-tracking.ts';

/** US-024: alumno al que se refiere un aviso. */
export interface StudentRef {
  studentId: number;
  firstName: string;
  lastName: string;
}

export interface InactiveStudent extends StudentRef {
  lastWorkoutDate: string | null;
  days: number;
}

/** US-024: avisos de seguimiento del entrenador. */
export interface FollowUp {
  pendingRequests: number;
  withoutProgram: StudentRef[];
  inactive: InactiveStudent[];
}

const isDate = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isStudent = (value: unknown, extra: string[] = []): value is StudentRef =>
  isRecordWithKeys(value, ['studentId', 'firstName', 'lastName', ...extra]) && isId(value.studentId) &&
  typeof value.firstName === 'string' && typeof value.lastName === 'string';

const isInactive = (value: unknown): value is InactiveStudent =>
  isStudent(value, ['lastWorkoutDate', 'days']) && isRecordWithKeys(value, ['studentId', 'firstName', 'lastName', 'lastWorkoutDate', 'days']) &&
  (value.lastWorkoutDate === null || isDate(value.lastWorkoutDate)) && isCount(value.days) && value.days >= 1;

export function isFollowUp(value: unknown): value is FollowUp {
  return isRecordWithKeys(value, ['pendingRequests', 'withoutProgram', 'inactive']) && isCount(value.pendingRequests) &&
    Array.isArray(value.withoutProgram) && value.withoutProgram.every(entry => isStudent(entry)) &&
    Array.isArray(value.inactive) && value.inactive.every(isInactive);
}

export async function getFollowUp(signal: AbortSignal): Promise<FollowUp> {
  const value = await getJson('me/alerts/follow-up', signal);
  if (!isFollowUp(value)) invalid();
  return value;
}

/** Texto del aviso de inactividad, por ejemplo «Sin entrenar hace 9 días». */
export function inactiveLabel(entry: Pick<InactiveStudent, 'lastWorkoutDate' | 'days'>): string {
  return entry.lastWorkoutDate === null ? `No entrenó en ${entry.days} días de programa` : `Sin entrenar hace ${entry.days} días`;
}
