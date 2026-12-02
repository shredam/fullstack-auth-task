import { mockFetch } from '@/test/utils';
import { ApiError, apiFetch } from './api';

describe('apiFetch', () => {
  it('shares one refresh request between concurrent 401s, then retries each', async () => {
    let refreshed = false;
    const fetchMock = mockFetch((url) => {
      if (url.endsWith('/auth/refresh')) {
        refreshed = true;
        return { status: 204 };
      }
      return refreshed ? { status: 200, body: { ok: url } } : { status: 401 };
    });

    const results = await Promise.all([apiFetch('/a'), apiFetch('/b'), apiFetch('/c')]);

    expect(results).toEqual([{ ok: '/api/a' }, { ok: '/api/b' }, { ok: '/api/c' }]);
    const refreshCalls = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith('/auth/refresh'),
    );
    expect(refreshCalls).toHaveLength(1);
  });

  it('does not try to refresh for auth endpoints', async () => {
    const fetchMock = mockFetch(() => ({ status: 401, body: { message: 'Invalid' } }));
    await expect(apiFetch('/auth/signin', { method: 'POST', body: {} })).rejects.toMatchObject({
      status: 401,
      message: 'Invalid',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns the original 401 when the refresh is rejected (signed out)', async () => {
    mockFetch(() => ({ status: 401, body: { message: 'Authentication required' } }));
    await expect(apiFetch('/users/me')).rejects.toMatchObject({ status: 401 });
  });

  it('reports a rate-limited refresh as such, not as a sign-out', async () => {
    const fetchMock = mockFetch((url) =>
      url.endsWith('/auth/refresh')
        ? {
            status: 429,
            body: { message: 'Too many attempts. Please wait a moment and try again.' },
          }
        : { status: 401, body: { message: 'expired' } },
    );
    await expect(apiFetch('/users/me')).rejects.toMatchObject({
      status: 429,
      message: 'Too many attempts. Please wait a moment and try again.',
    });
    // No retry of the original request after a failed refresh.
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/users/me'))).toHaveLength(
      1,
    );
  });

  it.each([
    ['a server error', () => ({ status: 503 }), 503],
    [
      'a network failure',
      () => {
        throw new TypeError('Failed to fetch');
      },
      0,
    ],
  ])('reports a refresh that fails with %s as that failure', async (_case, refresh, status) => {
    mockFetch((url) =>
      url.endsWith('/auth/refresh') ? refresh() : { status: 401, body: { message: 'expired' } },
    );
    const error = await apiFetch('/users/me').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(status);
  });

  it('turns network failures into an ApiError with status 0', async () => {
    mockFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    const error = await apiFetch('/users/me').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(0);
  });

  it('exposes field errors and falls back to a generic message for non-JSON errors', async () => {
    mockFetch(() => ({
      status: 400,
      body: { message: 'Validation failed', errors: { email: ['x'] } },
    }));
    const error = (await apiFetch('/auth/signup', { method: 'POST', body: {} }).catch(
      (e: unknown) => e,
    )) as ApiError;
    expect(error.fieldErrors).toEqual({ email: ['x'] });

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('<html>', { status: 502 }));
    await expect(apiFetch('/auth/signin', { method: 'POST' })).rejects.toMatchObject({
      status: 502,
      message: 'Something went wrong. Please try again.',
    });
  });

  it('sends JSON with credentials and returns undefined for 204', async () => {
    const fetchMock = mockFetch(() => ({ status: 204 }));
    await expect(apiFetch('/auth/logout', { method: 'POST', body: { a: 1 } })).resolves.toBe(
      undefined,
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/logout',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: '{"a":1}',
      }),
    );
  });
});
