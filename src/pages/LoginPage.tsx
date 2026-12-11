import { Navigate } from 'react-router-dom';
import { LoginForm, useSession } from '@/features/auth';
import { useI18n } from '@/shared/i18n/i18n';

/** A fit-to-screen page (data-fit): it must never scroll at any supported size. */
export function LoginPage() {
  const { t } = useI18n();
  const current = useSession();
  if (current) return <Navigate to="/" replace />;
  return (
    <div data-fit className="flex min-h-dvh items-center justify-center bg-page p-4">
      <div className="w-full max-w-sm rounded-xl border border-border bg-surface p-6 shadow-card">
        <h1 className="text-heading font-semibold text-fg">{t('auth.title')}</h1>
        <p className="mt-1 mb-6 text-body text-muted">{t('auth.subtitle')}</p>
        <LoginForm />
      </div>
    </div>
  );
}
