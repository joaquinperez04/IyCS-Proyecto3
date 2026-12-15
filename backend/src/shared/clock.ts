/**
 * Fuente de tiempo de las reglas de negocio. `today` es el día de calendario del gimnasio
 * (AAAA-MM-DD), no el de UTC; los tests lo reemplazan por un valor fijo.
 */
export abstract class Clock {
  abstract now(): Date;
  abstract today(): string;
  /** Hora del día (0 a 23) de un instante en la zona del gimnasio. */
  abstract hourOf(instant: Date): number;
}

export const DEFAULT_TIME_ZONE = 'America/Argentina/Buenos_Aires';

const calendarDate = /^[1-9]\d{3}-\d{2}-\d{2}$/u;

export function isCalendarDate(value: string): boolean {
  if (!calendarDate.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Suma días a una fecha de calendario sin depender de la zona horaria del proceso. */
export function addDays(value: string, days: number): string {
  const date = new Date(value + 'T00:00:00.000Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Día de calendario de un instante en la zona indicada. */
export function calendarDateIn(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
  const part = (type: string) => parts.find((item) => item.type === type)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** Hora del día (0 a 23) de un instante en la zona indicada. */
export function hourIn(instant: Date, timeZone: string): number {
  const hour = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).formatToParts(instant).find((part) => part.type === 'hour')!.value;
  return Number(hour);
}

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: value });
    return value.trim() !== '';
  } catch {
    return false;
  }
}

export class SystemClock extends Clock {
  constructor(private readonly timeZone: string = DEFAULT_TIME_ZONE) {
    super();
    if (!isTimeZone(timeZone)) throw new Error('APP_TIME_ZONE debe ser una zona horaria IANA válida, por ejemplo America/Argentina/Buenos_Aires.');
  }

  now(): Date { return new Date(); }

  today(): string { return calendarDateIn(this.now(), this.timeZone); }

  hourOf(instant: Date): number { return hourIn(instant, this.timeZone); }
}
