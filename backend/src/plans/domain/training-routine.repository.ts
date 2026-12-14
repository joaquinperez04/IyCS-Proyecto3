import type { TrainingRoutine } from './training-routine.js';

export type SavedTrainingRoutine = TrainingRoutine & { id: number };

export abstract class TrainingRoutineRepository {
  /** Agrega la rutina al final del programa, todavía no lista. */
  abstract create(programId: number, details: Pick<TrainingRoutine, 'name' | 'description'>): Promise<SavedTrainingRoutine>;
  abstract findByProgram(programId: number): Promise<SavedTrainingRoutine[]>;
  abstract update(id: number, programId: number, details: Pick<TrainingRoutine, 'name' | 'description'>): Promise<SavedTrainingRoutine | null>;
  /** Marca la rutina como lista si tiene ejercicios, con el programa bloqueado. */
  abstract markReady(id: number, programId: number, assertExercises: (count: number) => void): Promise<SavedTrainingRoutine | null>;
  /** Elimina la rutina con sus ejercicios y renumera los días siguientes. */
  abstract remove(id: number, programId: number): Promise<boolean>;
}
