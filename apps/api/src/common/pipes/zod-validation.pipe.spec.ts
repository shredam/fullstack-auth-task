import { signUpSchema } from '@app/shared';
import { BadRequestException } from '@nestjs/common';
import { ZodValidationPipe } from './zod-validation.pipe';

describe('ZodValidationPipe', () => {
  const pipe = new ZodValidationPipe(signUpSchema);

  function errorsFor(value: unknown): Record<string, string[]> {
    try {
      pipe.transform(value);
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException);
      const response = (error as BadRequestException).getResponse() as {
        message: string;
        errors: Record<string, string[]>;
      };
      expect(response.message).toBe('Validation failed');
      return response.errors;
    }
    throw new Error('Expected validation to fail');
  }

  it('returns the parsed (normalised) value', () => {
    expect(
      pipe.transform({ email: ' Jane@Example.COM ', name: '  Jane  ', password: 'Secr3t!pass' }),
    ).toEqual({ email: 'jane@example.com', name: 'Jane', password: 'Secr3t!pass' });
  });

  it('groups every failing rule under its field', () => {
    const errors = errorsFor({ email: 'nope', name: 'Al', password: 'abc' });
    expect(errors.email).toEqual(['Please enter a valid email address']);
    expect(errors.name).toEqual(['Name must be at least 3 characters']);
    expect(errors.password).toHaveLength(3);
  });

  it('reports a non-object body under _root', () => {
    expect(Object.keys(errorsFor([]))).toEqual(['_root']);
  });

  it('strips unknown fields', () => {
    const result = pipe.transform({
      email: 'jane@example.com',
      name: 'Jane',
      password: 'Secr3t!pass',
      role: 'admin',
    });
    expect(result).not.toHaveProperty('role');
  });
});
