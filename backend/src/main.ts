import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { appOrigin } from './users/presentation/session.middleware.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(ConfigService);
  const production = config.get<string>('NODE_ENV') === 'production';

  // En producción el hosting antepone un proxy HTTPS; sin esto la cookie segura de sesión no se envía.
  if (production) app.set('trust proxy', 1);
  app.enableCors({ origin: appOrigin(config), methods: ['GET', 'POST', 'PUT', 'DELETE'], credentials: true });

  // Si el frontend está compilado, el backend lo sirve desde el mismo origen (despliegue en un solo servicio).
  const frontendDist = config.get<string>('FRONTEND_DIST') ?? fileURLToPath(new URL('../../frontend/dist', import.meta.url));
  if (existsSync(`${frontendDist}/index.html`)) app.useStaticAssets(frontendDist, { index: 'index.html' });

  const port = Number(config.get<string>('PORT') ?? 3000);
  const host = config.get<string>('HOST') ?? (production ? '0.0.0.0' : '127.0.0.1');
  await app.listen(port, host);
  console.log(`Backend disponible en ${await app.getUrl()}`);
}

bootstrap().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
