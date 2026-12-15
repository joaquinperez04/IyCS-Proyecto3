import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { UsersModule } from '../users/users.module.js';
import { PlansModule } from '../plans/plans.module.js';
import { ClockModule } from '../infrastructure/clock/clock.module.js';
import { createSessionMiddleware } from '../users/presentation/session.middleware.js';
import { StudentPlanning } from '../plans/application/student-planning.js';
import { Clock } from '../shared/clock.js';
import { Workouts } from './application/workouts.js';
import { WorkoutRepository } from './domain/workout.repository.js';
import { TypeOrmWorkoutRepository } from './infrastructure/typeorm-workout.repository.js';
import { WorkoutsController } from './presentation/workouts.controller.js';

@Module({
  imports: [ConfigModule, UsersModule, PlansModule, ClockModule],
  controllers: [WorkoutsController],
  providers: [
    { provide: WorkoutRepository, inject: [DataSource], useFactory: (db: DataSource) => new TypeOrmWorkoutRepository(db) },
    {
      provide: Workouts, inject: [WorkoutRepository, StudentPlanning, Clock],
      useFactory: (workouts: WorkoutRepository, planning: StudentPlanning, clock: Clock) => new Workouts(workouts, planning, clock),
    },
  ],
})
export class WorkoutsModule implements NestModule {
  constructor(private readonly config: ConfigService, private readonly dataSource: DataSource) {}

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(createSessionMiddleware(this.config, this.dataSource)).forRoutes(WorkoutsController);
  }
}
