import { isRecordWithKeys } from '../validation.ts';
import { getJson, invalid, isId } from './student-tracking.ts';

/** US-023: aviso de vencimiento de un programa activo de un alumno vinculado. */
export interface ExpiryAlert {
  kind: 'expired' | 'expiring';
  studentId: number;
  firstName: string;
  lastName: string;
  planId: number;
  programId: number;
  programName: string;
  endDate: string;
  days: number;
}

const isDate = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

export function isExpiryAlert(value: unknown): value is ExpiryAlert {
  return isRecordWithKeys(value, ['kind', 'studentId', 'firstName', 'lastName', 'planId', 'programId', 'programName', 'endDate', 'days']) &&
    (value.kind === 'expired' || value.kind === 'expiring') && isId(value.studentId) && typeof value.firstName === 'string' &&
    typeof value.lastName === 'string' && isId(value.planId) && isId(value.programId) && typeof value.programName === 'string' &&
    isDate(value.endDate) && typeof value.days === 'number' && Number.isSafeInteger(value.days) &&
    (value.kind === 'expired' ? value.days >= 1 : value.days >= 0);
}

export async function getExpiryAlerts(signal: AbortSignal): Promise<ExpiryAlert[]> {
  const value = await getJson('me/alerts', signal);
  if (!Array.isArray(value) || !value.every(isExpiryAlert)) invalid();
  return value;
}

const plural = (days: number) => days === 1 ? '1 día' : `${days} días`;

/** Texto del aviso, por ejemplo «Venció hace 3 días» o «Vence mañana». */
export function expiryLabel(alert: Pick<ExpiryAlert, 'kind' | 'days'>): string {
  if (alert.kind === 'expired') return `Venció hace ${plural(alert.days)}`;
  if (alert.days === 0) return 'Vence hoy';
  if (alert.days === 1) return 'Vence mañana';
  return `Vence en ${plural(alert.days)}`;
}

export function expiryAction(alert: Pick<ExpiryAlert, 'kind'>): string {
  return alert.kind === 'expired' ? 'Sigue activo: renovalo o finalizalo.' : 'Planificá la renovación.';
}
