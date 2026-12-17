import { apiBaseUrl } from '../api.ts';
import { isRecordWithKeys } from '../validation.ts';
import { isRoutineExercise, type RoutineExercise } from './routine-exercises.ts';
import { isTrainingRoutine, type TrainingRoutine } from './training-routines.ts';

export type TrainingProgramStatus = 'inactive' | 'active' | 'finished';

export interface TrainingProgram {
  id: number;
  planId: number;
  name: string;
  startDate: string;
  endDate: string;
  status: TrainingProgramStatus;
  finishedOn: string | null;
}

export interface ProgramHistoryEntry extends TrainingProgram { planName: string; deleted: boolean }
export interface HistoryRoutine extends TrainingRoutine { exercises: RoutineExercise[] }
export interface ProgramHistoryDetail { program: ProgramHistoryEntry; routines: HistoryRoutine[] }
export interface RenewProgramInput { name: string; endDate: string; copyRoutines: boolean }
export interface RenewProgramResult { previous: TrainingProgram; program: TrainingProgram; routinesWithoutExercises: string[] }

export type TrainingProgramInput = Pick<TrainingProgram, 'name' | 'startDate' | 'endDate'>;
export type TrainingProgramFieldErrors = Partial<Record<keyof TrainingProgramInput, string>>;

export const programStatusLabel: Record<TrainingProgramStatus, string> = { inactive: 'Inactivo', active: 'Activo', finished: 'Finalizado' };

/** Etiqueta del historial: un programa eliminado se identifica como tal aunque haya llegado a finalizarse. */
export function historyLabel(entry: ProgramHistoryEntry): string {
  return entry.deleted ? 'Eliminado' : programStatusLabel[entry.status];
}

export class TrainingProgramError extends Error {
  readonly status: number;
  readonly fieldErrors: TrainingProgramFieldErrors;
  constructor(message: string, status = 0, fieldErrors: TrainingProgramFieldErrors = {}) { super(message); this.status = status; this.fieldErrors = fieldErrors; }
}

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/u.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Fecha de hoy en la zona horaria del navegador, como YYYY-MM-DD. */
export const localToday = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

