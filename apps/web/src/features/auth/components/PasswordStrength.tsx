import { getPasswordRuleResults } from '@app/shared';

const levels = [
  { label: 'Too weak', bar: 'bg-slate-200', text: 'text-slate-500' },
  { label: 'Weak', bar: 'bg-red-500', text: 'text-red-600' },
  { label: 'Fair', bar: 'bg-amber-500', text: 'text-amber-600' },
  { label: 'Good', bar: 'bg-lime-500', text: 'text-lime-700' },
  { label: 'Strong', bar: 'bg-emerald-500', text: 'text-emerald-600' },
];

/** Live checklist driven by the same rules the API enforces (from @app/shared). */
export function PasswordStrength({ password }: { password: string }) {
  const results = getPasswordRuleResults(password);
  const passed = results.filter((r) => r.passed).length;
  const level = levels[password ? passed : 0];

  return (
    <div className="space-y-2 pt-1" aria-live="polite">
      <div className="flex items-center gap-3">
        <div className="flex flex-1 gap-1" aria-hidden="true">
          {results.map((rule, i) => (
            <div
              key={rule.id}
              className={`h-1.5 flex-1 rounded-full transition-colors ${i < passed ? level.bar : 'bg-slate-200'}`}
            />
          ))}
        </div>
        <span className={`w-16 text-right text-xs font-medium ${level.text}`}>{level.label}</span>
      </div>
      <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
        {results.map((rule) => (
          <li
            key={rule.id}
            data-passed={rule.passed}
            className={`flex items-center gap-1.5 text-xs ${rule.passed ? 'text-emerald-600' : 'text-slate-500'}`}
          >
            <span aria-hidden="true">{rule.passed ? '✓' : '○'}</span>
            {rule.label}
            <span className="sr-only">{rule.passed ? '(met)' : '(not met)'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
