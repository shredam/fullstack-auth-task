import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { AppRoutes } from '@/routes';
import { LocationProbe } from './LocationProbe';

export function renderApp(initialPath: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <AppRoutes />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

type Handler = (url: string, init?: RequestInit) => { status: number; body?: unknown };

/** Minimal fetch mock: route requests to a handler returning status + JSON body. */
export function mockFetch(handler: Handler) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const { status, body } = handler(String(input), init);
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

export const testUser = {
  id: '1',
  email: 'jane@example.com',
  name: 'Jane Doe',
  createdAt: new Date().toISOString(),
};

/**
 * The signed-out session check: GET /users/me answers 401, and so does the refresh it triggers.
 * Handlers return a 401 for both while the user is signed out.
 */
export const isSessionCheck = (url: string) =>
  url.endsWith('/users/me') || url.endsWith('/auth/refresh');
