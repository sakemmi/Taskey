import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Clock3,
  Copy,
  Eye,
  Info,
  Link2,
  PenLine,
  RefreshCw,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  UserX,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { Alert } from '../components/Alert';
import { Button, buttonClasses } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useToast } from '../contexts/ToastContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { ApiError, api } from '../lib/api';
import {
  copyText,
  errorMessage,
  formatDateTime,
  formatListUpdated,
  getInitial,
  isAbortError,
} from '../lib/utils';
import type { Connection, Connections, Invite, InviteKind, ListMeta } from '../types';

type SettingsState =
  | { status: 'loading' }
  | {
      status: 'ready';
      list: ListMeta;
      invites: Invite[];
      connections: Connections;
    }
  | { status: 'restricted'; list: ListMeta }
  | { status: 'notfound' }
  | { status: 'error'; message: string };

const inviteKindMeta: Record<
  InviteKind,
  { title: string; short: string; role: string; icon: typeof Link2; tile: string; badge: string }
> = {
  guest: {
    title: 'Гостевая ссылка',
    short: 'Гость',
    role: 'Только просмотр',
    icon: Eye,
    tile: 'bg-blue-soft text-blue',
    badge: 'bg-blue-soft text-blue',
  },
  parent: {
    title: 'Ссылка родителя',
    short: 'Родитель',
    role: 'Редактирование',
    icon: PenLine,
    tile: 'bg-forest-soft text-forest',
    badge: 'bg-forest-soft text-forest',
  },
};

function ConnectionRow({
  connection,
  busy,
  onDisconnect,
  onRestore,
}: {
  connection: Connection;
  busy: boolean;
  onDisconnect: (connection: Connection) => void;
  onRestore: (connection: Connection) => void;
}) {
  const revoked = connection.revokedAt !== null;
  return (
    <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="flex min-w-0 items-start gap-3">
        <span
          className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-extrabold ${
            revoked ? 'bg-paper-deep text-ink-faint' : 'bg-forest-soft text-forest'
          }`}
          aria-hidden="true"
        >
          {getInitial(connection.email)}
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="break-all text-sm font-bold text-ink">{connection.email}</p>
            {revoked && (
              <span className="inline-flex items-center rounded-full bg-paper-deep px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-ink-faint">
                Отключён
              </span>
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] font-medium text-ink-faint">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                revoked ? 'bg-paper-deep text-ink-faint' : 'bg-forest-soft text-forest'
              }`}
            >
              <PenLine size={12} aria-hidden="true" />
              Права родителя
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock3 size={12} aria-hidden="true" />
              {revoked
                ? `Отключён ${formatDateTime(connection.revokedAt!)}`
                : `Подключён ${formatDateTime(connection.connectedAt)}`}
            </span>
          </div>
        </div>
      </div>
      <div className="flex shrink-0 items-center justify-end">
        {revoked ? (
          <Button variant="secondary" size="sm" loading={busy} onClick={() => onRestore(connection)}>
            <UserCheck size={15} aria-hidden="true" />
            Вернуть доступ
          </Button>
        ) : (
          <Button variant="danger-ghost" size="sm" onClick={() => onDisconnect(connection)}>
            <UserX size={15} aria-hidden="true" />
            Отключить
          </Button>
        )}
      </div>
    </li>
  );
}

