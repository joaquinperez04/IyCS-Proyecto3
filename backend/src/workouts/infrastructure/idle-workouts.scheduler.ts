import { Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { Workouts } from '../application/workouts.js';

const EVERY_MS = 15 * 60_000;

/**
 * Cierra cada 15 minutos los entrenamientos que quedaron abiertos (US-015). No corre al iniciar: un
 * entrenamiento abierto se cierra a lo sumo 15 minutos después de cumplir el plazo.
 */
export class IdleWorkoutsScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(IdleWorkoutsScheduler.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly workouts: Workouts) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.run(), EVERY_MS);
    // No mantiene vivo el proceso por sí solo.
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  async run(): Promise<void> {
    try {
      const closed = await this.workouts.closeIdle();
      if (closed) this.logger.log(`Se cerraron ${closed} entrenamientos sin actividad.`);
    } catch (error: unknown) {
      this.logger.error('No se pudieron cerrar los entrenamientos sin actividad.', error instanceof Error ? error.stack : String(error));
    }
  }
}
