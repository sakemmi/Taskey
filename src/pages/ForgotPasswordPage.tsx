import { useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowLeft, KeyRound, MailCheck } from 'lucide-react';
import { Link, Navigate } from 'react-router-dom';
import { Alert } from '../components/Alert';
import { AuthHeading } from '../components/AuthHeading';
import { AuthLayout } from '../components/AuthLayout';
import { Button, buttonClasses } from '../components/Button';
import { Field, inputClass } from '../components/Field';
import { FullPageLoader } from '../components/Loader';
import { useAuth } from '../contexts/AuthContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { api } from '../lib/api';
import { errorMessage } from '../lib/utils';

interface ForgotResult {
  message: string;
  devResetPath?: string;
}

export function ForgotPasswordPage() {
  useDocumentTitle('Восстановление пароля');
  const { user, loading } = useAuth();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<ForgotResult | null>(null);

  if (loading) return <FullPageLoader />;
  if (user) return <Navigate to="/" replace />;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    if (!email.trim()) {
      setError('Укажите email, на который зарегистрирован аккаунт');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const response = await api.auth.forgotPassword(email.trim());
      setResult(response);
      setSubmitting(false);
    } catch (caught) {
      setError(errorMessage(caught, 'Не удалось отправить запрос. Попробуйте ещё раз'));
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout>
      <div className="auth-reveal">
        {result ? (
          <>
            <div className="grid h-14 w-14 place-items-center rounded-2xl bg-forest-soft text-forest">
              <MailCheck size={26} aria-hidden="true" />
            </div>
            <h1 className="mt-6 text-[32px] font-extrabold leading-[1.1] tracking-[-0.04em] text-ink sm:text-[38px]">
              Проверьте почту
            </h1>
            <p className="mt-3.5 text-[15px] leading-relaxed text-ink-soft">{result.message}</p>

            {result.devResetPath && (
              <div className="mt-6 rounded-2xl border border-sun/30 bg-sun-soft p-4">
                <p className="text-sm font-bold text-sun-strong">Режим разработки</p>
                <p className="mt-1 text-[13px] leading-relaxed text-sun-strong/85">
                  SMTP не настроен, поэтому письмо не отправлено. Ссылка для сброса показана только
                  в режиме разработки:
                </p>
                <Link
                  to={result.devResetPath}
                  className={buttonClasses('primary', 'md', 'mt-3.5 w-full')}
                >
                  Открыть страницу сброса
                </Link>
              </div>
            )}

            <div className="mt-8 flex flex-col gap-3">
              <Button
                variant="secondary"
                size="lg"
                onClick={() => {
                  setResult(null);
                  setEmail('');
                }}
              >
                Указать другой email
              </Button>
              <Link
                to="/login"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold text-forest transition-colors hover:text-forest-dark"
              >
                <ArrowLeft size={16} aria-hidden="true" />
                Вернуться ко входу
              </Link>
            </div>
          </>
        ) : (
          <>
            <AuthHeading
              icon={KeyRound}
              eyebrow="Восстановление доступа"
              title={
                <>
                  Забыли пароль<span className="text-forest">?</span>
                </>
              }
              subtitle="Укажите email аккаунта — мы отправим ссылку для создания нового пароля. Она действует 30 минут."
            />
            <form onSubmit={handleSubmit} className="space-y-5" noValidate>
              {error && <Alert tone="error">{error}</Alert>}
              <Field label="Email" htmlFor="forgot-email">
                <input
                  id="forgot-email"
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
              <Button type="submit" size="lg" className="w-full" loading={submitting}>
                {submitting ? 'Отправляем…' : 'Отправить ссылку'}
              </Button>
            </form>
            <Link
              to="/login"
              className="mt-7 inline-flex items-center gap-2 rounded-lg text-sm font-semibold text-forest transition-colors hover:text-forest-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30"
            >
              <ArrowLeft size={16} aria-hidden="true" />
              Вернуться ко входу
            </Link>
          </>
        )}
      </div>
    </AuthLayout>
  );
}
