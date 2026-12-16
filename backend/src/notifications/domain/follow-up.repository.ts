import type { FollowUpStudent } from './follow-up.js';

export abstract class FollowUpRepository {
  /** Solicitudes pendientes y alumnos vinculados al entrenador, con su programa vigente y su último entrenamiento. */
  abstract findForTrainer(trainerId: number, today: string): Promise<{ pendingRequests: number; students: FollowUpStudent[] }>;
}
