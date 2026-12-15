import { UserRepository, type TrainerAccount } from '../domain/user.repository.js';

export class TrainerAccountNotFoundError extends Error {
  constructor() { super('El entrenador no existe.'); }
}

export class TrainerAlreadyDisabledError extends Error {
  constructor() { super('El entrenador ya fue dado de baja.'); }
}

/** US-020: el administrador consulta los entrenadores y los da de baja. */
export class TrainerAccounts {
  constructor(private readonly users: UserRepository, private readonly now: () => Date = () => new Date()) {}

  list(): Promise<TrainerAccount[]> {
    return this.users.findTrainerAccounts();
  }

  /** Deshabilita la cuenta y finaliza sus vinculaciones; los alumnos conservan toda su información. */
  async disable(id: number): Promise<{ endedAssignments: number }> {
    const result = await this.users.disableTrainer(id, this.now());
    if (result.status === 'disabled') return { endedAssignments: result.endedAssignments };
    if (result.status === 'not-found') throw new TrainerAccountNotFoundError();
    throw new TrainerAlreadyDisabledError();
  }
}
