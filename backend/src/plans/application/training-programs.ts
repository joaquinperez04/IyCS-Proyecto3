import { Clock } from '../../shared/clock.js';
import { TrainingPlans } from './training-plans.js';
import { TrainingPlanNotFoundError } from '../domain/training-plan.js';
import {
  assertActive, assertDeletable, assertEditable, assertNoOverlap, createTrainingProgram, programToActivate,
  TrainingProgramStateError, validateTrainingProgram, type TrainingProgramInput,
} from '../domain/training-program.js';
import { TrainingProgramNotFoundError } from '../domain/training-routine.js';
import {
  TrainingProgramRepository, type ProgramHistoryEntry, type ProgramRoutineDetails, type SavedTrainingProgram,
  type TrainingProgramTransaction,
} from '../domain/training-program.repository.js';

export interface RenewTrainingProgramInput { name: string; endDate: string; copyRoutines: boolean }
export interface RenewedTrainingProgram { previous: SavedTrainingProgram; program: SavedTrainingProgram; routinesWithoutExercises: string[] }
export interface CopiedTrainingProgram { program: SavedTrainingProgram; routinesWithoutExercises: string[] }

export function publicProgram({ id, planId, name, startDate, endDate, status, finishedOn }: SavedTrainingProgram): SavedTrainingProgram {
  return { id, planId, name, startDate, endDate, status, finishedOn };
}

export function publicHistoryEntry(entry: ProgramHistoryEntry): ProgramHistoryEntry {
  return { ...publicProgram(entry), planName: entry.planName, deleted: entry.deleted };
}

/**
 * Activa, dentro de la transacción del plan, el programa inactivo que ya llegó a su fecha si no hay
 * otro activo. Se ejecuta en cada acceso, así el estado siempre refleja el día del gimnasio.
 */
export async function activateDueProgram(transaction: TrainingProgramTransaction, clock: Clock): Promise<SavedTrainingProgram[]> {
  const programs = await transaction.programs();
  const due = programToActivate(programs, clock.today());
  if (!due) return programs;
  await transaction.activate(due.id, clock.now());
  return programs.map((program) => program.id === due.id ? { ...program, status: 'active' } : program);
}

export class TrainingPrograms {
  constructor(private readonly programs: TrainingProgramRepository, private readonly plans: TrainingPlans, private readonly clock: Clock) {}

  async list(trainerId: number, studentId: number, planId: number): Promise<SavedTrainingProgram[]> {
    await this.authorize(trainerId, studentId, planId);
    return (await this.programs.withPlan(planId, (transaction) => activateDueProgram(transaction, this.clock))).map(publicProgram);
  }

  async create(trainerId: number, studentId: number, planId: number, input: TrainingProgramInput): Promise<SavedTrainingProgram> {
    await this.authorize(trainerId, studentId, planId);
    const program = createTrainingProgram(planId, input);
    return this.programs.withPlan(planId, async (transaction) => {
      assertNoOverlap(program, await activateDueProgram(transaction, this.clock));
      const saved = await transaction.insert(program, null);
      // Un inicio de hoy o pasado se activa en el acto si el plan no tiene otro activo.
      const programs = await activateDueProgram(transaction, this.clock);
      return publicProgram(programs.find((item) => item.id === saved.id)!);
    });
  }

  async update(trainerId: number, studentId: number, planId: number, id: number, input: TrainingProgramInput): Promise<SavedTrainingProgram> {
    await this.authorize(trainerId, studentId, planId);
    const details = validateTrainingProgram(input);
    return this.programs.withPlan(planId, async (transaction) => {
      const programs = await activateDueProgram(transaction, this.clock);
      const program = this.find(programs, id);
      assertEditable(program, details);
      assertNoOverlap({ id, ...details }, programs);
      await transaction.update(id, details);
      const updated = await activateDueProgram(transaction, this.clock);
      return publicProgram(this.find(updated, id));
    });
  }

  async finish(trainerId: number, studentId: number, planId: number, id: number): Promise<SavedTrainingProgram> {
    await this.authorize(trainerId, studentId, planId);
    return this.programs.withPlan(planId, async (transaction) => {
      const program = this.find(await activateDueProgram(transaction, this.clock), id);
      assertActive(program, 'finalizar');
      await transaction.finish(id, this.clock.now(), this.clock.today());
      // Si había un programa esperando su turno, empieza en el mismo momento.
      return publicProgram(this.find(await activateDueProgram(transaction, this.clock), id));
    });
  }

