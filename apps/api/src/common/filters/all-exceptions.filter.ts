import type { ApiErrorBody } from '@app/shared';
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import * as Sentry from '@sentry/node';
import type { Request, Response } from 'express';
import { isBodyParserError } from '../middleware/body-parser-errors.middleware';

/**
 * Converts every error into a consistent JSON body and makes sure
 * internal details (stack traces, DB errors) never reach the client.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : isBodyParserError(exception)
          ? exception.status
          : HttpStatus.INTERNAL_SERVER_ERROR;

    // Without the query string, which may carry data that should not be echoed back or logged.
    const path = request.url.split('?')[0];
    const body: ApiErrorBody = {
      statusCode: status,
      message: 'Internal server error',
      path,
      timestamp: new Date().toISOString(),
    };

    if (isBodyParserError(exception)) {
      // Client error from a body parser that bypassed bodyParserErrorHandler: no internals, no stack.
      body.message = 'Invalid request body';
    } else if (exception instanceof HttpException) {
      const res = exception.getResponse();
      if (typeof res === 'string') {
        body.message = res;
      } else {
        const { message, errors } = res as { message?: string | string[]; errors?: unknown };
        body.message = Array.isArray(message) ? message.join(', ') : (message ?? exception.message);
        if (errors && typeof errors === 'object') body.errors = errors as ApiErrorBody['errors'];
      }
    } else {
      this.logger.error({ err: exception, path, method: request.method }, 'Unhandled exception');
      // Only real bugs reach error tracking, never expected 4xx/5xx HttpExceptions. A no-op
      // unless SENTRY_DSN is set.
      Sentry.captureException(exception);
    }

    response.status(status).json(body);
  }
}
