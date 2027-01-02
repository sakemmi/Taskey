import { useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowLeft, CircleCheck, ShieldCheck } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert } from '../components/Alert';
import { AuthHeading } from '../components/AuthHeading';
import { AuthLayout } from '../components/AuthLayout';
import { Button, buttonClasses } from '../components/Button';
import { Field, PasswordInput } from '../components/Field';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { api } from '../lib/api';
import { errorMessage } from '../lib/utils';

export function ResetPasswordPage() {
  useDocumentTitle('Новый пароль');
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const { logout } = useAuth();
  const { success } = useToast();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    if (!token) {
      setError('В ссылке отсутствует токен сброса. Запросите новую ссылку.');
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
      await api.auth.resetPassword(token, password);
      await logout();
      setDone(true);
      success('Пароль изменён. Войдите с новым паролем');
    } catch (caught) {
      setError(errorMessage(caught, 'Не удалось изменить пароль. Запросите новую ссылку'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout>
      <div className="auth-reveal">
        {done ? (
          <>
            <div className="grid h-14 w-14 place-items-center rounded-2xl bg-forest-soft text-forest">
              <CircleCheck size={28} aria-hidden="true" />
            </div>
            <h1 className="mt-6 text-[32px] font-extrabold leading-[1.1] tracking-[-0.04em] text-ink sm:text-[38px]">
              Пароль обновлён
            </h1>
            <p className="mt-3.5 text-[15px] leading-relaxed text-ink-soft">
              Все активные сессии аккаунта завершены. Теперь войдите с новым паролем — ваши списки
              и доступы по ссылкам останутся на месте.
            </p>
            <Link to="/login" className={buttonClasses('primary', 'lg', 'mt-8 w-full')}>
              Войти с новым паролем
            </Link>
          </>
        ) : (
          <>
            <AuthHeading
              icon={ShieldCheck}
              eyebrow="Новый пароль"
              title={
                <>
                  Придумайте новый пароль<span className="text-forest">.</span>
                </>
              }
              subtitle="После сохранения все активные сессии аккаунта будут завершены — это защитит его, если старый пароль кто-то узнал."
            />
            {!token && (
              <Alert tone="warning" className="mb-5">
                В ссылке отсутствует токен сброса. Запросите новую ссылку на странице восстановления.
              </Alert>
            )}
            <form onSubmit={handleSubmit} className="space-y-5" noValidate>
              {error && <Alert tone="error">{error}</Alert>}
              <Field
                label="Новый пароль"
                htmlFor="reset-password"
                hint="Минимум 8 символов, хотя бы одна буква и одна цифра."
              >
                <PasswordInput
                  id="reset-password"
                  name="new-password"
                  autoComplete="new-password"
                  placeholder="Новый пароль"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    if (error) setError(null);
                  }}
                  autoFocus
                />
              </Field>
              <Field label="Подтверждение пароля" htmlFor="reset-confirm">
                <PasswordInput
                  id="reset-confirm"
                  name="confirm-password"
                  autoComplete="new-password"
                  placeholder="Повторите новый пароль"
                  value={confirm}
                  onChange={(event) => {
                    setConfirm(event.target.value);
                    if (error) setError(null);
                  }}
                />
              </Field>
              <Button type="submit" size="lg" className="w-full" loading={submitting} disabled={!token}>
                {submitting ? 'Сохраняем…' : 'Сохранить новый пароль'}
              </Button>
            </form>
            <div className="mt-7 flex flex-wrap items-center justify-between gap-3 text-sm">
              <Link
                to="/login"
                className="inline-flex items-center gap-2 rounded-lg font-semibold text-forest transition-colors hover:text-forest-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30"
              >
                <ArrowLeft size={16} aria-hidden="true" />
                Ко входу
              </Link>
              <Link
                to="/forgot-password"
                className="rounded-lg font-semibold text-ink-soft transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30"
              >
                Запросить новую ссылку
              </Link>
            </div>
          </>
        )}
      </div>
    </AuthLayout>
  );
}
