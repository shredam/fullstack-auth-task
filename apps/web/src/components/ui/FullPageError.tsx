import { Button } from './Button';

interface FullPageErrorProps {
  onRetry: () => void;
  retrying?: boolean;
  title?: string;
  message?: string;
}

export function FullPageError({
  onRetry,
  retrying = false,
  title = "We can't reach the server",
  message = 'Check your connection and try again. If the problem continues, the service may be temporarily unavailable.',
}: FullPageErrorProps) {
  return (
    <div className="grid min-h-dvh place-items-center px-4">
      <div role="alert" className="max-w-sm text-center">
        <h1 className="text-lg font-semibold text-slate-900">{title}</h1>
        <p className="mt-2 text-sm text-slate-600">{message}</p>
        <Button className="mt-6" onClick={onRetry} loading={retrying}>
          Try again
        </Button>
      </div>
    </div>
  );
}
