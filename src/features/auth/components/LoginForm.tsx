import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useI18n } from '@/shared/i18n/i18n';
import { toApiError } from '@/shared/lib/http';
import { Button, Field } from '@/shared/ui';
import { LoginSchema, useLogin, type LoginInput } from '../api/auth';

const safeNext = (value: string | null) =>
  value && value.startsWith('/') && !value.startsWith('//') ? value : '/';

export function LoginForm() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [showPassword, setShowPassword] = useState(false);
  const loginMutation = useLogin();
  const form = useForm<LoginInput>({ resolver: zodResolver(LoginSchema), mode: 'onBlur' });

  const onSubmit = form.handleSubmit((values) =>
    loginMutation.mutate(values, {
      onSuccess: () => navigate(safeNext(params.get('next')), { replace: true }),
    }),
  );

  const failure = loginMutation.error ? toApiError(loginMutation.error) : null;

  return (
    <form onSubmit={onSubmit} noValidate data-qa-form="login" className="flex flex-col gap-4">
      <Field
        label={t('auth.username')}
        autoComplete="username"
        error={form.formState.errors.username ? t('items.errRequired') : undefined}
        {...form.register('username')}
      />
      <Field
        label={t('auth.password')}
        type={showPassword ? 'text' : 'password'}
        autoComplete="current-password"
        error={form.formState.errors.password ? t('items.errRequired') : undefined}
        endAdornment={
          <Button
            variant="ghost"
            size="icon"
            aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
            onClick={() => setShowPassword((v) => !v)}
          >
            {showPassword ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
          </Button>
        }
        {...form.register('password')}
      />
      {failure ? (
        <p role="alert" className="rounded-md border border-danger px-3 py-2 text-body-sm text-danger">
          {failure.code === 'unauthorized' || failure.code === 'validation'
            ? t('auth.invalid')
            : t(`errors.${failure.code}`)}
        </p>
      ) : null}
      <Button type="submit" className="w-full justify-center" disabled={loginMutation.isPending}>
        {t('auth.submit')}
      </Button>
    </form>
  );
}
