import type { Exercise, ExerciseInput, ExercisePage, ExerciseSearch } from './exercise.js';

export abstract class ExerciseRepository {
  abstract search(search: ExerciseSearch): Promise<ExercisePage>;
  abstract findById(id: number): Promise<Exercise | null>;
  abstract create(input: ExerciseInput): Promise<Exercise>;
  /** Devuelve null si el ejercicio no existe. */
  abstract update(id: number, input: ExerciseInput): Promise<Exercise | null>;
  /** Elimina solo si ninguna rutina lo utiliza. */
  abstract remove(id: number): Promise<'removed' | 'not-found' | 'in-use'>;
}
