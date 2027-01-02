import { useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowRight, LogIn } from 'lucide-react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Alert } from '../components/Alert';
import { AuthHeading } from '../components/AuthHeading';
import { AuthLayout } from '../components/AuthLayout';
import { Button } from '../components/Button';
import { Field, PasswordInput, inputClass } from '../components/Field';
import { FullPageLoader } from '../components/Loader';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { errorMessage, safeRedirect } from '../lib/utils';

export function LoginPage() {
  useDocumentTitle('Вход');
  const { user, loading, login } = useAuth();
  const { success } = useToast();
  const location = useLocation();
  const redirectTo = safeRedirect((location.state as { from?: string } | null)?.from);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (loading) return <FullPageLoader />;
  if (user) return <Navigate to={redirectTo} replace />;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    if (!email.trim() || !password) {
      setError('Введите email и пароль');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      success('Вы вошли в аккаунт');
    } catch (caught) {
      setError(errorMessage(caught, 'Не удалось войти. Попробуйте ещё раз'));
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout>
      <div className="auth-reveal">
        <AuthHeading
          icon={LogIn}
          eyebrow="Вход в аккаунт"
          title={
            <>
              С возвращением<span className="text-forest">.</span>
            </>
          }
          subtitle="Войдите, чтобы управлять своими списками, задачами и ссылками-приглашениями."
        />

        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          {error && <Alert tone="error">{error}</Alert>}
          <Field label="Email" htmlFor="login-email">
            <input
              id="login-email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="you@example.com"
              className={inputClass}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (error) setError(null);
              }}
              aria-invalid={error ? true : undefined}
              autoFocus
            />
          </Field>
          <Field
            label="Пароль"
            htmlFor="login-password"
            labelAction={
              <Link
                to="/forgot-password"
                className="rounded text-xs font-semibold text-forest transition-colors hover:text-forest-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30"
              >
                Забыли пароль?
              </Link>
            }
          >
            <PasswordInput
              id="login-password"
              name="password"
              autoComplete="current-password"
              placeholder="Ваш пароль"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (error) setError(null);
              }}
              aria-invalid={error ? true : undefined}
            />
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={submitting}>
            {submitting ? 'Входим…' : 'Войти'}
            {!submitting && <ArrowRight size={17} aria-hidden="true" />}
          </Button>
        </form>

        <div className="mt-8 flex items-center gap-4">
          <span className="h-px flex-1 bg-line" />
          <span className="text-xs font-medium text-ink-faint">или</span>
          <span className="h-px flex-1 bg-line" />
        </div>

        <p className="mt-6 text-center text-sm text-ink-soft">
          Нет аккаунта?{' '}
          <Link
            to="/register"
            state={location.state}
            className="rounded font-bold text-forest transition-colors hover:text-forest-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30"
          >
            Создать аккаунт
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}
