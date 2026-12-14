import { Clock } from '../../shared/clock.js';
import { TrainingPlanRepository, type SavedTrainingPlan } from '../domain/training-plan.repository.js';
import { TrainingProgramRepository, type ProgramHistoryEntry, type SavedTrainingProgram } from '../domain/training-program.repository.js';
import { TrainingRoutineRepository, type SavedTrainingRoutine } from '../domain/training-routine.repository.js';
import { TrainingRoutineNotFoundError } from '../domain/training-routine.js';
import { TrainingPlanNotFoundError } from '../domain/training-plan.js';
import { RoutineExerciseRepository } from '../domain/routine-exercise.repository.js';
import { activateDueProgram, historyProgramOf, publicHistoryEntry, publicProgram } from './training-programs.js';
import { publicRoutine } from './training-routines.js';

export interface StudentPlanningView {
  plan: SavedTrainingPlan | null;
  program: SavedTrainingProgram | null;
  routines: SavedTrainingRoutine[];
}

/** La consulta propia depende de la identidad del alumno, no de un vínculo con un entrenador. */
export class StudentPlanning {
  constructor(
    private readonly plans: TrainingPlanRepository,
    private readonly programs: TrainingProgramRepository,
    private readonly routines: TrainingRoutineRepository,
    private readonly entries: RoutineExerciseRepository,
    private readonly clock: Clock,
  ) {}

  /** Plan vigente y su programa activo; los inactivos todavía no forman parte de la planificación disponible. */
  async get(studentId: number): Promise<StudentPlanningView> {
    const plan = (await this.plans.findByStudent(studentId))[0];
    if (!plan) return { plan: null, program: null, routines: [] };
    const { id, name, objective } = plan;
    const publicPlan = { id, studentId, name, objective };
    let programs: SavedTrainingProgram[];
    try {
      programs = await this.programs.withPlan(id, (transaction) => activateDueProgram(transaction, this.clock));
    } catch (error: unknown) {
      // El plan pudo eliminarse entre ambas consultas: el alumno queda sin planificación vigente.
      if (error instanceof TrainingPlanNotFoundError) return { plan: null, program: null, routines: [] };
      throw error;
    }
    const active = programs.find((program) => program.status === 'active');
    if (!active) return { plan: publicPlan, program: null, routines: [] };
    return {
      plan: publicPlan,
      program: publicProgram(active),
      routines: (await this.routines.findByProgram(active.id)).map(publicRoutine),
    };
  }

  async getRoutine(studentId: number, routineId: number) {
    const planning = await this.get(studentId);
    const routine = planning.routines.find(item => item.id === routineId);
    if (!routine) throw new TrainingRoutineNotFoundError();
    const exercises = (await this.entries.list(routineId)).map(({ id, routineId, exerciseId, setCount, measurementType, recommendedRepetitions, recommendedDurationSeconds, recommendedWeightKg, restSeconds, recommendedRir, exercise }) => ({
      id, routineId, exerciseId, setCount, measurementType, recommendedRepetitions, recommendedDurationSeconds, recommendedWeightKg, restSeconds, recommendedRir,
      exercise: { id: exercise.id, name: exercise.name, bodyPart: exercise.bodyPart, equipment: exercise.equipment, target: exercise.target, instructions: exercise.instructions },
    }));
    return { routine, exercises };
  }

  /** Programas finalizados o eliminados después de usarse, de cualquiera de sus planes. */
  async history(studentId: number): Promise<ProgramHistoryEntry[]> {
    return (await this.programs.history(studentId)).map(publicHistoryEntry);
  }

  historyProgram(studentId: number, programId: number) {
    return historyProgramOf(this.programs, studentId, programId);
  }
}
