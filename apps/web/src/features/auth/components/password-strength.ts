import { getPasswordRuleResults } from '@app/shared';

/** Meeting every rule makes a password acceptable; length is what makes it strong. */
export const STRONG_PASSWORD_LENGTH = 12;

/**
 * 0 (empty) to 4. Rules met give at most "Fair"; a password that meets every rule is "Good",
 * and "Strong" only once it is also long. Character-class rules alone say little about strength:
 * "Aaaaaaa1!" meets them all.
 */
export function passwordStrengthLevel(password: string): number {
  if (!password) return 0;
  const passed = getPasswordRuleResults(password).filter((r) => r.passed).length;
  if (passed < 4) return passed <= 2 ? 1 : 2;
  return password.length >= STRONG_PASSWORD_LENGTH ? 4 : 3;
}
