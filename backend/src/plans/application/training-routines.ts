import { TrainingPrograms } from './training-programs.js';
import { assertCanBeReady, validateTrainingRoutine, TrainingProgramNotFoundError, TrainingRoutineNotFoundError, type TrainingRoutineInput } from '../domain/training-routine.js';
import { TrainingRoutineRepository, type SavedTrainingRoutine } from '../domain/training-routine.repository.js';

export function publicRoutine({ id, programId, name, description, position, ready }: SavedTrainingRoutine): SavedTrainingRoutine {
  return { id, programId, name, description, position, ready };
}

export class TrainingRoutines {
  constructor(private readonly routines: TrainingRoutineRepository, private readonly programs: TrainingPrograms) {}

  async list(trainerId: number, studentId: number, planId: number, programId: number): Promise<SavedTrainingRoutine[]> {
    await this.authorize(trainerId, studentId, planId, programId);
    return (await this.routines.findByProgram(programId)).map(publicRoutine);
  }

  async create(trainerId: number, studentId: number, planId: number, programId: number, input: TrainingRoutineInput): Promise<SavedTrainingRoutine> {
    await this.authorize(trainerId, studentId, planId, programId);
    return publicRoutine(await this.routines.create(programId, validateTrainingRoutine(input)));
  }

  async update(trainerId: number, studentId: number, planId: number, programId: number, id: number, input: TrainingRoutineInput): Promise<SavedTrainingRoutine> {
    await this.authorize(trainerId, studentId, planId, programId);
    const saved = await this.routines.update(id, programId, validateTrainingRoutine(input));
    if (!saved) throw new TrainingRoutineNotFoundError();
    return publicRoutine(saved);
  }

  async markReady(trainerId: number, studentId: number, planId: number, programId: number, id: number): Promise<SavedTrainingRoutine> {
    await this.authorize(trainerId, studentId, planId, programId);
    const saved = await this.routines.markReady(id, programId, assertCanBeReady);
    if (!saved) throw new TrainingRoutineNotFoundError();
    return publicRoutine(saved);
  }

  async remove(trainerId: number, studentId: number, planId: number, programId: number, id: number): Promise<void> {
    await this.authorize(trainerId, studentId, planId, programId);
    if (!await this.routines.remove(id, programId)) throw new TrainingRoutineNotFoundError();
  }

  private async authorize(trainerId: number, studentId: number, planId: number, programId: number): Promise<void> {
    if (!(await this.programs.list(trainerId, studentId, planId)).some((program) => program.id === programId)) throw new TrainingProgramNotFoundError();
  }
}
