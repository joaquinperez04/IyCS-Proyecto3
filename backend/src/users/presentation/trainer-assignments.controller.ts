import {
  Controller, Delete, ForbiddenException, HttpCode, Inject, InternalServerErrorException, NotFoundException, Param, Req, UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { parseRouteId } from '../../plans/presentation/parse-route-id.js';
import { TrainerRequests } from '../application/trainer-requests.js';
import { TrainerRequestNotFoundError, TrainerRequestPermissionError } from '../domain/trainer-request.js';
import { RequireRole, RoleGuard } from './role.guard.js';

/** US-019: el alumno o el entrenador finalizan la vinculación vigente. */
@Controller('users/trainer-assignments')
@UseGuards(RoleGuard)
export class TrainerAssignmentsController {
  constructor(@Inject(TrainerRequests) private readonly requests: TrainerRequests) {}

  /** El alumno finaliza la vinculación con su entrenador. */
  @Delete('current')
  @HttpCode(204)
  @RequireRole('student')
  endOwn(@Req() request: Request) {
    const studentId = request.session.userId!;
    return this.run(() => this.requests.endAssignment(studentId, { id: studentId, role: 'student' }));
  }

  /** El entrenador finaliza la vinculación con uno de sus alumnos. */
  @Delete(':studentId')
  @HttpCode(204)
  @RequireRole('trainer')
  endWithStudent(@Param('studentId') rawStudentId: string, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId);
    return this.run(() => this.requests.endAssignment(studentId, { id: request.session.userId!, role: 'trainer' }));
  }

  private async run(action: () => Promise<void>): Promise<void> {
    try { await action(); }
    catch (error: unknown) {
      if (error instanceof TrainerRequestNotFoundError) throw new NotFoundException(error.message);
      if (error instanceof TrainerRequestPermissionError) throw new ForbiddenException(error.message);
      throw new InternalServerErrorException('No se pudo finalizar la vinculación. Intentá nuevamente.');
    }
  }
}
