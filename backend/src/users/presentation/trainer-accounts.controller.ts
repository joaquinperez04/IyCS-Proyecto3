import {
  ConflictException, Controller, Get, HttpCode, Inject, InternalServerErrorException, NotFoundException, Param, Post, UseGuards,
} from '@nestjs/common';
import { parseRouteId } from '../../plans/presentation/parse-route-id.js';
import { TrainerAccountNotFoundError, TrainerAccounts, TrainerAlreadyDisabledError } from '../application/trainer-accounts.js';
import { RequireRole, RoleGuard } from './role.guard.js';

/** US-020: gestión de las cuentas de entrenadores por el administrador. */
@Controller('users/trainer-accounts')
@UseGuards(RoleGuard)
export class TrainerAccountsController {
  constructor(@Inject(TrainerAccounts) private readonly accounts: TrainerAccounts) {}

  @Get()
  @RequireRole('admin')
  async list() {
    try { return await this.accounts.list(); }
    catch { throw new InternalServerErrorException('No se pudo consultar el listado de entrenadores. Intentá nuevamente.'); }
  }

  @Get(':id')
  @RequireRole('admin')
  async detail(@Param('id') rawId: string) {
    const id = parseRouteId(rawId);
    try { return await this.accounts.detail(id); }
    catch (error: unknown) {
      if (error instanceof TrainerAccountNotFoundError) throw new NotFoundException(error.message);
      throw new InternalServerErrorException('No se pudo consultar el entrenador. Intentá nuevamente.');
    }
  }

  // Se usa POST y no DELETE porque la cuenta no se elimina: se deshabilita y se conservan sus datos.
  @Post(':id/disable')
  @HttpCode(200)
  @RequireRole('admin')
  async disable(@Param('id') rawId: string) {
    const id = parseRouteId(rawId);
    try { return await this.accounts.disable(id); }
    catch (error: unknown) {
      if (error instanceof TrainerAccountNotFoundError) throw new NotFoundException(error.message);
      if (error instanceof TrainerAlreadyDisabledError) throw new ConflictException(error.message);
      throw new InternalServerErrorException('No se pudo dar de baja al entrenador. Intentá nuevamente.');
    }
  }
}
