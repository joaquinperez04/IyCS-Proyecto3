import { apiBaseUrl } from '../api.ts';
import { isRecordWithKeys } from '../validation.ts';

/** US-022 y US-027: reporte de asistencia y ocupación de alumnos para el administrador. */
export interface AttendancePeriod { from: string; to: string }
export interface AttendanceSlot { from: number; to: number }
export interface WeekAttendance { from: string; to: string; attendances: number; students: number }
/**
 * `slots`: llegadas por franja (US-022). `occupancy`: promedio de alumnos entrenando por franja, y `hourly` lo
 * mismo por hora desde la apertura (US-027).
 */
export interface WeekdayAttendance { weekday: number; attendances: number; slots: number[]; occupancy: number[]; hourly: number[] }

export interface AttendanceReport {
  period: AttendancePeriod;
  attendances: number;
  students: number;
  slots: AttendanceSlot[];
  weeks: WeekAttendance[];
  weekdays: WeekdayAttendance[];
  averageMinutes: number | null;
}

export type HeatMode = 'slots' | 'occupancy';

export type AttendanceFieldErrors = Partial<Record<'from' | 'to', string>>;

export class AttendanceError extends Error {
  readonly status: number;
  readonly fieldErrors: AttendanceFieldErrors;

  constructor(message: string, status = 0, fieldErrors: AttendanceFieldErrors = {}) {
    super(message);
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

export const MAX_ATTENDANCE_DAYS = 366;
export const WEEKDAY_NAMES = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

const isDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  new Date(value + 'T00:00:00.000Z').toISOString().slice(0, 10) === value;
const isTotal = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isAverage = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isHour = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 24;

function isPeriod(value: unknown): value is AttendancePeriod {
  return isRecordWithKeys(value, ['from', 'to']) && isDate(value.from) && isDate(value.to) && value.from <= value.to;
}

function isWeek(value: unknown): value is WeekAttendance {
  return isRecordWithKeys(value, ['from', 'to', 'attendances', 'students']) && isDate(value.from) && isDate(value.to) &&
    value.from <= value.to && isTotal(value.attendances) && isTotal(value.students) && value.students <= value.attendances;
}

export function isAttendanceReport(value: unknown): value is AttendanceReport {
  if (!isRecordWithKeys(value, ['period', 'attendances', 'students', 'slots', 'weeks', 'weekdays', 'averageMinutes']) || !isPeriod(value.period) ||
    !isTotal(value.attendances) || !isTotal(value.students) || value.students > value.attendances ||
    (value.averageMinutes !== null && !isTotal(value.averageMinutes))) return false;
  const { slots, weeks, weekdays } = value;
  if (!Array.isArray(slots) || slots.length === 0 ||
    !slots.every(slot => isRecordWithKeys(slot, ['from', 'to']) && isHour(slot.from) && isHour(slot.to) && slot.from < slot.to)) return false;
  if (!Array.isArray(weeks) || weeks.length === 0 || !weeks.every(isWeek) ||
    weeks.reduce((sum, week) => sum + week.attendances, 0) !== value.attendances) return false;
  return Array.isArray(weekdays) && weekdays.length === 7 && weekdays.every((day, index) =>
    isRecordWithKeys(day, ['weekday', 'attendances', 'slots', 'occupancy', 'hourly']) && day.weekday === index + 1 && isTotal(day.attendances) &&
    Array.isArray(day.occupancy) && day.occupancy.length === slots.length && day.occupancy.every(isAverage) &&
    Array.isArray(day.hourly) && day.hourly.length === slots[slots.length - 1].to - slots[0].from && day.hourly.every(isAverage) &&
    Array.isArray(day.slots) && day.slots.length === slots.length && day.slots.every(isTotal) &&
    day.slots.reduce((sum: number, count: number) => sum + count, 0) === day.attendances);
}

function invalid(): never {
  throw new AttendanceError('No se pudo confirmar el resultado: la respuesta del servidor no es válida.');
}

export function daysInPeriod(from: string, to: string): number {
  return Math.round((Date.parse(to + 'T00:00:00.000Z') - Date.parse(from + 'T00:00:00.000Z')) / 86_400_000) + 1;
}

/** Validación local: las mismas reglas que el servidor, para avisar antes de consultar. */
export function getAttendanceFieldErrors(period: AttendancePeriod): AttendanceFieldErrors {
  const errors: AttendanceFieldErrors = {};
  if (!isDate(period.from)) errors.from = 'Ingresá una fecha válida.';
  if (!isDate(period.to)) errors.to = 'Ingresá una fecha válida.';
  if (!errors.from && !errors.to) {
    if (period.from > period.to) errors.to = 'La fecha final no puede ser anterior a la inicial.';
    else if (daysInPeriod(period.from, period.to) > MAX_ATTENDANCE_DAYS) errors.to = `El período puede abarcar hasta ${MAX_ATTENDANCE_DAYS} días.`;
  }
  return errors;
}

/** Sin período, el servidor usa los últimos 28 días hasta hoy. */
export function getAttendanceReport(period: AttendancePeriod | null, signal: AbortSignal): Promise<AttendanceReport> {
  return getPeriodReport('', isAttendanceReport, 'la asistencia', period, signal);
}

/** Reportes del administrador con período (`users/attendance` + `path`): misma validación y mismos errores. */
export async function getPeriodReport<T extends { period: AttendancePeriod }>(
  path: string, isValid: (value: unknown) => value is T, subject: string, period: AttendancePeriod | null, signal: AbortSignal,
): Promise<T> {
  if (period && Object.keys(getAttendanceFieldErrors(period)).length) {
    throw new AttendanceError('Revisá el período del reporte.', 400, getAttendanceFieldErrors(period));
  }
  const query = period ? `?from=${period.from}&to=${period.to}` : '';
  let response: Response;

  try {
    response = await fetch(apiBaseUrl + '/users/attendance' + path + query, {
      method: 'GET',
      credentials: 'include',
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
  } catch {
    throw new AttendanceError(`No se pudo consultar ${subject}. Revisá la conexión.`);
  }

  if (!response.ok) {
    let fieldErrors: AttendanceFieldErrors = {};
    if (response.status === 400) {
      const body: unknown = await response.json().catch(() => null);
      const errors = typeof body === 'object' && body !== null && 'fieldErrors' in body ? body.fieldErrors : null;
      // Mensajes propios: del servidor solo se toma qué campo falló.
      if (typeof errors === 'object' && errors !== null) {
        if ('from' in errors) fieldErrors = { ...fieldErrors, from: 'Revisá la fecha inicial.' };
        if ('to' in errors) fieldErrors = { ...fieldErrors, to: 'Revisá la fecha final y la duración del período.' };
      }
    }
    throw new AttendanceError(
      response.status === 400 ? 'Revisá el período del reporte.' :
        response.status === 401 ? 'Tu sesión venció. Volvé a iniciar sesión.' :
          response.status === 403 ? `No tenés permiso para ver ${subject}.` : `No se pudo consultar ${subject}. Intentá nuevamente.`,
      response.status, fieldErrors,
    );
  }

  const value: unknown = await response.json().catch(() => invalid());
  if (!isValid(value) || (period && (value.period.from !== period.from || value.period.to !== period.to))) invalid();
  return value;
}

export function formatSlot(slot: AttendanceSlot): string {
  return `${String(slot.from).padStart(2, '0')} a ${String(slot.to).padStart(2, '0')} h`;
}

export function formatShortDate(value: string): string {
  const [, month, day] = value.split('-');
  return `${day}/${month}`;
}

/** Intensidad de 0 a 1 respecto del máximo, para sombrear la grilla. */
export function intensity(value: number, max: number): number {
  return max <= 0 ? 0 : Math.round(value / max * 100) / 100;
}

/** Día (1 = lunes) y hora (índice desde la apertura) con el valor más alto; null si todo es 0. Ante empate, el primero. */
export function peakHour(days: number[][]): { weekday: number; hour: number; value: number } | null {
  let best: { weekday: number; hour: number; value: number } | null = null;
  days.forEach((hours, index) => {
    hours.forEach((value, hour) => {
      if (value > 0 && (!best || value > best.value)) best = { weekday: index + 1, hour, value };
    });
  });
  return best;
}

/** 75 → «1 h 15 min». */
export function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return hours ? `${hours} h${rest ? ` ${rest} min` : ''}` : `${rest} min`;
}

export function shiftDays(value: string, days: number): string {
  const date = new Date(value + 'T00:00:00.000Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
