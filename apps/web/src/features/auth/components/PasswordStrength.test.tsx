import { render, screen } from '@testing-library/react';
import { passwordStrengthLevel } from './password-strength';
import { PasswordStrength } from './PasswordStrength';

function ruleState(label: string) {
  return screen.getByText(label).closest('li')?.getAttribute('data-passed');
}

describe('PasswordStrength', () => {
  it('shows every rule as unmet for an empty password', () => {
    render(<PasswordStrength password="" />);
    expect(screen.getByText('Too weak')).toBeInTheDocument();
    expect(screen.getAllByText('(not met)')).toHaveLength(4);
  });

  it('marks individual rules as they are met', () => {
    render(<PasswordStrength password="abc1" />);
    expect(ruleState('At least one letter')).toBe('true');
    expect(ruleState('At least one number')).toBe('true');
    expect(ruleState('At least 8 characters')).toBe('false');
    expect(ruleState('At least one special character')).toBe('false');
    expect(screen.getByText('Weak')).toBeInTheDocument();
  });

  it('is only "Good", with a hint, when every rule passes but the password is short', () => {
    render(<PasswordStrength password="Aaaaaaa1!" />);
    expect(screen.getAllByText('(met)')).toHaveLength(4);
    expect(screen.getByText('Good')).toBeInTheDocument();
    expect(screen.getByText(/12\+ characters for a strong password/)).toBeInTheDocument();
  });

  it('is strong when every rule passes and the password is long', () => {
    render(<PasswordStrength password="Correct-h0rse-battery" />);
    expect(screen.getByText('Strong')).toBeInTheDocument();
    expect(screen.queryByText(/for a strong password/)).toBeNull();
  });
});

describe('passwordStrengthLevel', () => {
  it.each([
    ['', 0],
    ['a', 1],
    ['abc1', 1],
    ['abcdefg1', 2],
    ['Secr3t!pass', 3],
    ['Secr3t!passw0rd', 4],
  ])('rates %p as %i', (password, level) => {
    expect(passwordStrengthLevel(password)).toBe(level);
  });
});
