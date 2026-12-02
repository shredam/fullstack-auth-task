import { render, screen } from '@testing-library/react';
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
    expect(screen.getByText('Fair')).toBeInTheDocument();
  });

  it('is strong when all rules pass', () => {
    render(<PasswordStrength password="Secr3t!pass" />);
    expect(screen.getByText('Strong')).toBeInTheDocument();
    expect(screen.getAllByText('(met)')).toHaveLength(4);
  });
});
