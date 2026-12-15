import {
  BadRequestException, Controller, ForbiddenException, Get, Inject, InternalServerErrorException, NotFoundException, Param, Query, Req, UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { RequireRole, RoleGuard } from '../../users/presentation/role.guard.js';
import { parseRouteId } from '../../plans/presentation/parse-route-id.js';
import { StudentTracking, TrackingAccessError } from '../application/student-tracking.js';
import { TrainerCompliance } from '../application/trainer-compliance.js';
import { WorkoutNotFoundError } from '../domain/workout.js';
import { InvalidCompliancePeriodError, parseCompliancePeriod } from '../domain/workout-compliance.js';

async function runTracking<T>(action: () => Promise<T>): Promise<T> {
  try { return await action(); }
  catch (error: unknown) {
    if (error instanceof InvalidCompliancePeriodError) throw new BadRequestException({ message: error.message, fieldErrors: { days: error.message } });
    if (error instanceof TrackingAccessError) throw new ForbiddenException(error.message);
    if (error instanceof WorkoutNotFoundError) throw new NotFoundException(error.message);
    throw new InternalServerErrorException('No se pudo consultar el seguimiento del alumno. Intentá nuevamente.');
  }
}

/**
 * US-008 y US-021: entrenamientos realizados, progreso y cumplimiento de un alumno, de solo lectura,
 * para su entrenador vinculado. Un entrenador no vinculado recibe 403.
 */
@Controller('users/students/:studentId/workouts')
@UseGuards(RoleGuard)
export class StudentWorkoutsController {
  constructor(
    @Inject(StudentTracking) private readonly tracking: StudentTracking,
    @Inject(TrainerCompliance) private readonly compliance: TrainerCompliance,
  ) {}

  @Get()
  @RequireRole('trainer')
  history(@Param('studentId') rawStudentId: string, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId);
    return runTracking(() => this.tracking.history(request.session.userId!, studentId));
  }

  @Get('progress')
  @RequireRole('trainer')
  progress(@Param('studentId') rawStudentId: string, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId);
    return runTracking(() => this.tracking.progress(request.session.userId!, studentId));
  }

  /** US-021: cumplimiento por entrenamiento y ejercicio en los últimos `days` días (7, 30 o 90; 30 por defecto). */
  @Get('compliance')
  @RequireRole('trainer')
  studentCompliance(@Param('studentId') rawStudentId: string, @Query('days') rawDays: unknown, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId);
    return runTracking(async () => this.compliance.student(request.session.userId!, studentId, parseCompliancePeriod(rawDays)));
  }

  @Get(':id')
  @RequireRole('trainer')
  get(@Param('studentId') rawStudentId: string, @Param('id') rawId: string, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId), id = parseRouteId(rawId);
    return runTracking(() => this.tracking.get(request.session.userId!, studentId, id));
  }
}

/** US-021: cumplimiento de todos los alumnos vinculados al entrenador de la sesión. */
@Controller('users/me/compliance')
@UseGuards(RoleGuard)
export class ComplianceController {
  constructor(@Inject(TrainerCompliance) private readonly compliance: TrainerCompliance) {}

  @Get()
  @RequireRole('trainer')
  summary(@Query('days') rawDays: unknown, @Req() request: Request) {
    return runTracking(async () => this.compliance.summary(request.session.userId!, parseCompliancePeriod(rawDays)));
  }
}
