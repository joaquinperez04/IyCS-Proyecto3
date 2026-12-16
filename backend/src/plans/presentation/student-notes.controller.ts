import {
  BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, InternalServerErrorException,
  NotFoundException, Param, Post, Put, Req, UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { RequireRole, RoleGuard } from '../../users/presentation/role.guard.js';
import { StudentNotes } from '../application/student-notes.js';
import { PlanAccessError } from '../application/training-plans.js';
import { InvalidStudentNoteError, StudentNoteNotFoundError } from '../domain/student-note.js';
import { parseRouteId } from './parse-route-id.js';

function noteText(body: unknown): string {
  if (typeof body !== 'object' || body === null || Array.isArray(body) || Object.keys(body).some((key) => key !== 'text') ||
    typeof (body as Record<string, unknown>).text !== 'string') {
    throw new BadRequestException('La nota solo admite text como texto.');
  }
  return (body as { text: string }).text;
}

async function run<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof PlanAccessError) throw new ForbiddenException('No tenés permiso para acceder a las notas de este alumno.');
    if (error instanceof InvalidStudentNoteError) throw new BadRequestException(error.message);
    if (error instanceof StudentNoteNotFoundError) throw new NotFoundException(error.message);
    throw new InternalServerErrorException('No se pudieron procesar las notas. Intentá nuevamente.');
  }
}

/** US-026: notas privadas del entrenador de la sesión sobre un alumno vinculado. */
@Controller('users/students/:studentId/notes')
@UseGuards(RoleGuard)
export class StudentNotesController {
  constructor(@Inject(StudentNotes) private readonly notes: StudentNotes) {}

  @Get()
  @RequireRole('trainer')
  list(@Param('studentId') rawStudentId: string, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId);
    return run(() => this.notes.list(request.session.userId!, studentId));
  }

  @Post()
  @RequireRole('trainer')
  create(@Param('studentId') rawStudentId: string, @Body() body: unknown, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId), text = noteText(body);
    return run(() => this.notes.create(request.session.userId!, studentId, text));
  }

  @Put(':noteId')
  @RequireRole('trainer')
  update(@Param('studentId') rawStudentId: string, @Param('noteId') rawId: string, @Body() body: unknown, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId), id = parseRouteId(rawId), text = noteText(body);
    return run(() => this.notes.update(request.session.userId!, studentId, id, text));
  }

  @Delete(':noteId')
  @HttpCode(204)
  @RequireRole('trainer')
  async remove(@Param('studentId') rawStudentId: string, @Param('noteId') rawId: string, @Req() request: Request) {
    const studentId = parseRouteId(rawStudentId), id = parseRouteId(rawId);
    await run(() => this.notes.remove(request.session.userId!, studentId, id));
  }
}
