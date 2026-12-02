import type { PublicUser } from '@app/shared';
import {
  hashKey,
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { broadcastAuth, subscribeToAuth } from '@/lib/auth-channel';
import { authApi } from './api';

export const meQueryKey = ['auth', 'me'] as const;

/** Current session. `data === null` means signed out. */
export function useMe() {
  return useQuery({
    queryKey: meQueryKey,
    queryFn: ({ signal }) => authApi.me(signal),
    staleTime: 60_000,
    // Re-check when the user comes back to the tab: the session may have ended meanwhile
    // (expired, revoked from another device).
    refetchOnWindowFocus: true,
  });
}

/**
 * Marks the user as signed out and drops every other cached query (the previous user's data).
 * The session query is updated in place rather than removed, so the mounted route guards see
 * the change and redirect.
 */
function clearSession(queryClient: QueryClient) {
  queryClient.setQueryData(meQueryKey, null);
  queryClient.removeQueries({
    predicate: (query) => query.queryHash !== hashKey(meQueryKey),
  });
}

/**
 * Keeps this tab in step with sign-in and sign-out in the app's other tabs.
 * Mounted once, near the root of the app.
 */
export function useAuthSync() {
  const queryClient = useQueryClient();
  useEffect(
    () =>
      subscribeToAuth((message) => {
        if (message.type === 'signed-out') {
          clearSession(queryClient);
        } else {
          void queryClient.invalidateQueries({ queryKey: meQueryKey });
        }
      }),
    [queryClient],
  );
}

/**
 * Where to go after signing in: the protected page the user was sent away from
 * (stored by ProtectedRoute), or the home page. Only in-app paths are accepted.
 */
export function useRedirectTarget(): string {
  const { state } = useLocation();
  const from: unknown = (state as { from?: unknown } | null)?.from;
  return typeof from === 'string' && /^\/(?![/\\])/.test(from) ? from : '/';
}

function useOnAuthenticated() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const target = useRedirectTarget();
  return (user: PublicUser) => {
    queryClient.setQueryData(meQueryKey, user);
    broadcastAuth({ type: 'signed-in' });
    navigate(target, { replace: true });
  };
}

export function useSignUp() {
  const onSuccess = useOnAuthenticated();
  return useMutation({ mutationFn: authApi.signUp, onSuccess });
}

export function useSignIn() {
  const onSuccess = useOnAuthenticated();
  return useMutation({ mutationFn: authApi.signIn, onSuccess });
}

/**
 * Only drops local state once the server has revoked the session. If the request fails, the
 * user stays signed in and sees an error: the refresh cookie is httpOnly and lives for days,
 * so pretending to be signed out would leave the session usable on this device.
 */
export function useLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: authApi.logout,
    onSuccess: () => {
      clearSession(queryClient);
      broadcastAuth({ type: 'signed-out' });
      navigate('/signin', { replace: true });
    },
  });
}
