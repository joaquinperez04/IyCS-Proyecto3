import { Clock } from '../../shared/clock.js';
import { WorkoutRepository } from '../domain/workout.repository.js';
import { buildAttendanceReport, parseAttendancePeriod, type AttendanceReport } from '../domain/attendance.js';

/**
 * US-022: el administrador consulta la asistencia de los alumnos por semana y por día y franja horaria.
 * La asistencia se registra al iniciar un entrenamiento (`workouts.started_at`); no hay tabla aparte.
 */
export class AttendanceMetrics {
  constructor(private readonly workouts: WorkoutRepository, private readonly clock: Clock) {}

  async report(rawFrom: unknown, rawTo: unknown): Promise<AttendanceReport> {
    const period = parseAttendancePeriod(rawFrom, rawTo, this.clock.today());
    const starts = await this.workouts.attendanceStarts(period.from, period.to);
    return buildAttendanceReport(
      starts.map((start) => ({ studentId: start.studentId, date: start.date, hour: this.clock.hourOf(start.firstStartedAt) })),
      period,
    );
  }
}
