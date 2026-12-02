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
