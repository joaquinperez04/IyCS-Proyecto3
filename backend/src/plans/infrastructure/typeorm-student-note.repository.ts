import type { DataSource } from 'typeorm';
import type { StudentNote } from '../domain/student-note.js';
import { StudentNoteRepository } from '../domain/student-note.repository.js';

const COLUMNS = 'id, text, created_at AS createdAt, updated_at AS updatedAt';

const toNote = (row: Record<string, unknown>): StudentNote => ({
  id: row.id as number, text: row.text as string, createdAt: (row.createdAt as Date).toISOString(),
  updatedAt: row.updatedAt ? (row.updatedAt as Date).toISOString() : null,
});

export class TypeOrmStudentNoteRepository extends StudentNoteRepository {
  constructor(private readonly db: DataSource) {
    super();
  }

  async list(trainerId: number, studentId: number): Promise<StudentNote[]> {
    const rows: Record<string, unknown>[] = await this.db.query(
      `SELECT ${COLUMNS} FROM student_notes WHERE trainer_id = ? AND student_id = ? ORDER BY created_at DESC, id DESC`, [trainerId, studentId]);
    return rows.map(toNote);
  }

  async insert(trainerId: number, studentId: number, text: string): Promise<StudentNote> {
    const { insertId } = await this.db.query('INSERT INTO student_notes (trainer_id, student_id, text) VALUES (?, ?, ?)', [trainerId, studentId, text]);
    return (await this.find(trainerId, studentId, insertId))!;
  }

  async update(trainerId: number, studentId: number, id: number, text: string): Promise<StudentNote | null> {
    // updated_at cambia solo si el texto cambia (BINARY: también mayúsculas y tildes). MySQL asigna en orden, así que compara con el texto anterior.
    await this.db.query(
      'UPDATE student_notes SET updated_at = IF(BINARY text = ?, updated_at, CURRENT_TIMESTAMP(3)), text = ? WHERE id = ? AND trainer_id = ? AND student_id = ?',
      [text, text, id, trainerId, studentId]);
    return this.find(trainerId, studentId, id);
  }

  async remove(trainerId: number, studentId: number, id: number): Promise<boolean> {
    const result: { affectedRows: number } = await this.db.query(
      'DELETE FROM student_notes WHERE id = ? AND trainer_id = ? AND student_id = ?', [id, trainerId, studentId]);
    return result.affectedRows > 0;
  }

  private async find(trainerId: number, studentId: number, id: number): Promise<StudentNote | null> {
    const [row] = await this.db.query(`SELECT ${COLUMNS} FROM student_notes WHERE id = ? AND trainer_id = ? AND student_id = ?`, [id, trainerId, studentId]);
    return row ? toNote(row) : null;
  }
}
