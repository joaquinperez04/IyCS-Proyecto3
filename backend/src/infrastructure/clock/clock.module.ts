import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Clock, DEFAULT_TIME_ZONE, SystemClock } from '../../shared/clock.js';

/** Las fechas de negocio usan la zona del gimnasio; APP_TIME_ZONE es opcional. */
@Module({
  imports: [ConfigModule],
  providers: [{
    provide: Clock,
    inject: [ConfigService],
    useFactory: (config: ConfigService) => new SystemClock(config.get<string>('APP_TIME_ZONE')?.trim() || DEFAULT_TIME_ZONE),
  }],
  exports: [Clock],
})
export class ClockModule {}
