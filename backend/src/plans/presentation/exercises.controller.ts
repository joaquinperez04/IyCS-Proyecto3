import {
  BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, InternalServerErrorException,
  NotFoundException, Param, Post, Put, Query, UseGuards,
} from '@nestjs/common';
import { RequireRole, RoleGuard } from '../../users/presentation/role.guard.js';
import { ExerciseCatalog } from '../application/exercise-catalog.js';
import { ExerciseInUseError, ExerciseNotFoundError, InvalidExerciseError, type ExerciseInput } from '../domain/exercise.js';
import { parseRouteId } from './parse-route-id.js';

const exerciseFields = ['name', 'bodyPart', 'equipment', 'target', 'instructions'] as const;

function exerciseDetails(body: unknown): ExerciseInput {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new BadRequestException('Indicá los datos del ejercicio.');
  const input = body as Record<string, unknown>;
  if (Object.keys(input).length !== exerciseFields.length || exerciseFields.some(field => typeof input[field] !== 'string')) {
    throw new BadRequestException('El ejercicio solo admite name, bodyPart, equipment, target e instructions como texto.');
  }
  return Object.fromEntries(exerciseFields.map(field => [field, input[field]])) as unknown as ExerciseInput;
}

@Controller('users/exercises')
@UseGuards(RoleGuard)
export class ExercisesController {
  constructor(@Inject(ExerciseCatalog) private readonly catalog: ExerciseCatalog) {}

  @Get()
  @RequireRole(['trainer', 'admin'])
  async search(@Query() query: Record<string, unknown>) {
    if (Object.keys(query).some(key => !['q', 'bodyPart', 'equipment', 'offset'].includes(key))) throw new BadRequestException('Filtros no válidos.');
    for (const field of ['q', 'bodyPart', 'equipment']) {
      if (query[field] !== undefined && (typeof query[field] !== 'string' || (query[field] as string).length > 100)) throw new BadRequestException('Cada filtro admite hasta 100 caracteres.');
    }
    const rawOffset = query.offset ?? '0';
    const offset = typeof rawOffset === 'string' && /^\d+$/u.test(rawOffset) ? Number(rawOffset) : NaN;
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 4_294_967_295) throw new BadRequestException('La página no es válida.');
    try {
      return await this.catalog.search({ q: ((query.q as string) || '').trim(), bodyPart: ((query.bodyPart as string) || '').trim(), equipment: ((query.equipment as string) || '').trim(), offset });
    } catch { throw new InternalServerErrorException('No se pudo consultar el catálogo. Intentá nuevamente.'); }
  }

  @Post()
  @RequireRole('admin')
  create(@Body() body: unknown) {
    const details = exerciseDetails(body);
    return this.run(() => this.catalog.create(details));
  }

  @Put(':id')
  @RequireRole('admin')
  update(@Param('id') rawId: string, @Body() body: unknown) {
    const id = parseRouteId(rawId);
    const details = exerciseDetails(body);
    return this.run(() => this.catalog.update(id, details));
  }

  @Delete(':id')
  @HttpCode(204)
  @RequireRole('admin')
  remove(@Param('id') rawId: string) {
    const id = parseRouteId(rawId);
    return this.run(() => this.catalog.remove(id));
  }

  private async run<T>(action: () => Promise<T>): Promise<T> {
    try { return await action(); }
    catch (error: unknown) {
      if (error instanceof InvalidExerciseError) throw new BadRequestException({ message: error.message, fieldErrors: error.fieldErrors });
      if (error instanceof ExerciseNotFoundError) throw new NotFoundException(error.message);
      if (error instanceof ExerciseInUseError) throw new ConflictException(error.message);
      // No exponer consultas ni detalles del driver en la respuesta.
      throw new InternalServerErrorException('No se pudo guardar el catálogo. Intentá nuevamente.');
    }
  }
}
