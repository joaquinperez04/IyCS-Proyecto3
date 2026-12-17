import { BadRequestException, Controller, Get, Inject, InternalServerErrorException, Query, UseGuards } from '@nestjs/common';
import { RequireRole, RoleGuard } from '../../users/presentation/role.guard.js';
import { AttendanceMetrics } from '../application/attendance-metrics.js';
import { InvalidAttendancePeriodError } from '../domain/attendance.js';

/** US-022, US-027, US-029 y US-030: reportes, solo para el administrador. */
@Controller('users/attendance')
@UseGuards(RoleGuard)
export class AttendanceController {
  constructor(@Inject(AttendanceMetrics) private readonly metrics: AttendanceMetrics) {}

  @Get('students')
  @RequireRole('admin')
  async students() {
    try { return await this.metrics.studentActivity(); }
    catch { throw new InternalServerErrorException('No se pudo consultar la actividad de los alumnos. Intentá nuevamente.'); }
  }

  @Get('equipment')
  @RequireRole('admin')
  async equipment(@Query('from') from: unknown, @Query('to') to: unknown) {
    try { return await this.metrics.equipment(from, to); }
    catch (error: unknown) {
      if (error instanceof InvalidAttendancePeriodError) throw new BadRequestException({ message: error.message, fieldErrors: error.fieldErrors });
      throw new InternalServerErrorException('No se pudo consultar el uso del equipamiento. Intentá nuevamente.');
    }
  }

  /** `from` y `to` (AAAA-MM-DD, inclusive) son opcionales: por defecto, los últimos 28 días. */
  @Get()
  @RequireRole('admin')
  async report(@Query('from') from: unknown, @Query('to') to: unknown) {
    try { return await this.metrics.report(from, to); }
    catch (error: unknown) {
      if (error instanceof InvalidAttendancePeriodError) throw new BadRequestException({ message: error.message, fieldErrors: error.fieldErrors });
      throw new InternalServerErrorException('No se pudo consultar la asistencia. Intentá nuevamente.');
    }
  }
}
