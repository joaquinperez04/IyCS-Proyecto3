import { Controller, ForbiddenException, Get, Inject, InternalServerErrorException, NotFoundException, Param, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { RequireRole, RoleGuard } from '../../users/presentation/role.guard.js';
import { parseRouteId } from '../../plans/presentation/parse-route-id.js';
import { StudentTracking, TrackingAccessError } from '../application/student-tracking.js';
import { WorkoutNotFoundError } from '../domain/workout.js';

/**
 * US-008: entrenamientos realizados y progreso de un alumno, de solo lectura, para su entrenador
 * vinculado. Un entrenador no vinculado recibe 403.
 */
@Controller('users/students/:studentId/workouts')
@UseGuards(RoleGuard)
export class StudentWorkoutsController {
  constructor(@Inject(StudentTracking) private readonly tracking: StudentTracking) {}

  @Get()
  @RequireRole('trainer')
  history(@Param('studentId') rawStudentId: string, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId);
    return this.run(() => this.tracking.history(request.session.userId!, studentId));
  }

  @Get('progress')
  @RequireRole('trainer')
  progress(@Param('studentId') rawStudentId: string, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId);
    return this.run(() => this.tracking.progress(request.session.userId!, studentId));
  }

  @Get(':id')
  @RequireRole('trainer')
  get(@Param('studentId') rawStudentId: string, @Param('id') rawId: string, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId), id = parseRouteId(rawId);
    return this.run(() => this.tracking.get(request.session.userId!, studentId, id));
  }

  private async run<T>(action: () => Promise<T>): Promise<T> {
    try { return await action(); }
    catch (error: unknown) {
      if (error instanceof TrackingAccessError) throw new ForbiddenException(error.message);
      if (error instanceof WorkoutNotFoundError) throw new NotFoundException(error.message);
      throw new InternalServerErrorException('No se pudo consultar el seguimiento del alumno. Intentá nuevamente.');
    }
  }
}
