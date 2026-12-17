import type { StudentActivityRow } from './student-activity.js';
import type { MeasurementType } from '../../plans/domain/routine-exercise.js';
import type { Workout, WorkoutSetRecord, WorkoutSourceRoutine, WorkoutStatus, WorkoutSummary } from './workout.js';
import type { ProgressSet } from './workout-progress.js';
import type { ComplianceSet } from './workout-compliance.js';

export interface WorkoutsToday {
  /** El entrenamiento en curso, aunque se haya iniciado otro día: el alumno debe poder retomarlo. */
  inProgress: Workout | null;
  /** Rutinas ya completadas hoy: no se pueden volver a completar en el día. */
  completedRoutineIds: number[];
}

/** Operaciones para iniciar un entrenamiento con el alumno bloqueado. */
export interface WorkoutStartTransaction {
  hasTrainer(): Promise<boolean>;
  hasInProgress(): Promise<boolean>;
  /** La rutina en el programa activo del plan vigente del alumno, con sus ejercicios en orden; null si no está. */
  activeRoutine(routineId: number): Promise<WorkoutSourceRoutine | null>;
  completedOn(routineId: number, date: string): Promise<boolean>;
  /** Guarda la copia de la planificación con sus series prescritas pendientes y devuelve el id. */
  insert(source: WorkoutSourceRoutine, date: string, startedAt: Date): Promise<number>;
}

export interface LockedWorkoutSet {
  id: number;
  workoutExerciseId: number;
  setNumber: number;
  extra: boolean;
  measurementType: MeasurementType;
}

/** Operaciones sobre un entrenamiento propio bloqueado. */
export interface WorkoutTransaction {
  readonly status: WorkoutStatus;
  findSet(setId: number): Promise<LockedWorkoutSet | null>;
  findExercise(workoutExerciseId: number): Promise<{ id: number; measurementType: MeasurementType } | null>;
  /** `recordedAt` es cuándo se registró; una serie que vuelve a pendiente no lo conserva. */
  updateSet(setId: number, record: WorkoutSetRecord, recordedAt: Date): Promise<void>;
  /** Agrega una serie al final del ejercicio. */
  addSet(workoutExerciseId: number, record: WorkoutSetRecord, recordedAt: Date): Promise<void>;
  /** Quita la serie y renumera las siguientes del mismo ejercicio. */
  removeSet(set: LockedWorkoutSet): Promise<void>;
  setComment(comment: string | null): Promise<void>;
  setExerciseComment(workoutExerciseId: number, comment: string | null): Promise<void>;
  hasDoneSets(): Promise<boolean>;
  /** Finaliza el entrenamiento: las series pendientes pasan a no realizadas. */
  complete(endedAt: Date): Promise<void>;
  /** Borra el entrenamiento con sus ejercicios y series: no queda registro. */
  discard(): Promise<void>;
}

export abstract class WorkoutRepository {
  abstract withStudent<T>(studentId: number, action: (transaction: WorkoutStartTransaction) => Promise<T>): Promise<T>;
  /** Bloquea el entrenamiento si pertenece al alumno; si no, lanza WorkoutNotFoundError. */
  abstract withWorkout<T>(studentId: number, workoutId: number, action: (transaction: WorkoutTransaction) => Promise<T>): Promise<T>;
  abstract find(studentId: number, workoutId: number): Promise<Workout | null>;
  abstract today(studentId: number, date: string): Promise<WorkoutsToday>;
  /** US-016: entrenamientos cerrados del alumno, del más reciente al más antiguo. */
  abstract history(studentId: number): Promise<Omit<WorkoutSummary, 'personalRecords'>[]>;
  /** US-017: series realizadas de los entrenamientos cerrados del alumno. */
  abstract progressSets(studentId: number): Promise<ProgressSet[]>;
  /** US-021: series prescritas de los entrenamientos cerrados de los alumnos entre dos fechas inclusive. */
  abstract complianceSets(studentIds: number[], from: string, to: string): Promise<ComplianceSet[]>;
  /**
   * Cierra los entrenamientos en curso sin actividad desde `idleSince` (última serie registrada o, si no hay, el inicio):
   * con alguna serie realizada se finalizan a la hora de la última; sin ninguna se descartan. Devuelve cuántos cerró.
   */
  abstract closeIdle(idleSince: Date): Promise<number>;
  /** US-022: primer inicio de cada alumno por día entre dos fechas inclusive, solo de entrenamientos finalizados. */
  abstract attendanceStarts(from: string, to: string): Promise<{ studentId: number; date: string; firstStartedAt: Date }[]>;
  /** US-029: alumnos habilitados con su entrenador y su último entrenamiento finalizado. */
  abstract studentActivity(): Promise<StudentActivityRow[]>;
  /** US-030: ejercicios realizados en entrenamientos finalizados del período, con su equipamiento y la hora de su primera serie hecha. */
  abstract equipmentUses(from: string, to: string): Promise<{ equipment: string; date: string; usedAt: Date }[]>;
  /** US-027: entrenamientos finalizados de alumnos en el período, con inicio y fin. */
  abstract completedVisits(from: string, to: string): Promise<{ studentId: number; date: string; startedAt: Date; endedAt: Date }[]>;
}
