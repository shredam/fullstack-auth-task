import { describe, expect, it } from 'vitest';
import { signInSchema, signUpSchema } from './auth.schemas';
import { getPasswordRuleResults } from './password-rules';

const valid = { email: 'Jane.Doe@Example.com ', name: 'Jane', password: 'Secr3t!pass' };

describe('signUpSchema', () => {
  it('accepts valid input and normalises email', () => {
    const result = signUpSchema.parse(valid);
    expect(result.email).toBe('jane.doe@example.com');
  });

  it.each([
    ['not-an-email', 'Please enter a valid email address'],
    ['', 'Email is required'],
  ])('rejects invalid email %p', (email, message) => {
    const result = signUpSchema.safeParse({ ...valid, email });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.message)).toContain(message);
  });

  it('rejects names shorter than 3 characters (after trimming)', () => {
    const result = signUpSchema.safeParse({ ...valid, name: '  Al  ' });
    expect(result.success).toBe(false);
  });

  it.each([
    ['Sh0rt!', 'Password must be at least 8 characters long'],
    ['12345678!', 'Password must contain at least one letter'],
    ['Password!', 'Password must contain at least one number'],
    ['Password1', 'Password must contain at least one special character'],
  ])('rejects weak password %p', (password, message) => {
    const result = signUpSchema.safeParse({ ...valid, password });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.message)).toContain(message);
  });

  it('reports every failing password rule at once', () => {
    const result = signUpSchema.safeParse({ ...valid, password: 'abc' });
    expect(result.error?.issues.filter((i) => i.path[0] === 'password')).toHaveLength(3);
  });
});

describe('signInSchema', () => {
  it('only requires a non-empty password', () => {
    expect(signInSchema.safeParse({ email: 'a@b.co', password: 'x' }).success).toBe(true);
    expect(signInSchema.safeParse({ email: 'a@b.co', password: '' }).success).toBe(false);
  });
});

describe('getPasswordRuleResults', () => {
  it('marks each rule as passed or failed', () => {
    const results = getPasswordRuleResults('abc1');
    expect(results.map((r) => [r.id, r.passed])).toEqual([
      ['length', false],
      ['letter', true],
      ['number', true],
      ['special', false],
    ]);
  });
});
