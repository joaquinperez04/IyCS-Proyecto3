import { StudentNoteNotFoundError, validateNoteText, type StudentNote } from '../domain/student-note.js';
import { StudentNoteRepository } from '../domain/student-note.repository.js';
import { TrainingPlans } from './training-plans.js';

/** US-026: notas privadas. Solo el entrenador vinculado accede, y solo a las que él escribió. */
export class StudentNotes {
  constructor(private readonly notes: StudentNoteRepository, private readonly plans: TrainingPlans) {}

  async list(trainerId: number, studentId: number): Promise<StudentNote[]> {
    await this.plans.authorizeStudent(trainerId, studentId);
    return this.notes.list(trainerId, studentId);
  }

  async create(trainerId: number, studentId: number, text: string): Promise<StudentNote> {
    const valid = validateNoteText(text);
    await this.plans.authorizeStudent(trainerId, studentId);
    return this.notes.insert(trainerId, studentId, valid);
  }

  async update(trainerId: number, studentId: number, id: number, text: string): Promise<StudentNote> {
    const valid = validateNoteText(text);
    await this.plans.authorizeStudent(trainerId, studentId);
    const note = await this.notes.update(trainerId, studentId, id, valid);
    if (!note) throw new StudentNoteNotFoundError();
    return note;
  }

  async remove(trainerId: number, studentId: number, id: number): Promise<void> {
    await this.plans.authorizeStudent(trainerId, studentId);
    if (!(await this.notes.remove(trainerId, studentId, id))) throw new StudentNoteNotFoundError();
  }
}
