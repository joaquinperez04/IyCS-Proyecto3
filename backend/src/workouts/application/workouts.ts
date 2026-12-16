import { Clock } from '../../shared/clock.js';
import { StudentPlanning } from '../../plans/application/student-planning.js';
import {
  assertCanStart, assertInProgress, validateComment, validateSetRecord, WorkoutConflictError, WorkoutNotFoundError,
  WorkoutRoutineNotFoundError, WorkoutSetNotFoundError, type Workout, type WorkoutSetInput, type WorkoutSummary,
} from '../domain/workout.js';
import { WorkoutRepository, type WorkoutsToday, type WorkoutTransaction } from '../domain/workout.repository.js';
import { buildProgress, personalRecordCounts, type ExerciseProgress } from '../domain/workout-progress.js';

/** US-016: historial con la cantidad de PR de cada entrenamiento; lo usan el alumno y su entrenador. */
export async function historyWithRecords(workouts: WorkoutRepository, studentId: number): Promise<WorkoutSummary[]> {
  const [list, sets] = await Promise.all([workouts.history(studentId), workouts.progressSets(studentId)]);
  const records = personalRecordCounts(sets);
  return list.map((workout) => ({ ...workout, personalRecords: records.get(workout.id) ?? 0 }));
}

/** Horas sin registrar series tras las que un entrenamiento abierto se cierra solo. */
export const IDLE_HOURS = 3;

/** US-015: el alumno registra la ejecución de una rutina de su programa activo. */
export class Workouts {
  constructor(
    private readonly workouts: WorkoutRepository,
    private readonly planning: StudentPlanning,
    private readonly clock: Clock,
  ) {}

  today(studentId: number): Promise<WorkoutsToday> {
    return this.workouts.today(studentId, this.clock.today());
  }

  /**
   * US-016: historial de entrenamientos finalizados. Incluye los de programas
   * finalizados o eliminados: cada entrenamiento conserva su copia de la rutina.
   */
  history(studentId: number): Promise<WorkoutSummary[]> {
    return historyWithRecords(this.workouts, studentId);
  }

  /** US-017: evolución por ejercicio a partir de las series realizadas en entrenamientos cerrados. */
  async progress(studentId: number): Promise<ExerciseProgress[]> {
    return buildProgress(await this.workouts.progressSets(studentId));
  }

  async get(studentId: number, workoutId: number): Promise<Workout> {
    const workout = await this.workouts.find(studentId, workoutId);
    if (!workout) throw new WorkoutNotFoundError();
    return workout;
  }

  async start(studentId: number, routineId: number): Promise<Workout> {
    // Igual que al consultar la planificación: el programa que llegó a su fecha se activa antes de usarse.
    const { program } = await this.planning.get(studentId);
    const today = this.clock.today();
    const id = await this.workouts.withStudent(studentId, async (transaction) => {
      // Sin entrenador se sigue entrenando con el programa activo, pero no después de su fin: nadie lo renovaría.
      if (!await transaction.hasTrainer() && !(program && program.endDate >= today)) throw new WorkoutConflictError('program-ended');
      if (await transaction.hasInProgress()) throw new WorkoutConflictError('in-progress');
      const source = await transaction.activeRoutine(routineId);
      if (!source) throw new WorkoutRoutineNotFoundError();
      assertCanStart(source);
      if (await transaction.completedOn(routineId, today)) throw new WorkoutConflictError('completed-today');
      return transaction.insert(source, today, this.clock.now());
    });
    return this.get(studentId, id);
  }

  recordSet(studentId: number, workoutId: number, setId: number, input: WorkoutSetInput): Promise<Workout> {
    return this.write(studentId, workoutId, async (transaction) => {
      const set = await transaction.findSet(setId);
      if (!set) throw new WorkoutSetNotFoundError();
      await transaction.updateSet(setId, validateSetRecord(set.measurementType, input, set.extra), this.clock.now());
    });
  }

  /** Serie realizada además de las prescritas: no cambia la cantidad prescrita. */
  addSet(studentId: number, workoutId: number, workoutExerciseId: number, input: WorkoutSetInput): Promise<Workout> {
    return this.write(studentId, workoutId, async (transaction) => {
      const exercise = await transaction.findExercise(workoutExerciseId);
      if (!exercise) throw new WorkoutSetNotFoundError();
      await transaction.addSet(exercise.id, validateSetRecord(exercise.measurementType, { ...input, status: 'done' }, true), this.clock.now());
    });
  }

  removeSet(studentId: number, workoutId: number, setId: number): Promise<Workout> {
    return this.write(studentId, workoutId, async (transaction) => {
      const set = await transaction.findSet(setId);
      if (!set) throw new WorkoutSetNotFoundError();
      // Las series prescritas no se quitan: se marcan como no realizadas.
      if (!set.extra) throw new WorkoutConflictError('not-extra');
      await transaction.removeSet(set);
    });
  }

  comment(studentId: number, workoutId: number, value: unknown): Promise<Workout> {
    const comment = validateComment(value);
    return this.write(studentId, workoutId, (transaction) => transaction.setComment(comment));
  }

  /** US-015: comentario sobre un ejercicio del entrenamiento, con las mismas reglas que el general. */
  exerciseComment(studentId: number, workoutId: number, workoutExerciseId: number, value: unknown): Promise<Workout> {
    const comment = validateComment(value);
    return this.write(studentId, workoutId, async (transaction) => {
      if (!await transaction.findExercise(workoutExerciseId)) throw new WorkoutSetNotFoundError();
      await transaction.setExerciseComment(workoutExerciseId, comment);
    });
  }

  /** Finalizar exige al menos una serie realizada; sin ninguna, el alumno descarta el entrenamiento. */
  complete(studentId: number, workoutId: number): Promise<Workout> {
    return this.write(studentId, workoutId, async (transaction) => {
      if (!await transaction.hasDoneSets()) throw new WorkoutConflictError('nothing-done');
      await transaction.complete(this.clock.now());
    });
  }

  /** Descartar borra el entrenamiento: no cuenta en el historial ni en las métricas, y la rutina se puede volver a empezar. */
  async discard(studentId: number, workoutId: number): Promise<void> {
    await this.workouts.withWorkout(studentId, workoutId, async (transaction) => {
      assertInProgress(transaction);
      await transaction.discard();
    });
  }

  /** Cierra los entrenamientos que quedaron abiertos sin querer. */
  closeIdle(): Promise<number> {
    return this.workouts.closeIdle(new Date(this.clock.now().getTime() - IDLE_HOURS * 3_600_000));
  }

  /** Toda modificación exige que el entrenamiento propio siga en curso, bajo su bloqueo. */
  private async write(studentId: number, workoutId: number, action: (transaction: WorkoutTransaction) => Promise<void>): Promise<Workout> {
    await this.workouts.withWorkout(studentId, workoutId, async (transaction) => {
      assertInProgress(transaction);
      await action(transaction);
    });
    return this.get(studentId, workoutId);
  }
}
