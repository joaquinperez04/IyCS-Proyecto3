import { Clock } from '../../shared/clock.js';
import { buildFollowUp, type FollowUp } from '../domain/follow-up.js';
import { FollowUpRepository } from '../domain/follow-up.repository.js';

/** US-024: avisos de seguimiento. Como los de vencimiento, se calculan al consultar con la fecha del gimnasio. */
export class FollowUpAlerts {
  constructor(private readonly repository: FollowUpRepository, private readonly clock: Clock) {}

  async get(trainerId: number): Promise<FollowUp> {
    const today = this.clock.today();
    const { pendingRequests, students } = await this.repository.findForTrainer(trainerId, today);
    return buildFollowUp(pendingRequests, students, today);
  }
}
