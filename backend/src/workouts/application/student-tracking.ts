import { TrainerRequestRepository } from '../../users/domain/trainer-request.repository.js';
import { WorkoutRepository } from '../domain/workout.repository.js';
import { WorkoutNotFoundError, type Workout, type WorkoutSummary } from '../domain/workout.js';
import { buildProgress, type ExerciseProgress } from '../domain/workout-progress.js';
import { historyWithRecords } from './workouts.js';

/** El entrenador no está vinculado al alumno consultado. */
export class TrackingAccessError extends Error {
  constructor() {
    super('No tenés permiso para ver el seguimiento de este alumno.');
  }
}

/**
 * US-008: el entrenador sigue a sus alumnos vinculados con sus entrenamientos realizados y su progreso.
 * Reutiliza las mismas lecturas y cálculos que ve el alumno (US-016 y US-017). El vínculo se verifica en
 * cada consulta: al desvincularse, el entrenador pierde el acceso.
 */
export class StudentTracking {
  constructor(
    private readonly workouts: WorkoutRepository,
    private readonly assignments: TrainerRequestRepository,
  ) {}

  async history(trainerId: number, studentId: number): Promise<WorkoutSummary[]> {
    await this.authorize(trainerId, studentId);
    return historyWithRecords(this.workouts, studentId);
  }

  /** Solo entrenamientos cerrados: el que está en curso es del alumno hasta que lo termine. */
  async get(trainerId: number, studentId: number, workoutId: number): Promise<Workout> {
    await this.authorize(trainerId, studentId);
    const workout = await this.workouts.find(studentId, workoutId);
    if (!workout || workout.status === 'in_progress') throw new WorkoutNotFoundError();
    return workout;
  }

  async progress(trainerId: number, studentId: number): Promise<ExerciseProgress[]> {
    await this.authorize(trainerId, studentId);
    return buildProgress(await this.workouts.progressSets(studentId));
  }

  private async authorize(trainerId: number, studentId: number): Promise<void> {
    const assignment = await this.assignments.findAssignment(studentId);
    if (assignment?.trainerId !== trainerId) throw new TrackingAccessError();
  }
}
