import { Navigate, Route, Routes } from 'react-router';
import { AppPage } from './features/app/AppPage';
import { ProtectedRoute, PublicOnlyRoute } from './features/auth/components/RouteGuards';
import { useAuthSync } from './features/auth/hooks';
import { SignInPage } from './features/auth/pages/SignInPage';
import { SignUpPage } from './features/auth/pages/SignUpPage';

export function AppRoutes() {
  // Follows sign-in / sign-out in the app's other tabs.
  useAuthSync();

  return (
    <Routes>
      <Route element={<PublicOnlyRoute />}>
        <Route path="/signin" element={<SignInPage />} />
        <Route path="/signup" element={<SignUpPage />} />
      </Route>
      <Route element={<ProtectedRoute />}>
        <Route path="/" element={<AppPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
