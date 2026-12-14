import { ExerciseRepository } from '../domain/exercise.repository.js';
import {
  ExerciseInUseError, ExerciseNotFoundError, normalizeExerciseInput, publicExercise,
  type ExerciseInput, type ExerciseSearch, type PublicExercise,
} from '../domain/exercise.js';

export class ExerciseCatalog {
  constructor(private readonly exercises: ExerciseRepository) {}
  search(search: ExerciseSearch) { return this.exercises.search(search); }

  async create(input: ExerciseInput): Promise<PublicExercise> {
    return publicExercise(await this.exercises.create(normalizeExerciseInput(input)));
  }

  /** Cambia la información general; las indicaciones de cada rutina no se modifican. */
  async update(id: number, input: ExerciseInput): Promise<PublicExercise> {
    const updated = await this.exercises.update(id, normalizeExerciseInput(input));
    if (!updated) throw new ExerciseNotFoundError();
    return publicExercise(updated);
  }

  async remove(id: number): Promise<void> {
    const result = await this.exercises.remove(id);
    if (result === 'not-found') throw new ExerciseNotFoundError();
    if (result === 'in-use') throw new ExerciseInUseError();
  }
}
