// Must stay the first import: error tracking hooks into modules as they load.
import './instrument';

import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import * as Sentry from '@sentry/node';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { AppConfigService } from './config/app-config.service';
import { productionWarnings } from './config/env.schema';
import { MetricsService } from './metrics/metrics.service';

async function bootstrap(): Promise<void> {
  // bodyParser: false, because configureApp registers the JSON parser only (no form bodies).
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    bodyParser: false,
  });
  const logger = app.get(Logger);
  app.useLogger(logger);
  configureApp(app);

  const config = app.get(AppConfigService);
  for (const warning of productionWarnings({
    NODE_ENV: config.get('NODE_ENV'),
    COOKIE_SECURE: config.get('COOKIE_SECURE'),
    SWAGGER_ENABLED: config.get('SWAGGER_ENABLED'),
  })) {
    logger.warn(`Unsafe production setting: ${warning}`);
  }

  const port = config.get('PORT');
  await app.listen(port);
  logger.log(`API listening on http://localhost:${port}/api`);

  if (config.get('METRICS_ENABLED')) {
    const metricsPort = await app.get(MetricsService).listen(config.get('METRICS_PORT'));
    logger.log(`Metrics on http://localhost:${metricsPort}/metrics (keep this port private)`);
  }
  logger.log(`Error tracking ${config.get('SENTRY_DSN') ? 'enabled (Sentry)' : 'disabled'}`);
}

bootstrap().catch(async (err: unknown) => {
  // The logger may not exist yet (e.g. invalid configuration), so write to stderr directly.
  console.error('API failed to start', err);
  Sentry.captureException(err);
  await Sentry.flush(2000);
  process.exit(1);
});
