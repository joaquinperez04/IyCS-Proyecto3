import { addDays, isCalendarDate } from '../../shared/clock.js';

export type TrainingProgramStatus = 'inactive' | 'active' | 'finished';

export interface TrainingProgram {
  id?: number;
  planId: number;
  name: string;
  startDate: string;
  endDate: string;
  status: TrainingProgramStatus;
  /** Día del gimnasio en que se finalizó; solo existe en los programas finalizados. */
  finishedOn: string | null;
}

export type TrainingProgramInput = Pick<TrainingProgram, 'name' | 'startDate' | 'endDate'>;
export type TrainingProgramFieldErrors = Partial<Record<keyof TrainingProgramInput, string>>;

export class InvalidTrainingProgramError extends Error {
  constructor(readonly fieldErrors: TrainingProgramFieldErrors) { super('Revisá los datos del programa.'); }
}

/** Operaciones que el estado actual del programa no admite (409). */
export class TrainingProgramStateError extends Error {}

export class TrainingProgramOverlapError extends Error {
  constructor(readonly other: Pick<TrainingProgram, 'name' | 'startDate' | 'endDate'>) {
    super(`El período se superpone con el programa «${other.name}».`);
  }
}

/** Valida nombre y fechas reales; el estado lo decide el ciclo de vida, no quien envía los datos. */
export function validateTrainingProgram(input: TrainingProgramInput): TrainingProgramInput {
  const program = { name: input.name.trim(), startDate: input.startDate, endDate: input.endDate };
  const errors: TrainingProgramFieldErrors = {};
  if ([...program.name].length < 1 || [...program.name].length > 200) errors.name = 'Ingresá entre 1 y 200 caracteres.';
  if (!isCalendarDate(program.startDate)) errors.startDate = 'Ingresá una fecha de inicio válida.';
  if (!isCalendarDate(program.endDate)) errors.endDate = 'Ingresá una fecha de fin válida.';
  if (!errors.startDate && !errors.endDate && program.endDate < program.startDate) errors.endDate = 'La fecha de fin no puede ser anterior a la de inicio.';
  if (Object.keys(errors).length) throw new InvalidTrainingProgramError(errors);
  return program;
}

export function createTrainingProgram(planId: number, input: TrainingProgramInput): TrainingProgram {
  return { planId, ...validateTrainingProgram(input), status: 'inactive', finishedOn: null };
}

/**
 * Período que ocupa un programa para la regla de superposición. Uno finalizado ocupa hasta el día
 * anterior a su finalización, sin superar el fin planificado: finalizar antes libera días y
 * finalizar tarde no invade a un programa siguiente ya guardado. Devuelve null si no ocupa días.
 */
export function occupiedPeriod(program: Pick<TrainingProgram, 'startDate' | 'endDate' | 'status' | 'finishedOn'>): { start: string; end: string } | null {
  if (program.status !== 'finished') return { start: program.startDate, end: program.endDate };
  const lastDay = addDays(program.finishedOn!, -1);
  const end = lastDay < program.endDate ? lastDay : program.endDate;
  return end < program.startDate ? null : { start: program.startDate, end };
}

/** Rechaza un período que se cruce con el de otro programa vigente (no eliminado) del mismo plan. */
export function assertNoOverlap(candidate: { id?: number; startDate: string; endDate: string }, others: TrainingProgram[]): void {
  for (const other of others) {
    if (candidate.id !== undefined && other.id === candidate.id) continue;
    const period = occupiedPeriod(other);
    if (period && candidate.startDate <= period.end && period.start <= candidate.endDate) throw new TrainingProgramOverlapError(other);
  }
}

/** Programa que corresponde activar hoy: ninguno si ya hay uno activo; si no, el inactivo en fecha más antiguo. */
export function programToActivate<T extends TrainingProgram>(programs: T[], today: string): T | null {
  if (programs.some((program) => program.status === 'active')) return null;
  const due = programs.filter((program) => program.status === 'inactive' && program.startDate <= today);
  due.sort((a, b) => a.startDate.localeCompare(b.startDate) || (a.id ?? 0) - (b.id ?? 0));
  return due[0] ?? null;
}

/** Los inactivos se editan por completo; los activos, salvo su inicio; los finalizados son de solo lectura. */
export function assertEditable(program: TrainingProgram, input: TrainingProgramInput): void {
  if (program.status === 'finished') throw new TrainingProgramStateError('Un programa finalizado es de solo lectura.');
  if (program.status === 'active' && input.startDate !== program.startDate) {
    throw new InvalidTrainingProgramError({ startDate: 'No se puede modificar la fecha de inicio de un programa activo.' });
  }
}

export function assertDeletable(program: TrainingProgram): void {
  if (program.status === 'finished') throw new TrainingProgramStateError('Un programa finalizado se conserva en el historial y no se puede eliminar.');
}

export function assertActive(program: TrainingProgram, action: string): void {
  if (program.status !== 'active') throw new TrainingProgramStateError(`Solo se puede ${action} un programa activo.`);
}
