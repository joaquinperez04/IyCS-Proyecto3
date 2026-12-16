/** US-026: nota privada del entrenador sobre un alumno vinculado. */
export interface StudentNote {
  id: number;
  text: string;
  createdAt: string;
  /** Última edición; null si nunca se editó. */
  updatedAt: string | null;
}

export const STUDENT_NOTE_MAX_LENGTH = 1000;

export class InvalidStudentNoteError extends Error {}
export class StudentNoteNotFoundError extends Error {
  constructor() {
    super('La nota no existe.');
  }
}

/** El texto se guarda sin espacios sobrantes en los extremos y debe tener entre 1 y 1000 caracteres. */
export function validateNoteText(text: string): string {
  const trimmed = text.trim(), length = [...trimmed].length;
  if (length < 1 || length > STUDENT_NOTE_MAX_LENGTH) throw new InvalidStudentNoteError(`La nota debe tener entre 1 y ${STUDENT_NOTE_MAX_LENGTH} caracteres.`);
  return trimmed;
}
