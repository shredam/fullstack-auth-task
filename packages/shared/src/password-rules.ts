export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export interface PasswordRule {
  id: 'length' | 'letter' | 'number' | 'special';
  label: string;
  /** Human-readable error used by validation. */
  message: string;
  test: (password: string) => boolean;
}

/**
 * Single source of truth for password requirements.
 * Used by the API validation, the web form schema and the strength meter UI.
 */
export const PASSWORD_RULES: readonly PasswordRule[] = [
  {
    id: 'length',
    label: `At least ${PASSWORD_MIN_LENGTH} characters`,
    message: `Password must be at least ${PASSWORD_MIN_LENGTH} characters long`,
    test: (p) => p.length >= PASSWORD_MIN_LENGTH,
  },
  {
    id: 'letter',
    label: 'At least one letter',
    message: 'Password must contain at least one letter',
    test: (p) => /\p{L}/u.test(p),
  },
  {
    id: 'number',
    label: 'At least one number',
    message: 'Password must contain at least one number',
    test: (p) => /\p{N}/u.test(p),
  },
  {
    id: 'special',
    label: 'At least one special character',
    message: 'Password must contain at least one special character',
    // Anything that is not a letter, number or whitespace counts as "special".
    test: (p) => /[^\p{L}\p{N}\s]/u.test(p),
  },
];

export function getPasswordRuleResults(password: string) {
  return PASSWORD_RULES.map((rule) => ({ ...rule, passed: rule.test(password) }));
}
