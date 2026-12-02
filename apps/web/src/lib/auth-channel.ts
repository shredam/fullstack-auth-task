/**
 * Tells the app's other open tabs about sign-in and sign-out, so a tab never keeps showing the
 * application after the session ended in another tab.
 */
export type AuthMessage = { type: 'signed-in' } | { type: 'signed-out' };

const CHANNEL_NAME = 'auth';

let channel: BroadcastChannel | null | undefined;

function getChannel(): BroadcastChannel | null {
  if (channel === undefined) {
    channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL_NAME);
    // Node (tests) only: an open channel would otherwise keep the process alive.
    (channel as { unref?: () => void } | null)?.unref?.();
  }
  return channel;
}

/** Other tabs receive the message; the sending tab does not. */
export function broadcastAuth(message: AuthMessage): void {
  getChannel()?.postMessage(message);
}

export function subscribeToAuth(handler: (message: AuthMessage) => void): () => void {
  const current = getChannel();
  if (!current) return () => {};
  const listener = (event: MessageEvent<AuthMessage>) => handler(event.data);
  current.addEventListener('message', listener);
  return () => current.removeEventListener('message', listener);
}
