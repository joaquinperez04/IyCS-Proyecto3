import { TrainerRequestRepository, type AssignedStudent } from '../domain/trainer-request.repository.js';

/** Expone la identidad pública de los alumnos vinculados y el estado que se ve en «Mis alumnos». */
export class ListAssignedStudents {
  constructor(private readonly requests: TrainerRequestRepository) {}

  async execute(trainerId: number): Promise<AssignedStudent[]> {
    const students = await this.requests.findAssignedByTrainer(trainerId);
    return students.map(({ id, firstName, lastName, activeProgramEnd, lastWorkoutDate }) =>
      ({ id, firstName, lastName, activeProgramEnd: activeProgramEnd ?? null, lastWorkoutDate: lastWorkoutDate ?? null }));
  }
}
