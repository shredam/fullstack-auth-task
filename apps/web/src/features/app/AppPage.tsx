import { Logo } from '@/components/Logo';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { useLogout, useMe } from '../auth/hooks';

export function AppPage() {
  const { data: user } = useMe();
  const logout = useLogout();

  return (
    <div className="min-h-dvh bg-gradient-to-br from-indigo-50 via-white to-sky-50">
      <header className="border-b border-slate-200/70 bg-white/70 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <Logo className="size-8" />
            <span className="font-semibold text-slate-900">Auth App</span>
          </div>
          <div className="flex items-center gap-4">
            {user && <span className="hidden text-sm text-slate-600 sm:inline">{user.name}</span>}
            <Button variant="secondary" loading={logout.isPending} onClick={() => logout.mutate()}>
              Log out
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-5xl flex-col items-center px-4 py-24 text-center sm:px-6">
        <span className="rounded-full bg-indigo-100 px-3 py-1 text-xs font-semibold text-indigo-700">
          Signed in{user ? ` as ${user.email}` : ''}
        </span>
        {logout.isError && (
          <div className="mt-6 w-full max-w-md">
            <Alert>
              We couldn&apos;t sign you out. Check your connection and try again. You are still
              signed in on this device.
            </Alert>
          </div>
        )}
        <h1 className="mt-6 text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">
          Welcome to the application.
        </h1>
        {user && (
          <p className="mt-4 max-w-xl text-lg text-slate-600">
            Good to see you, {user.name}. Your session is secured with httpOnly cookies.
          </p>
        )}
      </main>
    </div>
  );
}
