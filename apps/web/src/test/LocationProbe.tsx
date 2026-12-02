import { useLocation } from 'react-router';

/** Exposes the current in-app URL to tests (screen.getByTestId('location')). */
export function LocationProbe() {
  const { pathname, search, hash } = useLocation();
  return (
    <output data-testid="location" hidden>
      {`${pathname}${search}${hash}`}
    </output>
  );
}
