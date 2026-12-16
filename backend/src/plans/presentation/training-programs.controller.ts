import { parseRouteId } from './parse-route-id.js';
import {
  BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject,
  InternalServerErrorException, NotFoundException, Param, Post, Put, Req, UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { RequireRole, RoleGuard } from '../../users/presentation/role.guard.js';
import { PlanAccessError } from '../application/training-plans.js';
import { TrainingPrograms } from '../application/training-programs.js';
import { TrainingPlanNotFoundError } from '../domain/training-plan.js';
import { InvalidTrainingProgramError, TrainingProgramOverlapError, TrainingProgramStateError } from '../domain/training-program.js';
import { TrainingProgramNotFoundError } from '../domain/training-routine.js';

function programDetails(body: unknown): { name: string; startDate: string; endDate: string } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new BadRequestException('Indicá los datos del programa.');
  const input = body as Record<string, unknown>;
  if (Object.keys(input).some((key) => !['name', 'startDate', 'endDate'].includes(key)) || typeof input.name !== 'string' ||
    typeof input.startDate !== 'string' || typeof input.endDate !== 'string') {
    throw new BadRequestException('El programa solo admite name, startDate y endDate como texto.');
  }
  return { name: input.name, startDate: input.startDate, endDate: input.endDate };
}

function renewDetails(body: unknown): { name: string; endDate: string; copyRoutines: boolean } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new BadRequestException('Indicá los datos del nuevo programa.');
  const input = body as Record<string, unknown>;
  if (Object.keys(input).some((key) => !['name', 'endDate', 'copyRoutines'].includes(key)) || typeof input.name !== 'string' ||
    typeof input.endDate !== 'string' || (input.copyRoutines !== undefined && typeof input.copyRoutines !== 'boolean')) {
    throw new BadRequestException('La renovación solo admite name y endDate como texto y copyRoutines como booleano.');
  }
  // Copiar las rutinas es la opción por defecto.
  return { name: input.name, endDate: input.endDate, copyRoutines: input.copyRoutines ?? true };
}

/** Traduce los errores de programas sin exponer detalles internos. */
export async function runProgramOperation<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error: unknown) {
    if (error instanceof PlanAccessError) throw new ForbiddenException(error.message);
    if (error instanceof TrainingPlanNotFoundError || error instanceof TrainingProgramNotFoundError) throw new NotFoundException(error.message);
    if (error instanceof InvalidTrainingProgramError) throw new BadRequestException({ message: error.message, fieldErrors: error.fieldErrors });
    if (error instanceof TrainingProgramOverlapError) throw new ConflictException({ message: error.message, fieldErrors: { startDate: error.message } });
    if (error instanceof TrainingProgramStateError) throw new ConflictException(error.message);
    throw new InternalServerErrorException('No se pudo completar la operación con el programa. Intentá nuevamente.');
  }
}

@Controller('users/students/:studentId/plans/:planId/programs')
@UseGuards(RoleGuard)
export class TrainingProgramsController {
  constructor(@Inject(TrainingPrograms) private readonly programs: TrainingPrograms) { }

  @Get()
  @RequireRole('trainer')
  list(@Param('studentId') rawStudentId: string, @Param('planId') rawPlanId: string, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId), planId = parseRouteId(rawPlanId);
    return runProgramOperation(() => this.programs.list(request.session.userId!, studentId, planId));
  }

  @Post()
  @RequireRole('trainer')
  create(@Param('studentId') rawStudentId: string, @Param('planId') rawPlanId: string, @Body() body: unknown, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId), planId = parseRouteId(rawPlanId), details = programDetails(body);
    return runProgramOperation(() => this.programs.create(request.session.userId!, studentId, planId, details));
  }

  @Put(':programId')
  @RequireRole('trainer')
  update(@Param('studentId') rawStudentId: string, @Param('planId') rawPlanId: string, @Param('programId') rawId: string, @Body() body: unknown, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId), planId = parseRouteId(rawPlanId), id = parseRouteId(rawId), details = programDetails(body);
    return runProgramOperation(() => this.programs.update(request.session.userId!, studentId, planId, id, details));
  }

  @Post(':programId/finish')
  @HttpCode(200)
  @RequireRole('trainer')
  finish(@Param('studentId') rawStudentId: string, @Param('planId') rawPlanId: string, @Param('programId') rawId: string, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId), planId = parseRouteId(rawPlanId), id = parseRouteId(rawId);
    return runProgramOperation(() => this.programs.finish(request.session.userId!, studentId, planId, id));
  }

  @Post(':programId/renew')
  @RequireRole('trainer')
  renew(@Param('studentId') rawStudentId: string, @Param('planId') rawPlanId: string, @Param('programId') rawId: string, @Body() body: unknown, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId), planId = parseRouteId(rawPlanId), id = parseRouteId(rawId), details = renewDetails(body);
    return runProgramOperation(() => this.programs.renew(request.session.userId!, studentId, planId, id, details));
  }

  /** US-010: copiar un programa activo o finalizado al mismo alumno. */
  @Post(':programId/copy')
  @RequireRole('trainer')
  copy(@Param('studentId') rawStudentId: string, @Param('planId') rawPlanId: string, @Param('programId') rawId: string, @Body() body: unknown, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId), planId = parseRouteId(rawPlanId), id = parseRouteId(rawId), details = programDetails(body);
    return runProgramOperation(() => this.programs.copy(request.session.userId!, studentId, planId, id, details));
  }

  @Delete(':programId')
  @HttpCode(204)
  @RequireRole('trainer')
  async remove(@Param('studentId') rawStudentId: string, @Param('planId') rawPlanId: string, @Param('programId') rawId: string, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId), planId = parseRouteId(rawPlanId), id = parseRouteId(rawId);
    await runProgramOperation(() => this.programs.remove(request.session.userId!, studentId, planId, id));
  }
}

/** Historial de planificación del alumno, de solo lectura, para el entrenador vinculado. */
@Controller('users/students/:studentId/program-history')
@UseGuards(RoleGuard)
export class ProgramHistoryController {
  constructor(@Inject(TrainingPrograms) private readonly programs: TrainingPrograms) { }

  @Get()
  @RequireRole('trainer')
  list(@Param('studentId') rawStudentId: string, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId);
    return runProgramOperation(() => this.programs.history(request.session.userId!, studentId));
  }

  @Get(':programId')
  @RequireRole('trainer')
  get(@Param('studentId') rawStudentId: string, @Param('programId') rawId: string, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId), id = parseRouteId(rawId);
    return runProgramOperation(() => this.programs.historyProgram(request.session.userId!, studentId, id));
  }
}
