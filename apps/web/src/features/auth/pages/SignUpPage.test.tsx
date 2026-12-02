import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockFetch, renderApp, testUser } from '@/test/utils';

describe('SignUpPage', () => {
  it('validates fields on the client before calling the API', async () => {
    const fetchMock = mockFetch((url) =>
      url.endsWith('/users/me')
        ? { status: 401, body: { message: 'Unauthorized' } }
        : { status: 500 },
    );
    const user = userEvent.setup();
    renderApp('/signup');

    await user.type(await screen.findByLabelText('Email'), 'not-an-email');
    await user.type(screen.getByLabelText('Name'), 'Al');
    await user.type(screen.getByLabelText('Password'), 'short');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('Please enter a valid email address')).toBeInTheDocument();
    expect(screen.getByText('Name must be at least 3 characters')).toBeInTheDocument();
    expect(screen.getByText('Password must be at least 8 characters long')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining('/auth/signup'),
      expect.anything(),
    );
  });

  it('shows a duplicate email error from the API next to the email field', async () => {
    mockFetch((url) => {
      if (url.endsWith('/users/me')) return { status: 401, body: { message: 'Unauthorized' } };
      if (url.endsWith('/auth/signup'))
        return {
          status: 409,
          body: { statusCode: 409, message: 'An account with this email already exists' },
        };
      return { status: 500 };
    });
    const user = userEvent.setup();
    renderApp('/signup');

    await user.type(await screen.findByLabelText('Email'), testUser.email);
    await user.type(screen.getByLabelText('Name'), testUser.name);
    await user.type(screen.getByLabelText('Password'), 'Secr3t!pass');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(
      await screen.findByText('An account with this email already exists'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
  });

  it('signs the user up and shows the welcome page', async () => {
    mockFetch((url) => {
      if (url.endsWith('/users/me')) return { status: 401, body: { message: 'Unauthorized' } };
      if (url.endsWith('/auth/signup')) return { status: 201, body: testUser };
      return { status: 500 };
    });
    const user = userEvent.setup();
    renderApp('/signup');

    await user.type(await screen.findByLabelText('Email'), testUser.email);
    await user.type(screen.getByLabelText('Name'), testUser.name);
    await user.type(screen.getByLabelText('Password'), 'Secr3t!pass');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'Welcome to the application.' }),
      ).toBeInTheDocument(),
    );
  });
});
