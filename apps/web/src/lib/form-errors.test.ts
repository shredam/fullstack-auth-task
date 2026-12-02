import { ApiError } from './api';
import { applyApiErrors } from './form-errors';

describe('applyApiErrors', () => {
  it('puts known field errors next to their inputs', () => {
    const setError = vi.fn();
    const error = new ApiError(400, {
      statusCode: 400,
      message: 'Validation failed',
      errors: { email: ['Bad email', 'second'], role: ['ignored'] },
    });

    expect(applyApiErrors(error, setError, ['email', 'password'])).toBeNull();
    expect(setError).toHaveBeenCalledTimes(1);
    expect(setError).toHaveBeenCalledWith('email', { type: 'server', message: 'Bad email' });
  });

  it('returns the message when no field error can be shown', () => {
    const error = new ApiError(400, {
      statusCode: 400,
      message: 'Validation failed',
      errors: { _root: ['Expected object'] },
    });
    expect(applyApiErrors(error, vi.fn(), ['email'])).toBe('Validation failed');
  });

  it('returns a generic message for unexpected errors', () => {
    expect(applyApiErrors(new Error('boom'), vi.fn(), ['email'])).toBe(
      'Something went wrong. Please try again.',
    );
  });
});
