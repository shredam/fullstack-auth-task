import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { useRedirectTarget } from './hooks';

function targetFor(state: unknown) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[{ pathname: '/signin', state }]}>{children}</MemoryRouter>
  );
  return renderHook(() => useRedirectTarget(), { wrapper }).result.current;
}

describe('useRedirectTarget', () => {
  it('returns the page the user was sent away from', () => {
    expect(targetFor({ from: '/settings' })).toBe('/settings');
  });

  it('keeps the query string and hash', () => {
    expect(targetFor({ from: '/settings?tab=security#sessions' })).toBe(
      '/settings?tab=security#sessions',
    );
  });

  it.each([
    ['no state', null],
    ['no from', {}],
    ['a non-string', { from: 42 }],
    ['an absolute URL', { from: 'https://evil.example' }],
    ['a protocol-relative URL', { from: '//evil.example' }],
    ['a backslash URL browsers read as protocol-relative', { from: '/\\evil.example' }],
  ])('falls back to the home page for %s', (_case, state) => {
    expect(targetFor(state)).toBe('/');
  });
});
