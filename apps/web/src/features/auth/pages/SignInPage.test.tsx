import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockFetch, renderApp, testUser } from '@/test/utils';

const signedOut = { status: 401, body: { message: 'Unauthorized' } };

async function fillAndSubmit(email: string, password: string) {
  const user = userEvent.setup();
  if (email) await user.type(await screen.findByLabelText('Email'), email);
  if (password) await user.type(screen.getByLabelText('Password'), password);
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('SignInPage', () => {
  it('requires both fields before calling the API', async () => {
    const fetchMock = mockFetch((url) => (url.endsWith('/users/me') ? signedOut : { status: 500 }));
    renderApp('/signin');
    await screen.findByLabelText('Email');

    await fillAndSubmit('', '');

    expect(await screen.findByText('Email is required')).toBeInTheDocument();
    expect(screen.getByText('Password is required')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining('/auth/signin'),
      expect.anything(),
    );
  });

  it('does not apply the sign-up password rules on sign in', async () => {
    const fetchMock = mockFetch((url) =>
      url.endsWith('/users/me') ? signedOut : { status: 401, body: { message: 'Invalid' } },
    );
    renderApp('/signin');

    await fillAndSubmit(testUser.email, 'short');

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText(/Password must/)).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/signin', expect.anything());
  });

  it('shows the generic error for wrong credentials', async () => {
    mockFetch((url) =>
      url.endsWith('/users/me')
        ? signedOut
        : { status: 401, body: { statusCode: 401, message: 'Invalid email or password' } },
    );
    renderApp('/signin');

    await fillAndSubmit(testUser.email, 'Wr0ng!pass');

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
    expect(screen.getByRole('heading', { name: 'Sign in to your account' })).toBeInTheDocument();
  });

  it('shows the rate-limit message from the API', async () => {
    mockFetch((url) =>
      url.endsWith('/users/me')
        ? signedOut
        : {
            status: 429,
            body: {
              statusCode: 429,
              message: 'Too many attempts. Please wait a moment and try again.',
            },
          },
    );
    renderApp('/signin');

    await fillAndSubmit(testUser.email, 'Secr3t!pass');

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts');
  });

  it('shows a connection error when the server is unreachable', async () => {
    mockFetch((url) => {
      if (url.endsWith('/users/me')) return signedOut;
      throw new TypeError('Failed to fetch');
    });
    renderApp('/signin');

    await fillAndSubmit(testUser.email, 'Secr3t!pass');

    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to reach the server');
  });

  it('signs in, normalises the email and opens the application', async () => {
    const fetchMock = mockFetch((url) => {
      if (url.endsWith('/users/me')) return signedOut;
      if (url.endsWith('/auth/signin')) return { status: 200, body: testUser };
      return { status: 500 };
    });
    renderApp('/signin');

    await fillAndSubmit('  Jane@Example.com ', 'Secr3t!pass');

    expect(
      await screen.findByRole('heading', { name: 'Welcome to the application.' }),
    ).toBeInTheDocument();
    const signInCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/auth/signin'));
    expect(JSON.parse(String(signInCall![1]!.body))).toEqual({
      email: 'jane@example.com',
      password: 'Secr3t!pass',
    });
  });
});
