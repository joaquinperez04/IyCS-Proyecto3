import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { UsersModule } from '../users/users.module.js';
import { ClockModule } from '../infrastructure/clock/clock.module.js';
import { createSessionMiddleware } from '../users/presentation/session.middleware.js';
import { Clock } from '../shared/clock.js';
import { EXPIRY_RULES, ExpiryAlerts } from './application/expiry-alerts.js';
import { FollowUpAlerts } from './application/follow-up-alerts.js';
import { FollowUpRepository } from './domain/follow-up.repository.js';
import { TypeOrmFollowUpRepository } from './infrastructure/typeorm-follow-up.repository.js';
import { ActiveProgramRepository } from './domain/active-program.repository.js';
import { EXPIRING_SOON_DAYS, ExpiredProgramRule, ExpiringSoonRule, type ExpiryRule } from './domain/expiry-alert.js';
import { TypeOrmActiveProgramRepository } from './infrastructure/typeorm-active-program.repository.js';
import { AlertsController } from './presentation/alerts.controller.js';

/** US-023 y US-024: avisos de vencimiento y de seguimiento. Para sumar una regla basta con agregarla a EXPIRY_RULES. */
@Module({
  imports: [ConfigModule, UsersModule, ClockModule],
  controllers: [AlertsController],
  providers: [
    { provide: ActiveProgramRepository, inject: [DataSource], useFactory: (db: DataSource) => new TypeOrmActiveProgramRepository(db) },
    { provide: EXPIRY_RULES, useFactory: (): ExpiryRule[] => [new ExpiredProgramRule(), new ExpiringSoonRule(EXPIRING_SOON_DAYS)] },
    {
      provide: ExpiryAlerts, inject: [ActiveProgramRepository, EXPIRY_RULES, Clock],
      useFactory: (programs: ActiveProgramRepository, rules: ExpiryRule[], clock: Clock) => new ExpiryAlerts(programs, rules, clock),
    },
    { provide: FollowUpRepository, inject: [DataSource], useFactory: (db: DataSource) => new TypeOrmFollowUpRepository(db) },
    { provide: FollowUpAlerts, inject: [FollowUpRepository, Clock], useFactory: (repository: FollowUpRepository, clock: Clock) => new FollowUpAlerts(repository, clock) },
  ],
})
export class NotificationsModule implements NestModule {
  constructor(private readonly config: ConfigService, private readonly dataSource: DataSource) {}

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(createSessionMiddleware(this.config, this.dataSource)).forRoutes(AlertsController);
  }
}
