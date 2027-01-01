import { useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowRight, Eye, KeyRound, PenLine, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Alert } from '../components/Alert';
import { Button } from '../components/Button';
import { useToast } from '../contexts/ToastContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { api } from '../lib/api';
import { errorMessage } from '../lib/utils';

const keyInputClass =
  'h-12 w-full rounded-xl border border-line bg-surface pl-11 pr-4 font-mono text-[13px] text-ink shadow-[0_1px_2px_rgba(23,35,29,0.03)] outline-none transition-all duration-200 placeholder:font-sans placeholder:text-[14px] placeholder:text-ink-faint/70 hover:border-line-strong focus:border-forest/50 focus:ring-4 focus:ring-forest/[0.08] aria-[invalid=true]:border-danger/60 aria-[invalid=true]:focus:ring-danger/10 sm:text-sm';

export function AccessPage() {
  useDocumentTitle('Подключение по ключу');
  const navigate = useNavigate();
  const { success } = useToast();
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const cleanKey = key.trim();
    if (!cleanKey) {
      setError('Введите ключ доступа');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const result = await api.access.redeem(cleanKey);
      success(
        result.role === 'viewer'
          ? 'Доступ только для просмотра открыт'
          : result.role === 'owner'
            ? 'Это ваш список — открываем'
            : 'Доступ редактора открыт',
      );
      navigate(`/lists/${result.listId}`);
    } catch (caught) {
      setError(errorMessage(caught, 'Не удалось проверить ключ. Попробуйте ещё раз'));
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <div className="text-center">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-[22px] bg-brand text-lime shadow-[0_18px_36px_-18px_rgba(28,91,70,0.85)]">
          <KeyRound size={29} strokeWidth={2.2} aria-hidden="true" />
        </div>
        <p className="mt-6 text-[11px] font-bold uppercase tracking-[0.22em] text-forest/70">
          Доступ по ключу
        </p>
        <h1 className="mt-2.5 text-[32px] font-extrabold leading-[1.08] tracking-[-0.04em] text-ink sm:text-[42px]">
          Откройте список по ключу<span className="text-forest">.</span>
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-[15px] leading-relaxed text-ink-soft">
          Вставьте Parent Key или Share Key, который вам передал владелец. Taskey сам определит
          уровень доступа и откроет только этот список.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="mt-8 rounded-[30px] border border-line bg-surface p-5 shadow-[0_24px_60px_-42px_rgba(23,35,29,0.35)] sm:p-7"
        noValidate
      >
        {error && (
          <Alert tone="error" className="mb-4">
            {error}
          </Alert>
        )}
        <label htmlFor="access-key" className="text-[13px] font-semibold text-ink">
          Ключ доступа
        </label>
        <div className="mt-2 flex flex-col gap-3 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <KeyRound
              size={18}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint"
              aria-hidden="true"
            />
            <input
              id="access-key"
              name="access-key"
              className={keyInputClass}
              placeholder="pk_… или sk_…"
              value={key}
              onChange={(event) => {
                setKey(event.target.value);
                if (error) setError(null);
              }}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={error ? true : undefined}
              aria-describedby="access-key-hint"
              autoFocus
            />
          </div>
          <Button type="submit" size="lg" loading={submitting} className="sm:min-w-[176px]">
            {submitting ? 'Проверяем…' : 'Открыть список'}
            {!submitting && <ArrowRight size={17} aria-hidden="true" />}
          </Button>
        </div>
        <p id="access-key-hint" className="mt-2.5 text-xs leading-relaxed text-ink-faint">
          Ключ состоит из префикса <span className="font-mono">pk_</span> или{' '}
          <span className="font-mono">sk_</span> и 43 символов. Пробелы по краям удаляются автоматически.
        </p>
      </form>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <div className="rounded-[24px] border border-line bg-surface p-5">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-forest-soft text-forest" aria-hidden="true">
              <PenLine size={19} />
            </span>
            <h2 className="text-base font-extrabold tracking-[-0.02em] text-ink">Parent Key</h2>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-ink-soft">
            Открывает редактирование: можно создавать, изменять, завершать и удалять задачи этого
            списка. Управлять ключами и настройками списка по-прежнему может только владелец.
          </p>
        </div>
        <div className="rounded-[24px] border border-line bg-surface p-5">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-blue-soft text-blue" aria-hidden="true">
              <Eye size={19} />
            </span>
            <h2 className="text-base font-extrabold tracking-[-0.02em] text-ink">Share Key</h2>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-ink-soft">
            Открывает только просмотр: задачи, описания, статусы, сроки и даты. Фильтры и сортировка
            доступны, а любые попытки изменить данные сервер отклонит.
          </p>
        </div>
      </div>

      <div className="mt-5 flex items-start gap-3 rounded-2xl border border-forest/15 bg-forest-soft/60 p-4 text-[13px] leading-relaxed text-forest-dark sm:p-5">
        <ShieldCheck size={19} className="mt-0.5 shrink-0" aria-hidden="true" />
        <p>
          <span className="font-bold">Доступ ограничен одним списком.</span> Ключ не открывает
          остальные списки владельца. Права проверяются на сервере при каждом запросе, поэтому
          обойти режим просмотра через прямой API-запрос или инструменты разработчика нельзя.
        </p>
      </div>
    </div>
  );
}
