import type { PublicUser, SignInInput, SignUpInput } from '@app/shared';
import { ApiError, apiFetch } from '@/lib/api';

export const authApi = {
  signUp: (input: SignUpInput) =>
    apiFetch<PublicUser>('/auth/signup', { method: 'POST', body: input }),

  signIn: (input: SignInInput) =>
    apiFetch<PublicUser>('/auth/signin', { method: 'POST', body: input }),

  logout: () => apiFetch<void>('/auth/logout', { method: 'POST' }),

  /** Returns the current user, or null when there is no valid session. */
  async me(signal?: AbortSignal): Promise<PublicUser | null> {
    try {
      return await apiFetch<PublicUser>('/users/me', { signal });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  },
};
