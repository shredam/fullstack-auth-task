import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockFetch, renderApp, testUser } from '@/test/utils';

describe('route guards', () => {
  it('redirects anonymous users from the app page to sign in', async () => {
    mockFetch(() => ({ status: 401, body: { message: 'Unauthorized' } }));
    renderApp('/');
    expect(
      await screen.findByRole('heading', { name: 'Sign in to your account' }),
    ).toBeInTheDocument();
  });

  it('sends signed-in users from sign in to the app page', async () => {
    mockFetch((url) =>
      url.endsWith('/users/me') ? { status: 200, body: testUser } : { status: 500 },
    );
    renderApp('/signin');
    expect(
      await screen.findByRole('heading', { name: 'Welcome to the application.' }),
    ).toBeInTheDocument();
    expect(screen.getByText(`Signed in as ${testUser.email}`)).toBeInTheDocument();
  });

  it('refreshes an expired access token once and retries', async () => {
    let meCalls = 0;
    const fetchMock = mockFetch((url) => {
      if (url.endsWith('/users/me')) {
        meCalls += 1;
        return meCalls === 1
          ? { status: 401, body: { message: 'expired' } }
          : { status: 200, body: testUser };
      }
      if (url.endsWith('/auth/refresh')) return { status: 204 };
      return { status: 500 };
    });
    renderApp('/');
    expect(
      await screen.findByRole('heading', { name: 'Welcome to the application.' }),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/refresh',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('sends the user to sign in when the session cannot be refreshed', async () => {
    const fetchMock = mockFetch((url) => {
      if (url.endsWith('/users/me')) return { status: 401, body: { message: 'expired' } };
      if (url.endsWith('/auth/refresh')) return { status: 401, body: { message: 'revoked' } };
      return { status: 500 };
    });
    renderApp('/');
    expect(
      await screen.findByRole('heading', { name: 'Sign in to your account' }),
    ).toBeInTheDocument();
    const meCalls = fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/users/me'));
    expect(meCalls).toHaveLength(1);
  });

  it('shows an error with a retry, not the sign-in page, when the server is down', async () => {
    let serverUp = false;
    mockFetch((url) => {
      if (!serverUp) throw new TypeError('Failed to fetch');
      return url.endsWith('/users/me') ? { status: 200, body: testUser } : { status: 500 };
    });
    const user = userEvent.setup();
    renderApp('/');

    expect(await screen.findByText("We can't reach the server")).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sign in to your account' })).toBeNull();

    serverUp = true;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByRole('heading', { name: 'Welcome to the application.' }),
    ).toBeInTheDocument();
  });

  it('treats a 500 from the session check as an outage too', async () => {
    mockFetch(() => ({ status: 500, body: { message: 'Internal server error' } }));
    renderApp('/signin');
    expect(await screen.findByText("We can't reach the server")).toBeInTheDocument();
  });

  it('stays signed in and shows an error when logout fails', async () => {
    mockFetch((url) => {
      if (url.endsWith('/users/me')) return { status: 200, body: testUser };
      if (url.endsWith('/auth/logout')) throw new TypeError('Failed to fetch');
      return { status: 500 };
    });
    const user = userEvent.setup();
    renderApp('/');

    await user.click(await screen.findByRole('button', { name: 'Log out' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't sign you out");
    expect(
      screen.getByRole('heading', { name: 'Welcome to the application.' }),
    ).toBeInTheDocument();
  });

  it('logs out and returns to sign in', async () => {
    mockFetch((url) => {
      if (url.endsWith('/users/me')) return { status: 200, body: testUser };
      if (url.endsWith('/auth/logout')) return { status: 204 };
      return { status: 500 };
    });
    const user = userEvent.setup();
    renderApp('/');
    await user.click(await screen.findByRole('button', { name: 'Log out' }));
    expect(
      await screen.findByRole('heading', { name: 'Sign in to your account' }),
    ).toBeInTheDocument();
  });
});

describe('route guards: session edge cases', () => {
  it('shows a rate-limit screen, not the sign-in page, when the refresh is rate limited', async () => {
    mockFetch((url) => {
      if (url.endsWith('/users/me')) return { status: 401, body: { message: 'expired' } };
      if (url.endsWith('/auth/refresh')) {
        return {
          status: 429,
          body: { message: 'Too many attempts. Please wait a moment and try again.' },
        };
      }
      return { status: 500 };
    });
    renderApp('/');

    expect(await screen.findByRole('heading', { name: 'Too many requests' })).toBeInTheDocument();
    expect(
      screen.getByText('Too many attempts. Please wait a moment and try again.'),
    ).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Sign in to your account' })).toBeNull();
  });

  it('returns to the exact page, query string and hash included, after signing in', async () => {
    let signedIn = false;
    mockFetch((url) => {
      if (url.endsWith('/auth/signin')) {
        signedIn = true;
        return { status: 200, body: testUser };
      }
      if (url.endsWith('/users/me') && signedIn) return { status: 200, body: testUser };
      return { status: 401, body: { message: 'Unauthorized' } };
    });
    const user = userEvent.setup();
    renderApp('/?tab=security#sessions');

    await user.type(await screen.findByLabelText('Email'), testUser.email);
    await user.type(screen.getByLabelText('Password'), 'Secr3t!pass');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(
      await screen.findByRole('heading', { name: 'Welcome to the application.' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/?tab=security#sessions');
  });

  it('follows a sign-out made in another tab', async () => {
    mockFetch((url) =>
      url.endsWith('/users/me')
        ? { status: 200, body: testUser }
        : { status: 401, body: { message: 'Unauthorized' } },
    );
    renderApp('/');
    await screen.findByRole('heading', { name: 'Welcome to the application.' });

    const otherTab = new BroadcastChannel('auth');
    otherTab.postMessage({ type: 'signed-out' });
    otherTab.close();

    expect(
      await screen.findByRole('heading', { name: 'Sign in to your account' }),
    ).toBeInTheDocument();
  });

  it('follows a sign-in made in another tab', async () => {
    let signedIn = false;
    mockFetch((url) =>
      url.endsWith('/users/me') && signedIn
        ? { status: 200, body: testUser }
        : { status: 401, body: { message: 'Unauthorized' } },
    );
    renderApp('/signin');
    await screen.findByRole('heading', { name: 'Sign in to your account' });

    signedIn = true;
    const otherTab = new BroadcastChannel('auth');
    otherTab.postMessage({ type: 'signed-in' });
    otherTab.close();

    expect(
      await screen.findByRole('heading', { name: 'Welcome to the application.' }),
    ).toBeInTheDocument();
  });

  it('tells the other tabs when this tab logs out', async () => {
    mockFetch((url) => {
      if (url.endsWith('/users/me')) return { status: 200, body: testUser };
      if (url.endsWith('/auth/logout')) return { status: 204 };
      return { status: 500 };
    });
    const otherTab = new BroadcastChannel('auth');
    const received = new Promise((resolve) => {
      otherTab.onmessage = (event: MessageEvent) => resolve(event.data);
    });
    const user = userEvent.setup();
    renderApp('/');

    await user.click(await screen.findByRole('button', { name: 'Log out' }));

    await expect(received).resolves.toEqual({ type: 'signed-out' });
    otherTab.close();
  });
});
