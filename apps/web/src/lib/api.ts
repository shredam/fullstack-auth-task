import type { ApiErrorBody } from '@app/shared';

const API_URL: string = import.meta.env.VITE_API_URL ?? '/api';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
    this.name = 'ApiError';
  }

  /** Field-level validation errors returned by the API, if any. */
  get fieldErrors(): Record<string, string[]> {
    return this.body.errors ?? {};
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

/**
 * - refreshed: new cookies are set, retry the request.
 * - rejected: the session is gone (401), the user is signed out.
 * - failed: the refresh could not be done (offline, rate limited, server error). The session may
 *   well still be valid, so this must not be treated as a sign-out.
 */
type RefreshResult =
  { outcome: 'refreshed' } | { outcome: 'rejected' } | { outcome: 'failed'; error: ApiError };

const networkError = () =>
  new ApiError(0, {
    statusCode: 0,
    message: 'Unable to reach the server. Check your connection and try again.',
  });

async function toApiError(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
  return new ApiError(res.status, {
    statusCode: res.status,
    message: body?.message ?? 'Something went wrong. Please try again.',
    errors: body?.errors,
  });
}

let refreshInFlight: Promise<RefreshResult> | null = null;

/** Rotates the session cookies. Concurrent 401s share a single refresh request. */
function refreshSession(): Promise<RefreshResult> {
  refreshInFlight ??= (async (): Promise<RefreshResult> => {
    let res: Response;
    try {
      res = await fetch(`${API_URL}/auth/refresh`, { method: 'POST', credentials: 'include' });
    } catch {
      return { outcome: 'failed', error: networkError() };
    }
    if (res.ok) return { outcome: 'refreshed' };
    if (res.status === 401) return { outcome: 'rejected' };
    return { outcome: 'failed', error: await toApiError(res) };
  })().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

async function send(path: string, { method = 'GET', body, signal }: RequestOptions) {
  try {
    return await fetch(`${API_URL}${path}`, {
      method,
      signal,
      credentials: 'include',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw networkError();
  }
}

/**
 * Typed fetch wrapper. Tokens live in httpOnly cookies, so there is no token handling here:
 * on an expired access token (401) it refreshes the session once and retries.
 */
export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let res = await send(path, options);

  if (res.status === 401 && !path.startsWith('/auth/')) {
    const refresh = await refreshSession();
    if (refresh.outcome === 'refreshed') res = await send(path, options);
    // Surface why the session could not be renewed instead of the 401, which would read as
    // "signed out".
    else if (refresh.outcome === 'failed') throw refresh.error;
  }

  if (!res.ok) throw await toApiError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
