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

/** US-027: un entrenamiento finalizado, con sus horas locales de inicio y de fin. */
export interface Visit {
  studentId: number;
  date: string;
  startHour: number;
  /** Hora local del último minuto entrenado: terminar a las 10:00 no ocupa la franja de 10 a 12. */
  endHour: number;
  minutes: number;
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
  /** US-027: promedio de alumnos entrenando en cada franja en un día así del período. */
  occupancy: number[];
  /** US-027: lo mismo por hora, de la apertura (8) al cierre (22): 14 valores, para el gráfico. */
  hourly: number[];
}

export interface AttendanceReport {
  period: AttendancePeriod;
  attendances: number;
  students: number;
  slots: { from: number; to: number }[];
  weeks: WeekAttendance[];
  weekdays: WeekdayAttendance[];
  /** US-027: duración promedio de los entrenamientos, en minutos; null sin entrenamientos. */
  averageMinutes: number | null;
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

export const OPEN_HOUR = ATTENDANCE_SLOTS[0].from, CLOSE_HOUR = ATTENDANCE_SLOTS[ATTENDANCE_SLOTS.length - 1].to;

/** Hora dentro del horario (0 = 8 h); lo que cae fuera cuenta en la primera o la última, como `slotOf`. */
export function openHourOf(hour: number): number {
  return Math.min(Math.max(hour, OPEN_HOUR), CLOSE_HOUR - 1) - OPEN_HOUR;
}

/** Alumnos distintos presentes en cada día y casillero, promediado sobre los días de ese tipo del período. */
function averagePresence(visits: Visit[], dayCount: number[], size: number, bucketOf: (hour: number) => number): number[][] {
  const present = new Map<string, Set<number>>();
  for (const visit of visits) {
    const first = bucketOf(visit.startHour), last = Math.max(first, bucketOf(visit.endHour));
    for (let bucket = first; bucket <= last; bucket += 1) {
      const key = visit.date + '|' + bucket;
      present.set(key, (present.get(key) ?? new Set()).add(visit.studentId));
    }
  }
  const totals = dayCount.map(() => Array.from({ length: size }, () => 0));
  for (const [key, students] of present) {
    const [date, bucket] = key.split('|');
    totals[weekdayOf(date) - 1][Number(bucket)] += students.size;
  }
  return totals.map((row, index) => row.map((total) => Math.round(total / dayCount[index] * 10) / 10));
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
export function buildAttendanceReport(records: Attendance[], period: AttendancePeriod, visits: Visit[] = []): AttendanceReport {
  const inPeriod = records.filter((record) => record.date >= period.from && record.date <= period.to);
  const weeks: WeekAttendance[] = [];
  for (let start = addDays(period.from, 1 - weekdayOf(period.from)); start <= period.to; start = addDays(start, 7)) {
    const from = start < period.from ? period.from : start;
    const end = addDays(start, 6), to = end > period.to ? period.to : end;
    const week = inPeriod.filter((record) => record.date >= from && record.date <= to);
    weeks.push({ from, to, attendances: week.length, students: new Set(week.map((record) => record.studentId)).size });
  }
  const weekdays = Array.from({ length: 7 }, (_, index): WeekdayAttendance => ({
    weekday: index + 1, attendances: 0, slots: ATTENDANCE_SLOTS.map(() => 0), occupancy: [], hourly: [],
  }));
  for (const record of inPeriod) {
    const day = weekdays[weekdayOf(record.date) - 1];
    day.attendances += 1;
    day.slots[slotOf(record.hour)] += 1;
  }
  const visitsInPeriod = visits.filter((visit) => visit.date >= period.from && visit.date <= period.to);
  const dayCount = [0, 0, 0, 0, 0, 0, 0];
  for (let date = period.from; date <= period.to; date = addDays(date, 1)) dayCount[weekdayOf(date) - 1] += 1;
  const bySlot = averagePresence(visitsInPeriod, dayCount, ATTENDANCE_SLOTS.length, slotOf);
  const byHour = averagePresence(visitsInPeriod, dayCount, CLOSE_HOUR - OPEN_HOUR, openHourOf);
  weekdays.forEach((day, index) => { day.occupancy = bySlot[index]; day.hourly = byHour[index]; });
  const minutes = visitsInPeriod.reduce((sum, visit) => sum + visit.minutes, 0);
  return {
    period,
    attendances: inPeriod.length,
    students: new Set(inPeriod.map((record) => record.studentId)).size,
    slots: ATTENDANCE_SLOTS.map(({ from, to }) => ({ from, to })),
    weeks,
    weekdays,
    averageMinutes: visitsInPeriod.length ? Math.round(minutes / visitsInPeriod.length) : null,
  };
}