  async renew(trainerId: number, studentId: number, planId: number, id: number, input: RenewTrainingProgramInput): Promise<RenewedTrainingProgram> {
    await this.authorize(trainerId, studentId, planId);
    const today = this.clock.today();
    const replacement = createTrainingProgram(planId, { name: input.name, startDate: today, endDate: input.endDate });
    return this.programs.withPlan(planId, async (transaction) => {
      const previous = this.find(await activateDueProgram(transaction, this.clock), id);
      assertActive(previous, 'renovar');
      const now = this.clock.now();
      // Finalizar primero libera la restricción de un único programa activo por plan.
      await transaction.finish(id, now, today);
      const programs = await transaction.programs();
      assertNoOverlap(replacement, programs);
      const saved = await transaction.insert({ ...replacement, status: 'active' }, now);
      const copied = input.copyRoutines ? await transaction.copyRoutines(id, saved.id) : { withoutExercises: [] };
      return {
        previous: publicProgram(this.find(programs, id)),
        program: publicProgram(saved),
        routinesWithoutExercises: copied.withoutExercises,
      };
    });
  }

  /**
   * US-010: copia un programa activo o finalizado del mismo plan como programa nuevo, con sus rutinas.
   * Queda inactivo hasta su fecha, salvo que empiece hoy o antes y el plan no tenga otro activo.
   */
  async copy(trainerId: number, studentId: number, planId: number, id: number, input: TrainingProgramInput): Promise<CopiedTrainingProgram> {
    await this.authorize(trainerId, studentId, planId);
    const program = createTrainingProgram(planId, input);
    return this.programs.withPlan(planId, async (transaction) => {
      const programs = await activateDueProgram(transaction, this.clock);
      if (this.find(programs, id).status === 'inactive') throw new TrainingProgramStateError('Solo se puede copiar un programa activo o finalizado.');
      assertNoOverlap(program, programs);
      const saved = await transaction.insert(program, null);
      const copied = await transaction.copyRoutines(id, saved.id);
      return { program: publicProgram(this.find(await activateDueProgram(transaction, this.clock), saved.id)), routinesWithoutExercises: copied.withoutExercises };
    });
  }

  async remove(trainerId: number, studentId: number, planId: number, id: number): Promise<void> {
    await this.authorize(trainerId, studentId, planId);
    await this.programs.withPlan(planId, async (transaction) => {
      const program = this.find(await activateDueProgram(transaction, this.clock), id);
      assertDeletable(program);
      await transaction.remove(id, this.clock.now());
      // Sin el activo, corresponde activar el siguiente que ya llegó a su fecha.
      await activateDueProgram(transaction, this.clock);
    });
  }

  async history(trainerId: number, studentId: number): Promise<ProgramHistoryEntry[]> {
    await this.plans.authorizeStudent(trainerId, studentId);
    return (await this.programs.history(studentId)).map(publicHistoryEntry);
  }

  async historyProgram(trainerId: number, studentId: number, programId: number): Promise<{ program: ProgramHistoryEntry; routines: ProgramRoutineDetails[] }> {
    await this.plans.authorizeStudent(trainerId, studentId);
    return historyProgramOf(this.programs, studentId, programId);
  }

  private find(programs: SavedTrainingProgram[], id: number): SavedTrainingProgram {
    const program = programs.find((item) => item.id === id);
    if (!program) throw new TrainingProgramNotFoundError();
    return program;
  }

  private async authorize(trainerId: number, studentId: number, planId: number): Promise<void> {
    if (!(await this.plans.list(trainerId, studentId)).some((plan) => plan.id === planId)) throw new TrainingPlanNotFoundError();
  }
}

/** Consulta de solo lectura de un programa del historial del alumno, con sus rutinas y ejercicios. */
export async function historyProgramOf(programs: TrainingProgramRepository, studentId: number, programId: number) {
  const program = (await programs.history(studentId)).find((entry) => entry.id === programId);
  if (!program) throw new TrainingProgramNotFoundError();
  return { program: publicHistoryEntry(program), routines: await programs.historyRoutines(programId) };
}
