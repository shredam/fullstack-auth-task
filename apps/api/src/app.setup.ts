import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppConfigService } from './config/app-config.service';
import { MetricsService } from './metrics/metrics.service';
import { ACCESS_TOKEN_COOKIE } from './auth/auth.types';
import { bodyParserErrorHandler } from './common/middleware/body-parser-errors.middleware';
import { originCheck, requireJsonBody } from './common/middleware/csrf.middleware';

/**
 * HTTP-level configuration shared by main.ts and the e2e tests,
 * so tests exercise exactly the same middleware stack as production.
 *
 * The app must be created with `bodyParser: false`: only the JSON parser is registered here.
 */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get(AppConfigService);

  // Set first: req.ip and req.protocol (used by the origin check) depend on it.
  const proxyHops = config.get('TRUST_PROXY');
  if (proxyHops > 0) app.set('trust proxy', proxyHops);

  app.setGlobalPrefix('api');
  // First, so requests rejected by later middleware (CSRF, 415, 413) are measured too.
  app.use(app.get(MetricsService).httpMiddleware());
  app.use(helmet());
  app.use(cookieParser());
  app.use(originCheck(config.get('CORS_ORIGIN')));
  app.use(requireJsonBody);
  app.useBodyParser('json', { limit: '10kb' });
  app.use(bodyParserErrorHandler);
  app.enableCors({ origin: config.get('CORS_ORIGIN'), credentials: true });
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
