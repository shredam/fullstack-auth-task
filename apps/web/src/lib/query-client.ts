import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';

/** Network failures (status 0) and 5xx are transient; other client errors (401, 404...) are not. */
export function isTransientError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  return error.status === 0 || error.status >= 500;
}

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        refetchOnWindowFocus: false,
        // Retry transient failures once; never retry client errors.
        retry: (failureCount, error) => isTransientError(error) && failureCount < 1,
      },
    },
  });
}