export function SettingsPage() {
  const { listId = '' } = useParams();
  const { success, error: toastError } = useToast();
  const [state, setState] = useState<SettingsState>({ status: 'loading' });
  const [reloadKey, setReloadKey] = useState(0);
  const [creatingKind, setCreatingKind] = useState<InviteKind | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<Invite | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [disconnectTarget, setDisconnectTarget] = useState<Connection | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  useDocumentTitle(
    state.status === 'ready' || state.status === 'restricted'
      ? `Настройки · ${state.list.title}`
      : 'Настройки доступа',
  );

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    setCreatingKind(null);
    setRevokeTarget(null);
    setRevoking(false);
    setDisconnectTarget(null);
    setDisconnecting(false);
    setRestoringId(null);

    (async () => {
      try {
        const meta = await api.lists.getMeta(listId, controller.signal);
        if (controller.signal.aborted) return;
        if (!meta.list.isOwner) {
          setState({ status: 'restricted', list: meta.list });
          return;
        }
        const [invitesResponse, connectionsResponse] = await Promise.all([
          api.lists.getInvites(listId),
          api.lists.getConnections(listId),
        ]);
        if (controller.signal.aborted) return;
        setState({
          status: 'ready',
          list: meta.list,
          invites: invitesResponse.invites,
          connections: connectionsResponse.connections,
        });
      } catch (caught) {
        if (isAbortError(caught) || controller.signal.aborted) return;
        if (caught instanceof ApiError && (caught.status === 404 || caught.status === 403)) {
          setState({ status: 'notfound' });
          return;
        }
        setState({
          status: 'error',
          message: errorMessage(caught, 'Не удалось загрузить настройки. Попробуйте ещё раз'),
        });
      }
    })();

    return () => controller.abort();
  }, [listId, reloadKey]);

  const handleCopyInvite = async (invite: Invite) => {
    const url = `${window.location.origin}${invite.path}`;
    const copied = await copyText(url);
    const meta = inviteKindMeta[invite.kind];
    if (copied) success(`${meta.title} скопирована`);
    else toastError('Не удалось скопировать автоматически. Скопируйте ссылку вручную.');
  };

  const handleShareInvite = async (invite: Invite) => {
    if (state.status !== 'ready') return;
    const url = `${window.location.origin}${invite.path}`;
    const description =
      invite.kind === 'guest'
        ? 'Гостевая ссылка: только просмотр, открывается без входа в аккаунт.'
        : 'Ссылка родителя: редактирование списка, для открытия нужен вход в аккаунт.';
    const text = [
      'Приглашение в Taski.',
      `Список «${state.list.title}».`,
      description,
      url,
    ].join('\n');
    const shareNavigator = navigator as Navigator & {
      share?: (data: { title?: string; text?: string }) => Promise<void>;
    };
    if (typeof shareNavigator.share === 'function') {
      try {
        await shareNavigator.share({ title: `Taski — ${state.list.title}`, text });
        return;
      } catch (caught) {
        if (caught instanceof DOMException && caught.name === 'AbortError') return;
      }
    }
    const copied = await copyText(text);
    if (copied) success('Приглашение скопировано — отправьте его получателю');
    else toastError('Не удалось подготовить сообщение. Скопируйте ссылку кнопкой «Скопировать».');
  };

  const handleCreateInvite = async (kind: InviteKind) => {
    if (creatingKind || state.status !== 'ready') return;
    setCreatingKind(kind);
    try {
      const response = await api.lists.createInvite(state.list.id, kind);
      setState((current) =>
        current.status === 'ready'
          ? { ...current, invites: [response.invite, ...current.invites] }
          : current,
      );
      success(`${inviteKindMeta[kind].title} создана`);
    } catch (caught) {
      if (!(caught instanceof ApiError && caught.status === 401)) {
        toastError(errorMessage(caught, 'Не удалось создать ссылку. Попробуйте ещё раз'));
      }
    } finally {
      setCreatingKind(null);
    }
  };

  const handleRevokeInvite = async () => {
    if (!revokeTarget || revoking || state.status !== 'ready') return;
    const target = revokeTarget;
    setRevoking(true);
    try {
      const response = await api.lists.revokeInvite(state.list.id, target.id);
      setState((current) =>
        current.status === 'ready' ? { ...current, invites: response.invites } : current,
      );
      setRevokeTarget(null);
      success(`${inviteKindMeta[target.kind].title} отозвана`);
    } catch (caught) {
      if (!(caught instanceof ApiError && caught.status === 401)) {
        toastError(errorMessage(caught, 'Не удалось отозвать ссылку. Попробуйте ещё раз'));
      }
    } finally {
      setRevoking(false);
    }
  };

  const handleDisconnect = async () => {
    if (!disconnectTarget || disconnecting || state.status !== 'ready') return;
    const target = disconnectTarget;
    setDisconnecting(true);
    try {
      const response = await api.lists.disconnectConnection(state.list.id, target.userId);
      setState((current) =>
        current.status === 'ready'
          ? { ...current, connections: response.connections }
          : current,
      );
      setDisconnectTarget(null);
      success(`Пользователь ${target.email} отключён от списка`);
    } catch (caught) {
      if (!(caught instanceof ApiError && caught.status === 401)) {
        toastError(errorMessage(caught, 'Не удалось отключить пользователя. Попробуйте ещё раз'));
      }
    } finally {
      setDisconnecting(false);
    }
  };

  const handleRestore = async (connection: Connection) => {
    if (restoringId || state.status !== 'ready') return;
    setRestoringId(connection.userId);
    try {
      const response = await api.lists.restoreConnection(state.list.id, connection.userId);
      setState((current) =>
        current.status === 'ready'
          ? { ...current, connections: response.connections }
          : current,
      );
      success(`Доступ для ${connection.email} восстановлен`);
    } catch (caught) {
      if (!(caught instanceof ApiError && caught.status === 401)) {
        toastError(errorMessage(caught, 'Не удалось восстановить доступ. Попробуйте ещё раз'));
      }
    } finally {
      setRestoringId(null);
    }
  };

  if (state.status === 'loading') {
    return (
      <div className="space-y-6" role="status" aria-label="Загружаем настройки доступа">
        <div className="skeleton h-5 w-28 rounded-lg" />
        <div className="space-y-3">
          <div className="skeleton h-4 w-32 rounded-lg" />
          <div className="skeleton h-11 w-96 max-w-full rounded-xl" />
          <div className="skeleton h-4 w-80 max-w-full rounded-lg" />
        </div>
        <div className="skeleton h-16 rounded-2xl" />
        <div className="skeleton h-[320px] rounded-[28px]" />
        <div className="skeleton h-[220px] rounded-[28px]" />
        <span className="sr-only">Загружаем настройки…</span>
      </div>
    );
  }

  if (state.status === 'restricted') {
    return (
      <div className="mx-auto max-w-xl py-8 text-center sm:py-14">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-blue-soft text-blue">
          <ShieldAlert size={28} aria-hidden="true" />
        </div>
        <p className="mt-6 text-[11px] font-bold uppercase tracking-[0.2em] text-blue/80">
          Только для владельца
        </p>
        <h1 className="mt-2 text-[30px] font-extrabold tracking-[-0.04em] text-ink sm:text-[36px]">
          Настройки недоступны
        </h1>
        <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-ink-soft">
          Список «{state.list.title}» открыт вам по ссылке с правами родителя. Создавать гостевые
          ссылки можно на доске списка кнопкой «Пригласить гостя», а управлять всеми ссылками и
          доступами может только владелец.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Link to={`/lists/${state.list.id}`} className={buttonClasses('primary', 'md')}>
            <ArrowLeft size={16} aria-hidden="true" />
            Вернуться к списку
          </Link>
          <Link to="/" className={buttonClasses('secondary', 'md')}>
            К моим спискам
          </Link>
        </div>
      </div>
    );
  }

  if (state.status === 'notfound') {
    return (
      <div className="mx-auto max-w-xl py-8 text-center sm:py-14">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-blue-soft text-blue">
          <Link2 size={28} aria-hidden="true" />
        </div>
        <p className="mt-6 text-[11px] font-bold uppercase tracking-[0.2em] text-blue/80">
          Доступ ограничен
        </p>
        <h1 className="mt-2 text-[30px] font-extrabold tracking-[-0.04em] text-ink sm:text-[36px]">
          Список недоступен
        </h1>
        <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-ink-soft">
          Возможно, владелец отключил ваш доступ или удалил список. Настройки доступны только
          владельцу списка.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Link to="/" className={buttonClasses('primary', 'md')}>
            К моим спискам
          </Link>
        </div>
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="mx-auto max-w-xl py-8 sm:py-14">
        <div className="rounded-[28px] border border-line bg-surface p-6 text-center sm:p-8">
          <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-danger-soft text-danger">
            <RefreshCw size={27} aria-hidden="true" />
          </div>
          <h1 className="mt-5 text-[26px] font-extrabold tracking-[-0.035em] text-ink">
            Не удалось загрузить настройки
          </h1>
          <Alert tone="error" className="mt-4 text-left">
            {state.message}
          </Alert>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Button onClick={() => setReloadKey((key) => key + 1)}>
              <RefreshCw size={16} aria-hidden="true" />
              Попробовать снова
            </Button>
            <Link to="/" className={buttonClasses('secondary', 'md')}>
              К моим спискам
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const { list, invites, connections } = state;

  return (
    <div className="space-y-6">
      <Link
        to={`/lists/${list.id}`}
        className="inline-flex items-center gap-1.5 rounded-lg text-[13px] font-semibold text-ink-faint transition-colors hover:text-forest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30"
      >
        <ArrowLeft size={15} aria-hidden="true" />
        К списку «{list.title}»
      </Link>

      <div>
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-forest/70">Настройки списка</p>
        <h1 className="mt-2 text-[30px] font-extrabold leading-[1.1] tracking-[-0.04em] text-ink sm:text-[38px]">
          Доступ по ссылке<span className="text-forest">.</span>
        </h1>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-ink-soft">
          Создавайте гостевые ссылки и ссылки родителя для списка «{list.title}». Получатель откроет
          только этот список. Последнее изменение:{' '}
          <span className="font-semibold text-ink-soft">{formatListUpdated(list.updatedAt)}</span>.
        </p>
      </div>

      <Alert tone="info" className="items-start">
        <span className="font-bold">Ссылка — приглашение к одному списку.</span> Гостевую ссылку можно
        открыть без входа в аккаунт, она даёт только просмотр. Ссылка родителя требует входа и даёт
        право редактировать задачи. Передавайте ссылки только тем, кому доверяете.
      </Alert>

      <section
        className="rounded-[28px] border border-line bg-surface p-5 shadow-[0_1px_2px_rgba(23,35,29,0.03)] sm:p-6"
        aria-labelledby="invites-heading"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-3">
            <span
              className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-forest-soft text-forest"
              aria-hidden="true"
            >
              <Link2 size={20} strokeWidth={2.1} />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-forest/75">
                Приглашения
              </p>
              <h2
                id="invites-heading"
                className="mt-1 flex flex-wrap items-center gap-2 text-xl font-extrabold tracking-[-0.025em] text-ink sm:text-[22px]"
              >
                Ссылки-приглашения
                <span className="rounded-full bg-forest-soft px-2.5 py-0.5 text-xs font-extrabold tracking-normal text-forest">
                  {invites.length}
                </span>
              </h2>
              <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-soft">
                Гостевая ссылка открывает доску без входа и только для просмотра. Ссылка родителя
                после входа даёт права редактирования. Ссылка действует, пока вы её не отзовёте.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={creatingKind === 'guest'}
              disabled={creatingKind !== null && creatingKind !== 'guest'}
              onClick={() => handleCreateInvite('guest')}
            >
              <Eye size={15} aria-hidden="true" />
              Создать гостевую
            </Button>
            <Button
              size="sm"
              loading={creatingKind === 'parent'}
              disabled={creatingKind !== null && creatingKind !== 'parent'}
              onClick={() => handleCreateInvite('parent')}
            >
              <Link2 size={15} aria-hidden="true" />
              Создать ссылку родителя
            </Button>
          </div>
        </div>

        {invites.length === 0 ? (
          <div className="mt-5 rounded-2xl border border-dashed border-line-strong bg-paper/50 px-5 py-8 text-center">
            <span
              className="mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-paper text-ink-faint"
              aria-hidden="true"
            >
              <Link2 size={20} />
            </span>
            <p className="mt-3 text-sm font-bold text-ink">Активных ссылок пока нет</p>
            <p className="mx-auto mt-1 max-w-lg text-[13px] leading-relaxed text-ink-soft">
              Создайте гостевую ссылку для просмотра без входа или ссылку родителя для совместной
              работы. Каждая ссылка открывает только этот список.
            </p>
          </div>
        ) : (
          <ul className="mt-5 space-y-3" aria-label="Ссылки-приглашения">
            {invites.map((invite) => {
              const meta = inviteKindMeta[invite.kind];
              const Icon = meta.icon;
              const url = `${window.location.origin}${invite.path}`;
              return (
                <li key={invite.id} className="rounded-2xl border border-line bg-paper/40 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <span
                        className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${meta.tile}`}
                        aria-hidden="true"
                      >
                        <Icon size={18} />
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${meta.badge}`}
                          >
                            <Icon size={12} aria-hidden="true" />
                            {meta.title}
                          </span>
                          <span className="text-[11px] font-semibold text-ink-faint">{meta.role}</span>
                        </div>
                        <p className="mt-1.5 text-[11px] font-medium text-ink-faint">
                          {invite.createdByMe
                            ? `Создана: ${formatDateTime(invite.createdAt)}`
                            : `Создал(а): ${invite.createdByEmail} · ${formatDateTime(invite.createdAt)}`}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <Button variant="primary" size="sm" onClick={() => handleCopyInvite(invite)}>
                        <Copy size={15} aria-hidden="true" />
                        Скопировать
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => handleShareInvite(invite)}>
                        <Share2 size={15} aria-hidden="true" />
                        Поделиться
                      </Button>
                      <Button variant="danger-ghost" size="sm" onClick={() => setRevokeTarget(invite)}>
                        <Trash2 size={15} aria-hidden="true" />
                        Отозвать
                      </Button>
                    </div>
                  </div>
                  <code className="mt-3 block break-all rounded-xl border border-line bg-surface px-3 py-2.5 font-mono text-[11px] leading-relaxed text-ink-soft">
                    {url}
                  </code>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section
        className="rounded-[28px] border border-line bg-surface p-5 shadow-[0_1px_2px_rgba(23,35,29,0.03)] sm:p-6"
        aria-labelledby="connections-heading"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <span
              className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-violet-soft text-violet"
              aria-hidden="true"
            >
              <Users size={20} strokeWidth={2.1} />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-violet/85">
                Управление доступом
              </p>
              <h2
                id="connections-heading"
                className="mt-1 flex flex-wrap items-center gap-2 text-xl font-extrabold tracking-[-0.025em] text-ink sm:text-[22px]"
              >
                Пользователи с правами родителя
                <span className="rounded-full bg-violet-soft px-2.5 py-0.5 text-xs font-extrabold tracking-normal text-violet">
                  {connections.active.length}
                </span>
              </h2>
              <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-soft">
                Здесь видно, кто открыл этот список по ссылке родителя. Отключённый пользователь
                сразу теряет доступ. Гости по ссылке сюда не попадают.
              </p>
            </div>
          </div>
        </div>

        {connections.active.length === 0 ? (
          <div className="mt-5 rounded-2xl border border-dashed border-line-strong bg-paper/50 px-5 py-8 text-center">
            <span
              className="mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-paper text-ink-faint"
              aria-hidden="true"
            >
              <Users size={20} />
            </span>
            <p className="mt-3 text-sm font-bold text-ink">Пока никто не подключился</p>
            <p className="mx-auto mt-1 max-w-lg text-[13px] leading-relaxed text-ink-soft">
              Когда получатель откроет ссылку родителя и войдёт в аккаунт, он появится здесь. Вы
              сможете увидеть дату подключения и отключить пользователя в любой момент.
            </p>
          </div>
        ) : (
          <ul className="mt-5 divide-y divide-line/70 overflow-hidden rounded-2xl border border-line bg-paper/40">
            {connections.active.map((connection) => (
              <ConnectionRow
                key={connection.userId}
                connection={connection}
                busy={restoringId === connection.userId}
                onDisconnect={setDisconnectTarget}
                onRestore={handleRestore}
              />
            ))}
          </ul>
        )}

        {connections.revoked.length > 0 && (
          <div className="mt-6 border-t border-line/70 pt-5">
            <h3 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.14em] text-ink-faint">
              <UserX size={14} aria-hidden="true" />
              Отключённые
              <span className="rounded-full bg-paper-deep px-2 py-0.5 text-[10px] font-extrabold tracking-normal text-ink-soft">
                {connections.revoked.length}
              </span>
            </h3>
            <ul className="mt-3 divide-y divide-line/70 overflow-hidden rounded-2xl border border-line bg-paper/40">
              {connections.revoked.map((connection) => (
                <ConnectionRow
                  key={connection.userId}
                  connection={connection}
                  busy={restoringId === connection.userId}
                  onDisconnect={setDisconnectTarget}
                  onRestore={handleRestore}
                />
              ))}
            </ul>
            <p className="mt-2.5 flex items-start gap-2 text-xs leading-relaxed text-ink-faint">
              <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              Пока доступ отозван, пользователь не сможет снова открыть список по действующей ссылке
              родителя. Нажмите «Вернуть доступ», чтобы восстановить его.
            </p>
          </div>
        )}
      </section>

      <div className="flex items-start gap-3 rounded-2xl border border-forest/15 bg-forest-soft/60 p-4 text-[13px] leading-relaxed text-forest-dark sm:p-5">
        <ShieldCheck size={19} className="mt-0.5 shrink-0" aria-hidden="true" />
        <p>
          <span className="font-bold">Что произойдёт при отзыве ссылки?</span> Гостевая ссылка сразу
          перестанет открываться. Отзыв ссылки родителя не позволит подключаться по ней новым
          пользователям, но уже подключённые сохранят доступ — отключите их отдельно в разделе выше.
        </p>
      </div>

      <ConfirmDialog
        open={disconnectTarget !== null}
        title="Отключить пользователя?"
        description={
          disconnectTarget
            ? `Пользователь ${disconnectTarget.email} потеряет доступ к списку «${list.title}».`
            : undefined
        }
        confirmLabel="Отключить доступ"
        loading={disconnecting}
        onConfirm={handleDisconnect}
        onClose={() => {
          if (!disconnecting) setDisconnectTarget(null);
        }}
      >
        {disconnectTarget
          ? 'Пока доступ отозван, пользователь не сможет снова открыть список даже по действующей ссылке. Вернуть доступ можно в разделе «Отключённые».'
          : undefined}
      </ConfirmDialog>

      <ConfirmDialog
        open={revokeTarget !== null}
        title={
          revokeTarget?.kind === 'parent'
            ? 'Отозвать ссылку родителя?'
            : 'Отозвать гостевую ссылку?'
        }
        description={
          revokeTarget?.kind === 'parent'
            ? `Новые пользователи не смогут подключиться к списку «${list.title}» по этой ссылке. Уже подключённые пользователи с правами родителя сохранят доступ, пока вы не отключите их отдельно.`
            : revokeTarget
              ? `Гостевая ссылка на список «${list.title}» сразу перестанет открываться. Гости потеряют возможность просматривать список по ней.`
              : undefined
        }
        confirmLabel="Отозвать ссылку"
        loading={revoking}
        onConfirm={handleRevokeInvite}
        onClose={() => {
          if (!revoking) setRevokeTarget(null);
        }}
      >
        Это действие нельзя отменить. При необходимости создайте новую ссылку.
      </ConfirmDialog>
    </div>
  );
}
