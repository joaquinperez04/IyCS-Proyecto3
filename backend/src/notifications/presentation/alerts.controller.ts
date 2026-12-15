import { Controller, Get, Inject, InternalServerErrorException, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { RequireRole, RoleGuard } from '../../users/presentation/role.guard.js';
import { ExpiryAlerts } from '../application/expiry-alerts.js';

/** US-023: avisos de vencimiento de programas de los alumnos del entrenador de la sesión. */
@Controller('users/me/alerts')
@UseGuards(RoleGuard)
export class AlertsController {
  constructor(@Inject(ExpiryAlerts) private readonly alerts: ExpiryAlerts) {}

  @Get()
  @RequireRole('trainer')
  async list(@Req() request: Request) {
    try { return await this.alerts.list(request.session.userId!); }
    catch { throw new InternalServerErrorException('No se pudieron consultar los avisos. Intentá nuevamente.'); }
  }
}
