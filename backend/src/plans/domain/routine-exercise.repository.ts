import type { RoutineExerciseDetails, RoutineExerciseInput } from './routine-exercise.js';

export abstract class RoutineExerciseRepository {
  abstract list(routineId: number): Promise<RoutineExerciseDetails[]>;
  abstract save(routineId: number, exerciseId: number, input: RoutineExerciseInput): Promise<RoutineExerciseDetails>;
  abstract update(routineId: number, id: number, input: RoutineExerciseInput): Promise<RoutineExerciseDetails | null>;
  /**
   * Quita el ejercicio de la rutina sin tocar el catálogo. Si era el último, la rutina deja de estar lista.
   * Devuelve null si el ejercicio no está en la rutina.
   */
  abstract remove(routineId: number, id: number): Promise<{ noLongerReady: boolean } | null>;
}
