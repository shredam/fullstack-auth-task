import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppConfigService } from './config/app-config.service';
import { ACCESS_TOKEN_COOKIE } from './auth/auth.types';
import { bodyParserErrorHandler } from './common/middleware/body-parser-errors.middleware';

/**
 * HTTP-level configuration shared by main.ts and the e2e tests,
 * so tests exercise exactly the same middleware stack as production.
 */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get(AppConfigService);

  app.setGlobalPrefix('api');
  app.use(helmet());
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '10kb' });
  // Registered here (not left to Nest's defaults) so the error handler below runs after it.
  app.useBodyParser('urlencoded', { limit: '10kb', extended: false });
  app.use(bodyParserErrorHandler);
  app.enableCors({ origin: config.get('CORS_ORIGIN'), credentials: true });
  if (config.get('TRUST_PROXY')) app.set('trust proxy', 1);
  app.enableShutdownHooks();

  if (config.get('SWAGGER_ENABLED')) {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('Auth API')
        .setDescription(
          'Sign up / sign in API. Sessions use httpOnly cookies: call /auth/signin first, ' +
            'then protected endpoints work from this page automatically.',
        )
        .setVersion('1.0')
        .addCookieAuth(ACCESS_TOKEN_COOKIE)
        .build(),
    );
    SwaggerModule.setup('api/docs', app, document, {
      swaggerOptions: { withCredentials: true },
    });
  }
}
