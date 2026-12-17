import { addDays, Clock } from '../../shared/clock.js';
import { INACTIVE_DAYS } from '../../notifications/domain/follow-up.js';
import { TrainerRequestRepository, type AssignedStudent } from '../domain/trainer-request.repository.js';
import { UserRepository, type TrainerAccount } from '../domain/user.repository.js';

/** US-028: lo que ve el administrador al abrir un entrenador. */
export interface TrainerDetail extends TrainerAccount {
  pendingRequests: number;
  students: AssignedStudent[];
}

export class TrainerAccountNotFoundError extends Error {
  constructor() { super('El entrenador no existe.'); }
}

export class TrainerAlreadyDisabledError extends Error {
  constructor() { super('El entrenador ya fue dado de baja.'); }
}

/** US-020: el administrador consulta los entrenadores y los da de baja. US-028: con su carga y sus alumnos. */
export class TrainerAccounts {
  constructor(private readonly users: UserRepository, private readonly requests: TrainerRequestRepository, private readonly clock: Pick<Clock, 'now' | 'today'>) {}

  list(): Promise<TrainerAccount[]> {
    const today = this.clock.today();
    return this.users.findTrainerAccounts(addDays(today, -INACTIVE_DAYS), today);
  }

  async detail(id: number): Promise<TrainerDetail> {
    const account = (await this.list()).find((trainer) => trainer.id === id);
    if (!account) throw new TrainerAccountNotFoundError();
    const [pending, students] = await Promise.all([this.requests.findPendingByTrainer(id), this.requests.findAssignedByTrainer(id)]);
    return {
      ...account,
      pendingRequests: pending.length,
      students: students.map(({ id: studentId, firstName, lastName, activeProgramEnd, lastWorkoutDate }) =>
        ({ id: studentId, firstName, lastName, activeProgramEnd: activeProgramEnd ?? null, lastWorkoutDate: lastWorkoutDate ?? null })),
    };
  }

  /** Deshabilita la cuenta y finaliza sus vinculaciones; los alumnos conservan toda su información. */
  async disable(id: number): Promise<{ endedAssignments: number }> {
    const result = await this.users.disableTrainer(id, this.clock.now());
    if (result.status === 'disabled') return { endedAssignments: result.endedAssignments };
    if (result.status === 'not-found') throw new TrainerAccountNotFoundError();
    throw new TrainerAlreadyDisabledError();
  }
}
