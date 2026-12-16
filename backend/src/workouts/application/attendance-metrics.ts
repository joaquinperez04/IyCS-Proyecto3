import { Clock } from '../../shared/clock.js';
import { WorkoutRepository } from '../domain/workout.repository.js';
import { buildAttendanceReport, parseAttendancePeriod, type AttendanceReport } from '../domain/attendance.js';
import { buildStudentActivity, type StudentActivity } from '../domain/student-activity.js';

/**
 * US-022: el administrador consulta la asistencia de los alumnos por semana y por día y franja horaria.
 * US-027: también la ocupación (alumnos entrenando en cada franja, según inicio y fin) y la duración promedio.
 * La asistencia se registra al iniciar un entrenamiento (`workouts.started_at`); no hay tabla aparte.
 */
export class AttendanceMetrics {
  constructor(private readonly workouts: WorkoutRepository, private readonly clock: Clock) {}

  /** US-029: actividad de los alumnos y alumnos en riesgo de abandono, al día de hoy. */
  async studentActivity(): Promise<StudentActivity> {
    return buildStudentActivity(await this.workouts.studentActivity(), this.clock.today());
  }

  async report(rawFrom: unknown, rawTo: unknown): Promise<AttendanceReport> {
    const period = parseAttendancePeriod(rawFrom, rawTo, this.clock.today());
    const [starts, visits] = await Promise.all([this.workouts.attendanceStarts(period.from, period.to), this.workouts.completedVisits(period.from, period.to)]);
    return buildAttendanceReport(
      starts.map((start) => ({ studentId: start.studentId, date: start.date, hour: this.clock.hourOf(start.firstStartedAt) })),
      period,
      visits.map(({ studentId, date, startedAt, endedAt }) => ({
        studentId, date, startHour: this.clock.hourOf(startedAt),
        endHour: this.clock.hourOf(new Date(Math.max(startedAt.getTime(), endedAt.getTime() - 1))),
        minutes: Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 60_000)),
      })),
    );
  }
}
