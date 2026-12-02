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
