import { addDays, Clock } from '../../shared/clock.js';
import { TrainerRequestRepository } from '../../users/domain/trainer-request.repository.js';
import { WorkoutRepository } from '../domain/workout.repository.js';
import { buildCompliance, type CompliancePeriod, type StudentCompliance } from '../domain/workout-compliance.js';
import { TrackingAccessError } from './student-tracking.js';

export interface CompliancePeriodRange { days: CompliancePeriod; from: string; to: string }

export interface StudentComplianceSummary {
  studentId: number;
  firstName: string;
  lastName: string;
  compliance: number | null;
  workouts: number;
}

/**
 * US-021: el entrenador consulta el cumplimiento de sus alumnos vinculados en un período que termina hoy.
 * Compara cada serie prescrita de los entrenamientos cerrados contra la prescripción común del ejercicio.
 */
export class TrainerCompliance {
  constructor(
    private readonly workouts: WorkoutRepository,
    private readonly assignments: TrainerRequestRepository,
    private readonly clock: Clock,
  ) {}

  /** Todos los alumnos vinculados, con su cumplimiento del período (null si no entrenaron). */
  async summary(trainerId: number, days: CompliancePeriod): Promise<{ period: CompliancePeriodRange; students: StudentComplianceSummary[] }> {
    const period = this.period(days);
    const students = await this.assignments.findAssignedByTrainer(trainerId);
    const sets = await this.workouts.complianceSets(students.map((student) => student.id), period.from, period.to);
    return {
      period,
      students: students.map((student) => {
        const result = buildCompliance(sets.filter((set) => set.studentId === student.id));
        return { studentId: student.id, firstName: student.firstName, lastName: student.lastName, compliance: result.compliance, workouts: result.workouts.length };
      }),
    };
  }

  /** Detalle por entrenamiento y ejercicio de un alumno vinculado. */
  async student(trainerId: number, studentId: number, days: CompliancePeriod): Promise<StudentCompliance & { period: CompliancePeriodRange }> {
    const assignment = await this.assignments.findAssignment(studentId);
    if (assignment?.trainerId !== trainerId) throw new TrackingAccessError();
    const period = this.period(days);
    return { period, ...buildCompliance(await this.workouts.complianceSets([studentId], period.from, period.to)) };
  }

  private period(days: CompliancePeriod): CompliancePeriodRange {
    const to = this.clock.today();
    return { days, from: addDays(to, 1 - days), to };
  }
}
