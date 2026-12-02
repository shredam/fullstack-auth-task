import { Button } from './Button';

interface FullPageErrorProps {
  onRetry: () => void;
  retrying?: boolean;
}

export function FullPageError({ onRetry, retrying = false }: FullPageErrorProps) {
  return (
    <div className="grid min-h-dvh place-items-center px-4">
      <div role="alert" className="max-w-sm text-center">
        <h1 className="text-lg font-semibold text-slate-900">We can&apos;t reach the server</h1>
        <p className="mt-2 text-sm text-slate-600">
          Check your connection and try again. If the problem continues, the service may be
          temporarily unavailable.
        </p>
        <Button className="mt-6" onClick={onRetry} loading={retrying}>
          Try again
        </Button>
      </div>
    </div>
  );
}
