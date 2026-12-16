import { addDays, isCalendarDate } from '../../shared/clock.js';

/**
 * US-022: una asistencia es un alumno en un día de calendario (`workouts.workout_date`), aunque haya
 * iniciado más de un entrenamiento. Se ubica en la franja horaria de su primer inicio de ese día (punto H).
 */
export interface Attendance {
  studentId: number;
  date: string;
  /** Hora local (0 a 23) del primer inicio del día. */
  hour: number;
}

/** Franjas horarias de [from, to) horas, de 2 horas, dentro del horario del gimnasio (8 a 22). */
export const ATTENDANCE_SLOTS = [
  { from: 8, to: 10 }, { from: 10, to: 12 }, { from: 12, to: 14 }, { from: 14, to: 16 },
  { from: 16, to: 18 }, { from: 18, to: 20 }, { from: 20, to: 22 },
] as const;

export interface AttendancePeriod { from: string; to: string }

export interface WeekAttendance {
  /** Lunes de la semana, o el inicio del período si la semana empieza antes. */
  from: string;
  /** Domingo de la semana, o el fin del período si termina después. */
  to: string;
  attendances: number;
  students: number;
}

export interface WeekdayAttendance {
  /** 1 = lunes … 7 = domingo. */
  weekday: number;
  attendances: number;
  /** Asistencias por franja, en el orden de `ATTENDANCE_SLOTS`. */
  slots: number[];
}

export interface AttendanceReport {
  period: AttendancePeriod;
  attendances: number;
  students: number;
  slots: { from: number; to: number }[];
  weeks: WeekAttendance[];
  weekdays: WeekdayAttendance[];
}

export const MAX_ATTENDANCE_DAYS = 366;

export class InvalidAttendancePeriodError extends Error {
  constructor(readonly fieldErrors: Partial<Record<'from' | 'to', string>>) {
    super('Revisá el período del reporte.');
  }
}

/** ISO: 1 = lunes … 7 = domingo. */
export function weekdayOf(date: string): number {
  return (new Date(date + 'T00:00:00.000Z').getUTCDay() + 6) % 7 + 1;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to + 'T00:00:00.000Z') - Date.parse(from + 'T00:00:00.000Z')) / 86_400_000);
}

/** Por defecto, las últimas 4 semanas completas hasta hoy (28 días). */
export function parseAttendancePeriod(rawFrom: unknown, rawTo: unknown, today: string): AttendancePeriod {
  const errors: Partial<Record<'from' | 'to', string>> = {};
  const to = rawTo === undefined ? today : rawTo;
  const from = rawFrom === undefined ? addDays(typeof to === 'string' && isCalendarDate(to) ? to : today, -27) : rawFrom;
  if (typeof from !== 'string' || !isCalendarDate(from)) errors.from = 'Ingresá una fecha válida (AAAA-MM-DD).';
  if (typeof to !== 'string' || !isCalendarDate(to)) errors.to = 'Ingresá una fecha válida (AAAA-MM-DD).';
  if (!errors.from && !errors.to) {
    if ((from as string) > (to as string)) errors.to = 'La fecha final no puede ser anterior a la inicial.';
    else if (daysBetween(from as string, to as string) + 1 > MAX_ATTENDANCE_DAYS) errors.to = `El período puede abarcar hasta ${MAX_ATTENDANCE_DAYS} días.`;
  }
  if (Object.keys(errors).length) throw new InvalidAttendancePeriodError(errors);
  return { from: from as string, to: to as string };
}

/** Un inicio fuera del horario (llegó antes de abrir o el reloj difiere) cuenta en la primera o la última franja. */
export function slotOf(hour: number): number {
  const slot = ATTENDANCE_SLOTS.findIndex((item) => hour >= item.from && hour < item.to);
  return slot >= 0 ? slot : hour < ATTENDANCE_SLOTS[0].from ? 0 : ATTENDANCE_SLOTS.length - 1;
}

/**
 * Arma el reporte: totales, una fila por semana del período (también las vacías) y la grilla de día de
 * la semana por franja horaria. Las asistencias fuera del período se ignoran.
 */
export function buildAttendanceReport(records: Attendance[], period: AttendancePeriod): AttendanceReport {
  const inPeriod = records.filter((record) => record.date >= period.from && record.date <= period.to);
  const weeks: WeekAttendance[] = [];
  for (let start = addDays(period.from, 1 - weekdayOf(period.from)); start <= period.to; start = addDays(start, 7)) {
    const from = start < period.from ? period.from : start;
    const end = addDays(start, 6), to = end > period.to ? period.to : end;
    const week = inPeriod.filter((record) => record.date >= from && record.date <= to);
    weeks.push({ from, to, attendances: week.length, students: new Set(week.map((record) => record.studentId)).size });
  }
  const weekdays = Array.from({ length: 7 }, (_, index): WeekdayAttendance => ({ weekday: index + 1, attendances: 0, slots: ATTENDANCE_SLOTS.map(() => 0) }));
  for (const record of inPeriod) {
    const day = weekdays[weekdayOf(record.date) - 1];
    day.attendances += 1;
    day.slots[slotOf(record.hour)] += 1;
  }
  return {
    period,
    attendances: inPeriod.length,
    students: new Set(inPeriod.map((record) => record.studentId)).size,
    slots: ATTENDANCE_SLOTS.map(({ from, to }) => ({ from, to })),
    weeks,
    weekdays,
  };
}
