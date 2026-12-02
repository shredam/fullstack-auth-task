import { ApiError } from './api';
import { createQueryClient, isTransientError } from './query-client';

const apiError = (status: number) => new ApiError(status, { statusCode: status, message: 'x' });

describe('isTransientError', () => {
  it.each([
    ['a network failure (status 0)', apiError(0), true],
    ['a 500', apiError(500), true],
    ['a 503', apiError(503), true],
    ['an unexpected non-API error', new Error('boom'), true],
    ['a 401', apiError(401), false],
    ['a 404', apiError(404), false],
    ['a 429', apiError(429), false],
  ])('%s -> %p', (_case, error, expected) => {
    expect(isTransientError(error)).toBe(expected);
  });
});

describe('createQueryClient', () => {
  it('retries transient failures once and client errors never', () => {
    const retry = createQueryClient().getDefaultOptions().queries!.retry as (
      failureCount: number,
      error: unknown,
    ) => boolean;

    expect(retry(0, apiError(0))).toBe(true);
    expect(retry(1, apiError(0))).toBe(false);
    expect(retry(0, apiError(401))).toBe(false);
  });
});
