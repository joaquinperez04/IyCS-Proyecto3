import type { User } from './user.js';

export type SavedUser = User & { id: number };

/** Entrenador tal como lo ve el administrador, con sus alumnos vinculados. */
export interface TrainerAccount {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  availability: string | null;
  disabled: boolean;
  studentCount: number;
  /** US-028: alumnos vinculados que finalizaron un entrenamiento en los últimos 7 días. */
  activeStudents: number;
  /** US-028: alumnos vinculados con el programa activo vencido. */
  expiredPrograms: number;
}

export class EmailAlreadyRegisteredError extends Error {
  constructor() {
    super('Ya existe una cuenta con ese correo electrónico.');
  }
}

/** Operaciones de cuentas que necesita la aplicación, sin conocer TypeORM. */
export abstract class UserRepository {
  abstract findByEmail(email: string): Promise<User | null>;
  abstract findById(id: number): Promise<User | null>;
  /** Solo los entrenadores habilitados, que son los que un alumno puede elegir. */
  abstract findTrainers(): Promise<SavedUser[]>;
  /** `activeSince`: un alumno está activo si su último entrenamiento es posterior; `today`: un programa vence antes. */
  abstract findTrainerAccounts(activeSince: string, today: string): Promise<TrainerAccount[]>;
  abstract save(user: User): Promise<SavedUser>;
  /**
   * Deshabilita al entrenador y, en la misma transacción, finaliza sus vinculaciones, descarta
   * sus solicitudes pendientes y cierra sus sesiones. Los planes de los alumnos no se tocan.
   */
  abstract disableTrainer(id: number, now: Date): Promise<{ status: 'disabled'; endedAssignments: number } | { status: 'not-found' | 'already-disabled' }>;
}