/** Cuánto le queda al programa activo, por ejemplo «Faltan 5 días», «Termina hoy» o «Venció hace 2 días». */
export function remainingLabel(endDate: string, today: string): string {
  const days = Math.round((Date.parse(endDate + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86_400_000);
  if (days < 0) return days === -1 ? 'Venció ayer' : `Venció hace ${-days} días`;
  return days === 0 ? 'Termina hoy' : days === 1 ? 'Termina mañana' : `Faltan ${days} días`;
}

export function parseProgramDate(value: string): string {
  const text = value.trim();
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(text);
  if (!match) return '';
  const date = `${match[3]}-${match[2]}-${match[1]}`;
  return isDate(date) ? date : '';
}

export function formatProgramDate(value: string): string {
  return isDate(value) ? value.split('-').reverse().join('/') : '';
}

export function getTrainingProgramFieldErrors(input: TrainingProgramInput): TrainingProgramFieldErrors {
  const errors: TrainingProgramFieldErrors = {};
  if ([...input.name.trim()].length < 1 || [...input.name.trim()].length > 200) errors.name = 'Ingresá entre 1 y 200 caracteres.';
  if (!isDate(input.startDate)) errors.startDate = 'Ingresá una fecha de inicio válida.';
  if (!isDate(input.endDate)) errors.endDate = 'Ingresá una fecha de fin válida.';
  if (!errors.startDate && !errors.endDate && input.endDate < input.startDate) errors.endDate = 'La fecha de fin no puede ser anterior a la de inicio.';
  return errors;
}

function isId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 4_294_967_295;
}

const programKeys = ['id', 'planId', 'name', 'startDate', 'endDate', 'status', 'finishedOn'];

function hasProgramFields(program: Record<string, unknown>): boolean {
  return isId(program.id) && isId(program.planId) && typeof program.name === 'string' && typeof program.startDate === 'string' && typeof program.endDate === 'string' &&
    Object.keys(getTrainingProgramFieldErrors({ name: program.name, startDate: program.startDate, endDate: program.endDate })).length === 0 &&
    // Solo un programa finalizado tiene fecha de finalización.
    (program.status === 'finished' ? isDate(program.finishedOn) : (program.status === 'inactive' || program.status === 'active') && program.finishedOn === null);
}

function isProgram(value: unknown, planId: number): value is TrainingProgram {
  return isRecordWithKeys(value, programKeys) && value.planId === planId && hasProgramFields(value);
}

export { isProgram as isTrainingProgram };

function isHistoryEntry(value: unknown): value is ProgramHistoryEntry {
  return isRecordWithKeys(value, [...programKeys, 'planName', 'deleted']) && hasProgramFields(value) &&
    typeof value.planName === 'string' && value.planName.trim().length > 0 && typeof value.deleted === 'boolean' &&
    // El historial solo contiene programas finalizados o eliminados después de usarse.
    (value.status === 'finished' || (value.deleted === true && value.status === 'active'));
}

export { isHistoryEntry as isProgramHistoryEntry };

export function isProgramHistoryDetail(value: unknown, programId: number): value is ProgramHistoryDetail {
  return isRecordWithKeys(value, ['program', 'routines']) && isHistoryEntry(value.program) && value.program.id === programId && Array.isArray(value.routines) &&
    value.routines.every((item: unknown) => {
      if (!isRecordWithKeys(item, ['id', 'programId', 'name', 'description', 'position', 'ready', 'exercises']) || !Array.isArray(item.exercises)) return false;
      const { exercises, ...routine } = item;
      return isTrainingRoutine(routine, programId) && exercises.every((entry: unknown) => isRoutineExercise(entry, routine.id as number));
    });
}

function invalidResponse(): never {
  throw new TrainingProgramError('No se pudo confirmar el resultado: la respuesta del servidor no es válida.');
}

/** El servidor solo devuelve textos propios en conflictos y validaciones; se aceptan si tienen la forma esperada. */
async function serverDetails(response: Response): Promise<{ message: string; fieldErrors: TrainingProgramFieldErrors }> {
  const body: unknown = await response.json().catch(() => null);
  const fieldErrors: TrainingProgramFieldErrors = {};
  if (typeof body !== 'object' || body === null) return { message: '', fieldErrors };
  const { message, fieldErrors: fields } = body as Record<string, unknown>;
  if (typeof fields === 'object' && fields !== null) {
    for (const key of ['name', 'startDate', 'endDate'] as const) {
      const text = (fields as Record<string, unknown>)[key];
      if (typeof text === 'string' && text.length <= 300) fieldErrors[key] = text;
    }
  }
  return { message: typeof message === 'string' && message.length <= 300 ? message : '', fieldErrors };
}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

async function request(path: string, method: Method, expected: number, signal: AbortSignal, body?: unknown): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}/users/students/${path}`, {
      credentials: 'include', method,
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
  } catch {
    throw new TrainingProgramError(method === 'GET' ? 'No se pudo consultar el programa. Revisá la conexión.' : 'No se pudo confirmar el resultado. Se volverá a consultar el programa antes de reintentar.');
  }
  if (!response.ok) {
    const details = response.status === 400 || response.status === 409 ? await serverDetails(response) : { message: '', fieldErrors: {} };
    throw new TrainingProgramError(
      response.status === 400 ? (Object.keys(details.fieldErrors).length ? 'Revisá los datos del programa.' : 'Revisá el nombre y las fechas del programa.') :
        response.status === 401 ? 'Tu sesión venció. Volvé a iniciar sesión.' :
          response.status === 403 ? 'No tenés permiso para acceder al programa de este alumno.' :
            response.status === 404 ? 'El programa ya no está disponible.' :
              response.status === 409 ? details.message || 'El programa cambió de estado. Volvé a consultarlo.' : 'No se pudo completar la operación con el programa. Intentá nuevamente.',
      response.status, details.fieldErrors,
    );
  }
  if (response.status !== expected) invalidResponse();
  if (expected === 204) return null;
  return response.json().catch(() => invalidResponse());
}

function programsPath(studentId: number, planId: number, programId?: number): string {
  if (!isId(studentId) || !isId(planId) || (programId !== undefined && !isId(programId))) throw new TrainingProgramError('Seleccioná un alumno, un plan y un programa válidos.');
  return `${studentId}/plans/${planId}/programs${programId === undefined ? '' : '/' + programId}`;
}

function checkInput(input: TrainingProgramInput) {
  if (Object.keys(getTrainingProgramFieldErrors(input)).length) throw new TrainingProgramError('Revisá los datos del programa.');
}

function matches(saved: TrainingProgram, input: TrainingProgramInput): boolean {
  return saved.name === input.name.trim() && saved.startDate === input.startDate && saved.endDate === input.endDate;
}

export async function getTrainingPrograms(studentId: number, planId: number, signal: AbortSignal): Promise<TrainingProgram[]> {
  const body = await request(programsPath(studentId, planId), 'GET', 200, signal);
  if (!Array.isArray(body) || body.some((program) => !isProgram(program, planId)) || new Set(body.map((program: TrainingProgram) => program.id)).size !== body.length ||
    body.filter((program: TrainingProgram) => program.status === 'active').length > 1) invalidResponse();
  return body as TrainingProgram[];
}

export async function createTrainingProgram(studentId: number, planId: number, input: TrainingProgramInput, signal: AbortSignal): Promise<TrainingProgram> {
  const path = programsPath(studentId, planId);
  checkInput(input);
  const body = await request(path, 'POST', 201, signal, { name: input.name, startDate: input.startDate, endDate: input.endDate });
  if (!isProgram(body, planId) || !matches(body, input) || body.status === 'finished') invalidResponse();
  return body;
}

export async function updateTrainingProgram(studentId: number, planId: number, programId: number, input: TrainingProgramInput, signal: AbortSignal): Promise<TrainingProgram> {
  const path = programsPath(studentId, planId, programId);
  checkInput(input);
  const body = await request(path, 'PUT', 200, signal, { name: input.name, startDate: input.startDate, endDate: input.endDate });
  if (!isProgram(body, planId) || body.id !== programId || !matches(body, input) || body.status === 'finished') invalidResponse();
  return body;
}

export async function finishTrainingProgram(studentId: number, planId: number, programId: number, signal: AbortSignal): Promise<TrainingProgram> {
  const body = await request(programsPath(studentId, planId, programId) + '/finish', 'POST', 200, signal);
  if (!isProgram(body, planId) || body.id !== programId || body.status !== 'finished') invalidResponse();
  return body;
}

export async function renewTrainingProgram(studentId: number, planId: number, programId: number, input: RenewProgramInput, signal: AbortSignal): Promise<RenewProgramResult> {
  const path = programsPath(studentId, planId, programId) + '/renew';
  if ([...input.name.trim()].length < 1 || [...input.name.trim()].length > 200 || !isDate(input.endDate)) throw new TrainingProgramError('Revisá los datos del programa.');
  const body = await request(path, 'POST', 201, signal, { name: input.name, endDate: input.endDate, copyRoutines: input.copyRoutines });
  if (!isRecordWithKeys(body, ['previous', 'program', 'routinesWithoutExercises']) ||
    !isProgram(body.previous, planId) || body.previous.id !== programId || body.previous.status !== 'finished' ||
    !isProgram(body.program, planId) || body.program.status !== 'active' || body.program.name !== input.name.trim() || body.program.endDate !== input.endDate ||
    !Array.isArray(body.routinesWithoutExercises) || body.routinesWithoutExercises.some((name: unknown) => typeof name !== 'string') ||
    (!input.copyRoutines && body.routinesWithoutExercises.length > 0)) invalidResponse();
  return body as unknown as RenewProgramResult;
}

/** US-010: copia un programa activo o finalizado, con sus rutinas, como programa nuevo del mismo alumno. */
export async function copyTrainingProgram(studentId: number, planId: number, programId: number, input: TrainingProgramInput, signal: AbortSignal): Promise<{ program: TrainingProgram; routinesWithoutExercises: string[] }> {
  checkInput(input);
  const body = await request(programsPath(studentId, planId, programId) + '/copy', 'POST', 201, signal, { name: input.name, startDate: input.startDate, endDate: input.endDate });
  if (!isRecordWithKeys(body, ['program', 'routinesWithoutExercises']) || !isProgram(body.program, planId) || body.program.id === programId ||
    !matches(body.program, input) || body.program.status === 'finished' ||
    !Array.isArray(body.routinesWithoutExercises) || body.routinesWithoutExercises.some((name: unknown) => typeof name !== 'string')) invalidResponse();
  return body as unknown as { program: TrainingProgram; routinesWithoutExercises: string[] };
}

export async function deleteTrainingProgram(studentId: number, planId: number, programId: number, signal: AbortSignal): Promise<void> {
  await request(programsPath(studentId, planId, programId), 'DELETE', 204, signal);
}

export async function getProgramHistory(studentId: number, signal: AbortSignal): Promise<ProgramHistoryEntry[]> {
  if (!isId(studentId)) throw new TrainingProgramError('Seleccioná un alumno válido.');
  const body = await request(`${studentId}/program-history`, 'GET', 200, signal);
  if (!Array.isArray(body) || !body.every(isHistoryEntry)) invalidResponse();
  return body;
}

export async function getProgramHistoryDetail(studentId: number, programId: number, signal: AbortSignal): Promise<ProgramHistoryDetail> {
  if (!isId(studentId) || !isId(programId)) throw new TrainingProgramError('Seleccioná un alumno y un programa válidos.');
  const body = await request(`${studentId}/program-history/${programId}`, 'GET', 200, signal);
  if (!isProgramHistoryDetail(body, programId)) invalidResponse();
  return body;
}
