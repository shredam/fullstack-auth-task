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

let refreshInFlight: Promise<boolean> | null = null;

/** Rotates the session cookies. Concurrent 401s share a single refresh request. */
function refreshSession(): Promise<boolean> {
  refreshInFlight ??= fetch(`${API_URL}/auth/refresh`, { method: 'POST', credentials: 'include' })
    .then((res) => res.ok)
    .catch(() => false)
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
}

async function send(path: string, { method = 'GET', body, signal }: RequestOptions) {
  return fetch(`${API_URL}${path}`, {
    method,
    signal,
    credentials: 'include',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/**
 * Typed fetch wrapper. Tokens live in httpOnly cookies, so there is no token handling here:
 * on an expired access token (401) it refreshes the session once and retries.
 */
export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let res: Response;
  try {
    res = await send(path, options);
    if (res.status === 401 && !path.startsWith('/auth/') && (await refreshSession())) {
      res = await send(path, options);
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(0, {
      statusCode: 0,
      message: 'Unable to reach the server. Check your connection and try again.',
    });
  }

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(res.status, {
      statusCode: res.status,
      message: body?.message ?? 'Something went wrong. Please try again.',
      errors: body?.errors,
    });
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
