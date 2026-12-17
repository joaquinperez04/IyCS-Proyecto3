import { apiBaseUrl } from '../api.ts';
import { isRecordWithKeys } from '../validation.ts';
import { isId } from './student-tracking.ts';

/** US-026: nota privada del entrenador sobre un alumno vinculado. */
export interface StudentNote {
  id: number;
  text: string;
  createdAt: string;
  updatedAt: string | null;
}

export const NOTE_MAX_LENGTH = 1000;

export class StudentNoteError extends Error {}

const isInstant = (value: unknown) => typeof value === 'string' && !Number.isNaN(Date.parse(value));

export function isStudentNote(value: unknown): value is StudentNote {
  return isRecordWithKeys(value, ['id', 'text', 'createdAt', 'updatedAt']) && isId(value.id) && typeof value.text === 'string' &&
    isInstant(value.createdAt) && (value.updatedAt === null || isInstant(value.updatedAt));
}

/** Mismo criterio que el servidor: sin espacios en los extremos, entre 1 y 1000 caracteres. */
export function noteTextError(text: string): string {
  const length = [...text.trim()].length;
  return length < 1 ? 'Escribí la nota.' : length > NOTE_MAX_LENGTH ? `La nota puede tener hasta ${NOTE_MAX_LENGTH} caracteres.` : '';
}

const invalid = (): never => { throw new StudentNoteError('No se pudo confirmar el resultado: la respuesta del servidor no es válida.'); };

async function request(studentId: number, path: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE', signal: AbortSignal, body?: unknown): Promise<unknown> {
  if (!isId(studentId)) throw new StudentNoteError('Seleccioná un alumno válido.');
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}/users/students/${studentId}/notes${path}`, {
      credentials: 'include', method,
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
  } catch {
    throw new StudentNoteError(method === 'GET' ? 'No se pudieron consultar las notas. Revisá la conexión.' : 'No se pudo confirmar el resultado. Revisá la conexión.');
  }
  if (!response.ok) {
    throw new StudentNoteError(
      response.status === 400 ? 'Revisá el texto de la nota.' :
        response.status === 401 ? 'Tu sesión venció. Volvé a iniciar sesión.' :
          response.status === 403 ? 'Solo el entrenador vinculado puede ver las notas de este alumno.' :
            response.status === 404 ? 'La nota ya no existe.' : 'No se pudo completar la operación con las notas. Intentá nuevamente.');
  }
  if (method === 'DELETE') return response.status === 204 ? null : invalid();
  return response.json().catch(invalid);
}

export async function getStudentNotes(studentId: number, signal: AbortSignal): Promise<StudentNote[]> {
  const body = await request(studentId, '', 'GET', signal);
  if (!Array.isArray(body) || !body.every(isStudentNote)) invalid();
  return body as StudentNote[];
}

export async function saveStudentNote(studentId: number, noteId: number | null, text: string, signal: AbortSignal): Promise<StudentNote> {
  if (noteTextError(text)) throw new StudentNoteError('Revisá el texto de la nota.');
  const body = await request(studentId, noteId === null ? '' : '/' + noteId, noteId === null ? 'POST' : 'PUT', signal, { text });
  if (!isStudentNote(body) || body.text !== text.trim() || (noteId !== null && body.id !== noteId)) invalid();
  return body as StudentNote;
}

export async function deleteStudentNote(studentId: number, noteId: number, signal: AbortSignal): Promise<void> {
  await request(studentId, '/' + noteId, 'DELETE', signal);
}
