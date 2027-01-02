import { useEffect, useRef, useState } from 'react';
import { Alert } from '../components/Alert';
import { Link2, LoaderCircle } from 'lucide-react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { PublicShell } from '../components/PublicShell';
import { buttonClasses } from '../components/Button';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { ApiError, api } from '../lib/api';
import { errorMessage, isAbortError } from '../lib/utils';
import type { GuestInviteResponse } from '../types';
import { GuestBoardPage } from './GuestBoardPage';

type InviteState =
  | { status: 'loading' }
  | { status: 'guest'; data: GuestInviteResponse }
  | { status: 'parent'; title: string }
  | { status: 'invalid' }
  | { status: 'error'; message: string };

export function InvitePage() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const { success } = useToast();
  const [state, setState] = useState<InviteState>({ status: 'loading' });
  const [reloadKey, setReloadKey] = useState(0);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [acceptedFor, setAcceptedFor] = useState<string | null>(null);
  const [acceptRevision, setAcceptRevision] = useState(0);
  const acceptAttemptRef = useRef<string | null>(null);

  useDocumentTitle(
    state.status === 'guest'
      ? `${state.data.list.title} — гостевой доступ`
      : state.status === 'parent'
        ? 'Приглашение'
        : 'Приглашение',
  );

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    setAcceptError(null);
    setAcceptedFor(null);
    acceptAttemptRef.current = null;
    api.invites
      .resolve(token, '', controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return;
        if (response.kind === 'guest') {
          setState({ status: 'guest', data: response });
        } else {
          setState({ status: 'parent', title: response.list.title });
        }
      })
      .catch((caught: unknown) => {
        if (isAbortError(caught) || controller.signal.aborted) return;
        if (caught instanceof ApiError && (caught.status === 404 || caught.status === 400)) {
          setState({ status: 'invalid' });
          return;
        }
        setState({
          status: 'error',
          message: errorMessage(caught, 'Не удалось открыть ссылку. Попробуйте ещё раз'),
        });
      });
    return () => controller.abort();
  }, [token, reloadKey]);

  useEffect(() => {
    if (state.status !== 'parent' || authLoading || !user) return;
    if (acceptedFor === user.id) return;
    const attemptKey = `${token}:${user.id}:${acceptRevision}`;
    if (acceptAttemptRef.current === attemptKey) return;
    acceptAttemptRef.current = attemptKey;
    let active = true;
    setAcceptError(null);
    api.invites
      .accept(token)
      .then((response) => {
        if (!active) return;
        setAcceptedFor(user.id);
        success(
          response.role === 'owner'
            ? 'Это ваш список — открываем'
            : 'Доступ родителя открыт',
        );
        navigate(`/lists/${response.listId}`, { replace: true });
      })
      .catch((caught: unknown) => {
        if (!active) return;
        if (caught instanceof ApiError && caught.status === 404) {
          setState({ status: 'invalid' });
          return;
        }
        setAcceptError(
          errorMessage(caught, 'Не удалось открыть список по ссылке. Попробуйте ещё раз'),
        );
      })
      .finally(() => undefined);
    return () => {
      active = false;
    };
  }, [state.status, authLoading, user, acceptedFor, acceptRevision, token, navigate, success]);

  if (state.status === 'guest') {
    return <GuestBoardPage token={token} initialData={state.data} />;
  }

  if (state.status === 'invalid') {
    return (
      <PublicShell>
        <div className="mx-auto max-w-xl py-10 text-center sm:py-16">
          <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-blue-soft text-blue">
            <Link2 size={28} aria-hidden="true" />
          </div>
          <p className="mt-6 text-[11px] font-bold uppercase tracking-[0.2em] text-blue/80">
            Доступ ограничен
          </p>
          <h1 className="mt-2 text-[30px] font-extrabold tracking-[-0.04em] text-ink sm:text-[36px]">
            Ссылка больше не действует
          </h1>
          <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-ink-soft">
            Ссылка-приглашение не найдена или её уже отозвали. Попросите у владельца списка новую
            ссылку.
          </p>
          <Link to="/" className={buttonClasses('primary', 'md', 'mt-7')}>
            На главную
          </Link>
        </div>
      </PublicShell>
    );
  }

  if (state.status === 'error') {
    return (
      <PublicShell>
        <div className="mx-auto max-w-xl py-10 sm:py-16">
          <div className="rounded-[28px] border border-line bg-surface p-6 text-center sm:p-8">
            <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-danger-soft text-danger">
              <Link2 size={27} aria-hidden="true" />
            </div>
            <h1 className="mt-5 text-[26px] font-extrabold tracking-[-0.035em] text-ink">
              Не удалось открыть ссылку
            </h1>
            <Alert tone="error" className="mt-4 text-left">
              {state.message}
            </Alert>
            <button
              type="button"
              className={buttonClasses('primary', 'md', 'mt-6')}
              onClick={() => setReloadKey((value) => value + 1)}
            >
              Попробовать снова
            </button>
          </div>
        </div>
      </PublicShell>
    );
  }

  if (state.status === 'parent' && !authLoading && !user) {
    return <Navigate to="/login" replace state={{ from: `/invite/${token}` }} />;
  }

  if (state.status === 'parent' && acceptError) {
    return (
      <PublicShell backTo={`/invite/${token}`}>
        <div className="mx-auto max-w-xl py-10 text-center sm:py-16">
          <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-sun-soft text-sun-strong">
            <Link2 size={28} aria-hidden="true" />
          </div>
          <p className="mt-6 text-[11px] font-bold uppercase tracking-[0.2em] text-ink-faint">
            Приглашение
          </p>
          <h1 className="mt-2 text-[30px] font-extrabold tracking-[-0.04em] text-ink sm:text-[36px]">
            Не удалось открыть список
          </h1>
          <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-ink-soft">
            {acceptError}
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              className={buttonClasses('primary', 'md')}
              onClick={() => setAcceptRevision((value) => value + 1)}
            >
              Попробовать снова
            </button>
            <Link to="/" className={buttonClasses('secondary', 'md')}>
              К моим спискам
            </Link>
          </div>
        </div>
      </PublicShell>
    );
  }

  return (
    <PublicShell backTo={`/invite/${token}`}>
      <div className="mx-auto flex max-w-xl flex-col items-center py-16 text-center sm:py-24" role="status">
        <div className="grid h-16 w-16 place-items-center rounded-2xl bg-forest-soft text-forest">
          <LoaderCircle size={28} className="animate-spin" aria-hidden="true" />
        </div>
        <p className="mt-5 text-lg font-extrabold tracking-[-0.02em] text-ink">
          {state.status === 'parent' ? 'Открываем список…' : 'Проверяем ссылку…'}
        </p>
        <p className="mt-1.5 text-sm text-ink-soft">
          {state.status === 'parent'
            ? 'Подключаем ваш доступ родителя.'
            : 'Осталось совсем немного.'}
        </p>
      </div>
    </PublicShell>
  );
}
