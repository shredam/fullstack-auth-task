import {
  ArgumentsHost,
  BadRequestException,
  ConflictException,
  HttpException,
  Logger,
} from '@nestjs/common';
import * as Sentry from '@sentry/node';
import { AllExceptionsFilter } from './all-exceptions.filter';

jest.mock('@sentry/node', () => ({ captureException: jest.fn() }));

describe('AllExceptionsFilter', () => {
  const filter = new AllExceptionsFilter();
  let json: jest.Mock;
  let status: jest.Mock;
  let host: ArgumentsHost;

  beforeEach(() => {
    jest.clearAllMocks();
    json = jest.fn();
    status = jest.fn().mockReturnValue({ json });
    host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({ url: '/api/test', method: 'POST' }),
      }),
    } as unknown as ArgumentsHost;
  });

  const body = () => json.mock.calls[0][0];

  it('uses the message of an HttpException', () => {
    filter.catch(new ConflictException('Email taken'), host);
    expect(status).toHaveBeenCalledWith(409);
    expect(body()).toMatchObject({ statusCode: 409, message: 'Email taken', path: '/api/test' });
    expect(body().timestamp).toEqual(expect.any(String));
  });

  it('does not echo the query string back in the path', () => {
    host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({ url: '/api/test?token=secret&x=1', method: 'GET' }),
      }),
    } as unknown as ArgumentsHost;
    filter.catch(new ConflictException('Email taken'), host);
    expect(body().path).toBe('/api/test');
  });

  it('passes field errors through', () => {
    filter.catch(
      new BadRequestException({ message: 'Validation failed', errors: { email: ['Invalid'] } }),
      host,
    );
    expect(body()).toMatchObject({ message: 'Validation failed', errors: { email: ['Invalid'] } });
  });

  it('joins array messages and accepts string responses', () => {
    filter.catch(new BadRequestException(['a', 'b']), host);
    expect(body().message).toBe('a, b');

    json.mockClear();
    filter.catch(new HttpException('Plain', 418), host);
    expect(body()).toMatchObject({ statusCode: 418, message: 'Plain' });
  });

  it('hides internal errors behind a generic 500 and logs them', () => {
    const logSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    filter.catch(new Error('connection string mongodb://secret@host'), host);

    expect(status).toHaveBeenCalledWith(500);
    expect(body().message).toBe('Internal server error');
    expect(JSON.stringify(body())).not.toContain('secret');
    expect(logSpy).toHaveBeenCalled();
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    logSpy.mockRestore();
  });

  it('sends only unexpected errors to error tracking, never HttpExceptions', () => {
    filter.catch(new ConflictException('Email taken'), host);
    filter.catch(new HttpException('Unavailable', 503), host);
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('answers body-parser client errors with their status, without logging a stack', () => {
    const logSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const tooLarge = Object.assign(new Error('request entity too large'), {
      type: 'entity.too.large',
      status: 413,
      expose: true,
    });

    filter.catch(tooLarge, host);

    expect(status).toHaveBeenCalledWith(413);
    expect(body().message).toBe('Invalid request body');
    expect(logSpy).not.toHaveBeenCalled();
    logSpy.mockRestore();
  });
});
