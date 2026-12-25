import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { applyProductionEnvironment } from './config/production-environment';
import { createGlobalValidationPipe } from './common/validation/global-validation.pipe';
import { KolibriMetrics } from './metrics/kolibri-metrics';
import { httpMetricsMiddleware } from './metrics/http-metrics.middleware';

async function bootstrap(): Promise<void> {
  // Production settings come from the secret envelope before any module reads the environment.
  await applyProductionEnvironment();
  const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (allowedOrigins.length === 0) {
    // No default origin: the frontend origin must be configured (envelope in production, .env locally).
    throw new Error(
      'CORS_ALLOWED_ORIGINS must list at least one frontend origin',
    );
  }
  const app = await NestFactory.create(AppModule);
  app.use(helmet());
  app.use(httpMetricsMiddleware(app.get(KolibriMetrics)));
  app.useGlobalPipes(createGlobalValidationPipe());
  app.enableCors({
    origin: allowedOrigins,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    exposedHeaders: ['Content-Disposition', 'Content-Type'],
  });
  await app.listen(Number(process.env.PORT) || 3000);
}

void bootstrap().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
