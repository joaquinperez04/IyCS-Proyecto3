import type { StudentNote } from './student-note.js';

/** Todas las operaciones se limitan a las notas del par entrenador-alumno. */
export abstract class StudentNoteRepository {
  /** De la más nueva a la más vieja. */
  abstract list(trainerId: number, studentId: number): Promise<StudentNote[]>;
  abstract insert(trainerId: number, studentId: number, text: string): Promise<StudentNote>;
  /** null si la nota no es del par. */
  abstract update(trainerId: number, studentId: number, id: number, text: string): Promise<StudentNote | null>;
  /** false si la nota no es del par. */
  abstract remove(trainerId: number, studentId: number, id: number): Promise<boolean>;
}
