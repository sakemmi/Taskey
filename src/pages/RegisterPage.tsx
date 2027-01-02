import { useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowRight, UserPlus } from 'lucide-react';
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

export function RegisterPage() {
  useDocumentTitle('Регистрация');
  const { user, loading, register } = useAuth();
  const { success } = useToast();
  const location = useLocation();
  const redirectTo = safeRedirect((location.state as { from?: string } | null)?.from);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (loading) return <FullPageLoader />;
  if (user) return <Navigate to={redirectTo} replace />;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    if (!email.trim()) {
      setError('Укажите email');
      return;
    }
    if (password.length < 8 || !/\p{L}/u.test(password) || !/\d/.test(password)) {
      setError('Пароль должен содержать минимум 8 символов, хотя бы одну букву и одну цифру');
      return;
    }
    if (password !== confirm) {
      setError('Пароли не совпадают');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await register(email.trim(), password);
      success('Аккаунт создан. Добро пожаловать в Taski!');
    } catch (caught) {
      setError(errorMessage(caught, 'Не удалось создать аккаунт. Попробуйте ещё раз'));
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout>
      <div className="auth-reveal">
        <AuthHeading
          icon={UserPlus}
          eyebrow="Начало работы"
          title={
            <>
              Создайте аккаунт<span className="text-forest">.</span>
            </>
          }
          subtitle="Один аккаунт — любое количество списков, а для каждого можно создать гостевую ссылку или ссылку родителя."
        />

        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          {error && <Alert tone="error">{error}</Alert>}
          <Field label="Email" htmlFor="register-email">
            <input
              id="register-email"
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
            htmlFor="register-password"
            hint="Минимум 8 символов, хотя бы одна буква и одна цифра."
          >
            <PasswordInput
              id="register-password"
              name="new-password"
              autoComplete="new-password"
              placeholder="Придумайте пароль"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (error) setError(null);
              }}
              aria-invalid={error ? true : undefined}
            />
          </Field>
          <Field label="Подтверждение пароля" htmlFor="register-confirm">
            <PasswordInput
              id="register-confirm"
              name="confirm-password"
              autoComplete="new-password"
              placeholder="Повторите пароль"
              value={confirm}
              onChange={(event) => {
                setConfirm(event.target.value);
                if (error) setError(null);
              }}
              aria-invalid={error ? true : undefined}
            />
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={submitting}>
            {submitting ? 'Создаём аккаунт…' : 'Создать аккаунт'}
            {!submitting && <ArrowRight size={17} aria-hidden="true" />}
          </Button>
        </form>

        <p className="mt-7 text-center text-sm text-ink-soft">
          Уже есть аккаунт?{' '}
          <Link
            to="/login"
            state={location.state}
            className="rounded font-bold text-forest transition-colors hover:text-forest-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30"
          >
            Войти
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}
