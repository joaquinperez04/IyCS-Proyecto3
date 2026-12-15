import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { UsersModule } from '../users/users.module.js';
import { PlansModule } from '../plans/plans.module.js';
import { ClockModule } from '../infrastructure/clock/clock.module.js';
import { createSessionMiddleware } from '../users/presentation/session.middleware.js';
import { StudentPlanning } from '../plans/application/student-planning.js';
import { TrainerRequestRepository } from '../users/domain/trainer-request.repository.js';
import { Clock } from '../shared/clock.js';
import { AttendanceMetrics } from './application/attendance-metrics.js';
import { StudentTracking } from './application/student-tracking.js';
import { TrainerCompliance } from './application/trainer-compliance.js';
import { Workouts } from './application/workouts.js';
import { WorkoutRepository } from './domain/workout.repository.js';
import { IdleWorkoutsScheduler } from './infrastructure/idle-workouts.scheduler.js';
import { TypeOrmWorkoutRepository } from './infrastructure/typeorm-workout.repository.js';
import { AttendanceController } from './presentation/attendance.controller.js';
import { ComplianceController, StudentWorkoutsController } from './presentation/student-workouts.controller.js';
import { WorkoutsController } from './presentation/workouts.controller.js';

@Module({
  imports: [ConfigModule, UsersModule, PlansModule, ClockModule],
  controllers: [WorkoutsController, StudentWorkoutsController, ComplianceController, AttendanceController],
  providers: [
    { provide: WorkoutRepository, inject: [DataSource], useFactory: (db: DataSource) => new TypeOrmWorkoutRepository(db) },
    {
      provide: Workouts, inject: [WorkoutRepository, StudentPlanning, Clock],
      useFactory: (workouts: WorkoutRepository, planning: StudentPlanning, clock: Clock) => new Workouts(workouts, planning, clock),
    },
    { provide: IdleWorkoutsScheduler, inject: [Workouts], useFactory: (workouts: Workouts) => new IdleWorkoutsScheduler(workouts) },
    {
      provide: StudentTracking, inject: [WorkoutRepository, TrainerRequestRepository],
      useFactory: (workouts: WorkoutRepository, assignments: TrainerRequestRepository) => new StudentTracking(workouts, assignments),
    },
    {
      provide: TrainerCompliance, inject: [WorkoutRepository, TrainerRequestRepository, Clock],
      useFactory: (workouts: WorkoutRepository, assignments: TrainerRequestRepository, clock: Clock) => new TrainerCompliance(workouts, assignments, clock),
    },
    {
      provide: AttendanceMetrics, inject: [WorkoutRepository, Clock],
      useFactory: (workouts: WorkoutRepository, clock: Clock) => new AttendanceMetrics(workouts, clock),
    },
  ],
})
export class WorkoutsModule implements NestModule {
  constructor(private readonly config: ConfigService, private readonly dataSource: DataSource) {}

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(createSessionMiddleware(this.config, this.dataSource)).forRoutes(WorkoutsController, StudentWorkoutsController, ComplianceController, AttendanceController);
  }
}
