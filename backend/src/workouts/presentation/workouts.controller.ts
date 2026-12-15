import {
  BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, InternalServerErrorException,
  NotFoundException, Param, Post, Put, Req, UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { RequireRole, RoleGuard } from '../../users/presentation/role.guard.js';
import { parseRouteId } from '../../plans/presentation/parse-route-id.js';
import { Workouts } from '../application/workouts.js';
import {
  InvalidWorkoutCommentError, InvalidWorkoutSetError, WorkoutConflictError, WorkoutNotFoundError, WorkoutRoutineNotFoundError,
  WorkoutSetNotFoundError, type WorkoutSetInput,
} from '../domain/workout.js';

function objectBody(body: unknown, message: string): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new BadRequestException(message);
  return body as Record<string, unknown>;
}

/** Solo admite los campos indicados; los ausentes cuentan como sin valor. */
function setBody(body: unknown, fields: readonly (keyof WorkoutSetInput)[], required: readonly (keyof WorkoutSetInput)[] = []): WorkoutSetInput {
  const input = objectBody(body, 'Indicá el resultado de la serie.');
  if (Object.keys(input).some((key) => !fields.includes(key as keyof WorkoutSetInput)) || required.some((key) => !Object.hasOwn(input, key))) {
    throw new BadRequestException(`La serie solo admite ${fields.join(', ')}.`);
  }
  return input;
}

/**
 * US-015: el alumno inicia y registra sus entrenamientos. La identidad sale siempre de la sesión;
 * los entrenamientos de otros alumnos responden 404.
 */
@Controller('users/me/workouts')
@UseGuards(RoleGuard)
export class WorkoutsController {
  constructor(@Inject(Workouts) private readonly workouts: Workouts) {}

  @Get('today')
  @RequireRole('student')
  today(@Req() request: Request) {
    return this.run(() => this.workouts.today(request.session.userId!));
  }

  /** US-016: se declara antes de `:id` para que «history» no se interprete como identificador. */
  @Get('history')
  @RequireRole('student')
  history(@Req() request: Request) {
    return this.run(() => this.workouts.history(request.session.userId!));
  }

  /** US-017: evolución por ejercicio. */
  @Get('progress')
  @RequireRole('student')
  progress(@Req() request: Request) {
    return this.run(() => this.workouts.progress(request.session.userId!));
  }

  @Get(':id')
  @RequireRole('student')
  get(@Param('id') rawId: string, @Req() request: Request) {
    const id = parseRouteId(rawId);
    return this.run(() => this.workouts.get(request.session.userId!, id));
  }

  @Post()
  @RequireRole('student')
  start(@Body() body: unknown, @Req() request: Request) {
    const input = objectBody(body, 'Indicá la rutina que vas a entrenar.');
    if (Object.keys(input).length !== 1 || typeof input.routineId !== 'number') throw new BadRequestException('El inicio solo admite routineId como número.');
    const routineId = parseRouteId(String(input.routineId));
    return this.run(() => this.workouts.start(request.session.userId!, routineId));
  }

  @Put(':id/sets/:setId')
  @RequireRole('student')
  recordSet(@Param('id') rawId: string, @Param('setId') rawSetId: string, @Body() body: unknown, @Req() request: Request) {
    const id = parseRouteId(rawId), setId = parseRouteId(rawSetId);
    const input = setBody(body, ['status', 'repetitions', 'durationSeconds', 'weightKg'], ['status']);
    return this.run(() => this.workouts.recordSet(request.session.userId!, id, setId, input));
  }

  @Post(':id/exercises/:exerciseId/sets')
  @RequireRole('student')
  addSet(@Param('id') rawId: string, @Param('exerciseId') rawExerciseId: string, @Body() body: unknown, @Req() request: Request) {
    const id = parseRouteId(rawId), exerciseId = parseRouteId(rawExerciseId);
    const input = setBody(body, ['repetitions', 'durationSeconds', 'weightKg']);
    return this.run(() => this.workouts.addSet(request.session.userId!, id, exerciseId, input));
  }

  @Delete(':id/sets/:setId')
  @RequireRole('student')
  removeSet(@Param('id') rawId: string, @Param('setId') rawSetId: string, @Req() request: Request) {
    const id = parseRouteId(rawId), setId = parseRouteId(rawSetId);
    return this.run(() => this.workouts.removeSet(request.session.userId!, id, setId));
  }

  @Put(':id/comment')
  @RequireRole('student')
  comment(@Param('id') rawId: string, @Body() body: unknown, @Req() request: Request) {
    const id = parseRouteId(rawId);
    const input = objectBody(body, 'Indicá el comentario.');
    if (Object.keys(input).length !== 1 || !Object.hasOwn(input, 'comment')) throw new BadRequestException('El comentario solo admite comment.');
    return this.run(() => this.workouts.comment(request.session.userId!, id, input.comment));
  }

  @Put(':id/exercises/:exerciseId/comment')
  @RequireRole('student')
  exerciseComment(@Param('id') rawId: string, @Param('exerciseId') rawExerciseId: string, @Body() body: unknown, @Req() request: Request) {
    const id = parseRouteId(rawId), exerciseId = parseRouteId(rawExerciseId);
    const input = objectBody(body, 'Indicá el comentario.');
    if (Object.keys(input).length !== 1 || !Object.hasOwn(input, 'comment')) throw new BadRequestException('El comentario solo admite comment.');
    return this.run(() => this.workouts.exerciseComment(request.session.userId!, id, exerciseId, input.comment));
  }

  @Post(':id/complete')
  @HttpCode(200)
  @RequireRole('student')
  complete(@Param('id') rawId: string, @Req() request: Request) {
    const id = parseRouteId(rawId);
    return this.run(() => this.workouts.complete(request.session.userId!, id));
  }

  @Delete(':id')
  @HttpCode(204)
  @RequireRole('student')
  async discard(@Param('id') rawId: string, @Req() request: Request): Promise<void> {
    const id = parseRouteId(rawId);
    await this.run(() => this.workouts.discard(request.session.userId!, id));
  }

  private async run<T>(action: () => Promise<T>): Promise<T> {
    try { return await action(); }
    catch (error: unknown) {
      if (error instanceof InvalidWorkoutSetError) throw new BadRequestException({ message: error.message, fieldErrors: error.fieldErrors });
      if (error instanceof InvalidWorkoutCommentError) throw new BadRequestException({ message: error.message, fieldErrors: { comment: error.message } });
      if (error instanceof WorkoutNotFoundError || error instanceof WorkoutRoutineNotFoundError || error instanceof WorkoutSetNotFoundError) {
        throw new NotFoundException(error.message);
      }
      // El código permite al cliente distinguir el motivo sin depender del texto.
      if (error instanceof WorkoutConflictError) throw new ConflictException({ message: error.message, code: error.code });
      throw new InternalServerErrorException('No se pudo registrar el entrenamiento. Intentá nuevamente.');
    }
  }
}
