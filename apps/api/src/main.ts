import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { AppConfigService } from './config/app-config.service';

async function bootstrap(): Promise<void> {
  // bodyParser: false, because configureApp registers the JSON parser only (no form bodies).
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    bodyParser: false,
  });
  app.useLogger(app.get(Logger));
  configureApp(app);

  const port = app.get(AppConfigService).get('PORT');
  await app.listen(port);
  app.get(Logger).log(`API listening on http://localhost:${port}/api (docs: /api/docs)`);
}

void bootstrap();
