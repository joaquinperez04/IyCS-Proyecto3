import type { TrainingProgram } from './training-program.js';
import type { RoutineExerciseDetails } from './routine-exercise.js';
import type { SavedTrainingRoutine } from './training-routine.repository.js';

export type SavedTrainingProgram = TrainingProgram & { id: number };

/** Programa que ya no es el vigente: finalizado, o eliminado después de haber estado activo. */
export interface ProgramHistoryEntry extends SavedTrainingProgram {
  planName: string;
  deleted: boolean;
}

export interface ProgramRoutineDetails extends SavedTrainingRoutine {
  exercises: RoutineExerciseDetails[];
}

/** Operaciones sobre los programas de un plan bloqueado; todo ocurre en la misma transacción. */
export interface TrainingProgramTransaction {
  /** Programas no eliminados del plan, por fecha de inicio. */
  programs(): Promise<SavedTrainingProgram[]>;
  insert(program: TrainingProgram, activatedAt: Date | null): Promise<SavedTrainingProgram>;
  update(id: number, details: Pick<TrainingProgram, 'name' | 'startDate' | 'endDate'>): Promise<void>;
  activate(id: number, at: Date): Promise<void>;
  finish(id: number, at: Date, on: string): Promise<void>;
  remove(id: number, at: Date): Promise<void>;
  /** Copia rutinas, ejercicios y recomendaciones en su orden; devuelve las rutinas copiadas sin ejercicios. */
  copyRoutines(fromProgramId: number, toProgramId: number): Promise<{ withoutExercises: string[] }>;
}

export abstract class TrainingProgramRepository {
  /** Bloquea el plan no eliminado; si no existe lanza TrainingPlanNotFoundError. */
  abstract withPlan<T>(planId: number, action: (transaction: TrainingProgramTransaction) => Promise<T>): Promise<T>;
  abstract history(studentId: number): Promise<ProgramHistoryEntry[]>;
  abstract historyRoutines(programId: number): Promise<ProgramRoutineDetails[]>;
}
