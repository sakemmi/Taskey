import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Clock3,
  Copy,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  LockKeyhole,
  RefreshCw,
  Share2,
  ShieldCheck,
  UserCheck,
  Users,
  UserX,
  PenLine,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { Alert } from '../components/Alert';
import { Button, buttonClasses } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useToast } from '../contexts/ToastContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { ApiError, api } from '../lib/api';
import {
  cn,
  copyText,
  errorMessage,
  formatDateTime,
  formatListUpdated,
  getInitial,
  isAbortError,
} from '../lib/utils';
import type { Connection, Connections, KeysResponse, ListMeta } from '../types';

type KeyKind = 'parent' | 'share';

type SettingsState =
  | { status: 'loading' }
  | { status: 'ready'; list: ListMeta; keys: KeysResponse; connections: Connections }
  | { status: 'restricted'; list: ListMeta }
  | { status: 'notfound' }
  | { status: 'error'; message: string };

const keyCards: Array<{
  kind: KeyKind;
  title: string;
  subtitle: string;
  role: string;
  description: string;
  icon: typeof PenLine;
  tile: string;
  badge: string;
  field: keyof KeysResponse;
}> = [
  {
    kind: 'parent',
    title: 'Parent Key',
    subtitle: 'Полный доступ к задачам',
    role: 'Редактор',
    description:
      'Позволяет просматривать список, создавать, редактировать, завершать и удалять задачи. Не открывает другие списки владельца и не даёт прав на переименование, удаление списка или управление ключами.',
    icon: PenLine,
    tile: 'bg-forest-soft text-forest',
    badge: 'bg-forest-soft text-forest',
    field: 'parentKey',
  },
  {
    kind: 'share',
    title: 'Share Key',
    subtitle: 'Доступ только для чтения',
    role: 'Просмотр',
    description:
      'Позволяет просматривать задачи, описания, статусы, сроки, даты создания и выполнения, применять фильтры и сортировку. Создавать, изменять или удалять что-либо по этому ключу нельзя — сервер отклонит такие запросы.',
    icon: Eye,
    tile: 'bg-blue-soft text-blue',
    badge: 'bg-blue-soft text-blue',
    field: 'shareKey',
  },
];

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
  const editor = connection.role === 'editor';
  return (
    <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="flex min-w-0 items-start gap-3">
        <span
          className={cn(
            'grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-extrabold',
            revoked
              ? 'bg-paper-deep text-ink-faint'
              : editor
                ? 'bg-forest-soft text-forest'
                : 'bg-blue-soft text-blue',
          )}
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
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold',
                revoked
                  ? 'bg-paper-deep text-ink-faint'
                  : editor
                    ? 'bg-forest-soft text-forest'
                    : 'bg-blue-soft text-blue',
              )}
              title={editor ? 'Подключён по Parent Key' : 'Подключён по Share Key'}
            >
              {editor ? <PenLine size={12} aria-hidden="true" /> : <Eye size={12} aria-hidden="true" />}
              {editor ? 'Parent Key · редактор' : 'Share Key · просмотр'}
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
  const [revealed, setRevealed] = useState<Record<KeyKind, boolean>>({
    parent: false,
    share: false,
  });
  const [regenTarget, setRegenTarget] = useState<KeyKind | null>(null);
  const [regenerating, setRegenerating] = useState(false);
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
    setRevealed({ parent: false, share: false });
    setRegenTarget(null);
    setRegenerating(false);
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
        const [keys, connectionsResponse] = await Promise.all([
          api.lists.getKeys(listId),
          api.lists.getConnections(listId),
        ]);
        if (controller.signal.aborted) return;
        setState({
          status: 'ready',
          list: meta.list,
          keys,
          connections: connectionsResponse.connections,
        });
      } catch (caught) {
        if (isAbortError(caught) || controller.signal.aborted) return;
        if (caught instanceof ApiError && caught.status === 404) {
          setState({ status: 'notfound' });
          return;
        }
        if (caught instanceof ApiError && caught.status === 403) {
          // Доступ могли отозвать между запросами метаданных и ключей.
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

  const handleCopy = async (value: string, label: string) => {
    const copied = await copyText(value);
    if (copied) success(`${label} скопирован в буфер обмена`);
    else toastError('Не удалось скопировать автоматически. Выделите ключ и скопируйте вручную.');
  };

  const handleShare = async (kind: KeyKind, key: string) => {
    if (state.status !== 'ready') return;
    const roleText = kind === 'parent' ? 'Parent Key (редактирование)' : 'Share Key (только просмотр)';
    const text = [
      `Доступ к списку «${state.list.title}» в Taskey.`,
      `${roleText}: ${key}`,
      `Откройте ${window.location.origin}/access и введите ключ.`,
    ].join('\n');
    const shareNavigator = navigator as Navigator & {
      share?: (data: { title?: string; text?: string }) => Promise<void>;
    };
    if (typeof shareNavigator.share === 'function') {
      try {
        await shareNavigator.share({ title: `Taskey — ${state.list.title}`, text });
        return;
      } catch (caught) {
        if (caught instanceof DOMException && caught.name === 'AbortError') return;
      }
    }
    const copied = await copyText(text);
    if (copied) success('Сообщение с ключом скопировано — отправьте его получателю');
    else toastError('Не удалось подготовить сообщение. Скопируйте ключ кнопкой «Скопировать».');
  };

  const handleRegenerate = async () => {
    if (!regenTarget || regenerating || state.status !== 'ready') return;
    const target = regenTarget;
    setRegenerating(true);
    try {
      const keys = await api.lists.regenerateKeys(state.list.id, target);
      let connections = state.connections;
      try {
        const connectionsResponse = await api.lists.getConnections(state.list.id);
        connections = connectionsResponse.connections;
      } catch {
        // Ключи уже перегенерированы; список подключений обновится при следующем открытии страницы.
      }
      setState((current) =>
        current.status === 'ready'
          ? {
              ...current,
              keys,
              connections,
              list: { ...current.list, updatedAt: new Date().toISOString() },
            }
          : current,
      );
      setRevealed((current) => ({ ...current, [target]: true }));
      setRegenTarget(null);
      success(
        `${target === 'parent' ? 'Parent Key' : 'Share Key'} перегенерирован. Старый ключ больше не действует`,
      );
    } catch (caught) {
      if (!(caught instanceof ApiError && caught.status === 401)) {
        toastError(errorMessage(caught, 'Не удалось перегенерировать ключ. Попробуйте ещё раз'));
      }
    } finally {
      setRegenerating(false);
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
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="skeleton h-[390px] rounded-[28px]" />
          <div className="skeleton h-[390px] rounded-[28px]" />
        </div>
        <div className="skeleton h-[220px] rounded-[28px]" />
        <span className="sr-only">Загружаем настройки…</span>
      </div>
    );
  }

  if (state.status === 'restricted') {
    return (
      <div className="mx-auto max-w-xl py-8 text-center sm:py-14">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-blue-soft text-blue">
          <LockKeyhole size={28} aria-hidden="true" />
        </div>
        <p className="mt-6 text-[11px] font-bold uppercase tracking-[0.2em] text-blue/80">
          Только для владельца
        </p>
        <h1 className="mt-2 text-[30px] font-extrabold tracking-[-0.04em] text-ink sm:text-[36px]">
          Настройки недоступны
        </h1>
        <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-ink-soft">
          Список «{state.list.title}» открыт вам по ключу с правом{' '}
          {state.list.role === 'editor' ? 'редактирования задач' : 'просмотра'}. Управлять ключами и
          настройками доступа может только владелец списка.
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
          <KeyRound size={28} aria-hidden="true" />
        </div>
        <p className="mt-6 text-[11px] font-bold uppercase tracking-[0.2em] text-blue/80">Доступ ограничен</p>
        <h1 className="mt-2 text-[30px] font-extrabold tracking-[-0.04em] text-ink sm:text-[36px]">
          Список недоступен
        </h1>
        <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-ink-soft">
          Возможно, владелец отозвал доступ или ключ был перегенерирован. Настройки доступны только
          владельцу списка.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Link to="/" className={buttonClasses('primary', 'md')}>
            К моим спискам
          </Link>
          <Link to="/access" className={buttonClasses('secondary', 'md')}>
            <KeyRound size={16} aria-hidden="true" />
            Ввести ключ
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

  // state.status === 'ready'
  const { list, keys, connections } = state;
  const regenCard = keyCards.find((card) => card.kind === regenTarget);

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
          Доступ по ключам<span className="text-forest">.</span>
        </h1>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-ink-soft">
          Для списка «{list.title}» созданы два независимых ключа. Передайте получателю подходящий
          ключ — он откроет только этот список. Последнее изменение:{' '}
          <span className="font-semibold text-ink-soft">{formatListUpdated(list.updatedAt)}</span>.
        </p>
      </div>

      <Alert tone="info" className="items-start">
        <span className="font-bold">Ключи — как пароли к списку.</span> Передавайте их только тем, кому
        доверяете. В базе данных ключи не хранятся в открытом виде: для поиска используется HMAC-хеш,
        а показанная вам копия зашифрована AES-256-GCM. Проверка прав выполняется на сервере при
        каждом запросе.
      </Alert>

      <div className="grid gap-5 lg:grid-cols-2">
        {keyCards.map((card) => {
          const Icon = card.icon;
          const keyValue = keys[card.field];
          const isRevealed = revealed[card.kind];
          const masked = `${keyValue.slice(0, 3)}${'•'.repeat(36)}`;
          return (
            <section
              key={card.kind}
              className="flex flex-col rounded-[28px] border border-line bg-surface p-5 shadow-[0_1px_2px_rgba(23,35,29,0.03)] sm:p-6"
              aria-labelledby={`key-title-${card.kind}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className={`grid h-11 w-11 place-items-center rounded-2xl ${card.tile}`} aria-hidden="true">
                    <Icon size={20} strokeWidth={2.1} />
                  </span>
                  <div>
                    <h2 id={`key-title-${card.kind}`} className="text-lg font-extrabold tracking-[-0.02em] text-ink">
                      {card.title}
                    </h2>
                    <p className="mt-0.5 text-[11px] font-bold uppercase tracking-[0.12em] text-ink-faint">
                      {card.subtitle}
                    </p>
                  </div>
                </div>
                <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1.5 text-[11px] font-bold ${card.badge}`}>
                  {card.role}
                </span>
              </div>

              <p className="mt-4 flex-1 text-sm leading-relaxed text-ink-soft">{card.description}</p>

              <div className="mt-5">
                <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.12em] text-ink-faint">
                  Значение ключа
                </p>
                <div className="flex min-h-[86px] items-center rounded-2xl border border-line bg-paper/75 px-4 py-3.5">
                  <code
                    className={`block w-full break-all font-mono text-[13px] leading-relaxed sm:text-sm ${
                      isRevealed ? 'text-ink' : 'select-none text-ink-faint'
                    }`}
                    aria-label={`${card.title}: ${isRevealed ? 'ключ показан' : 'ключ скрыт'}`}
                  >
                    {isRevealed ? keyValue : masked}
                  </code>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button variant="primary" size="sm" onClick={() => handleCopy(keyValue, card.title)}>
                  <Copy size={15} aria-hidden="true" />
                  Скопировать
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleShare(card.kind, keyValue)}
                >
                  <Share2 size={15} aria-hidden="true" />
                  Поделиться
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setRevealed((current) => ({ ...current, [card.kind]: !current[card.kind] }))
                  }
                  aria-pressed={isRevealed}
                >
                  {isRevealed ? (
                    <EyeOff size={15} aria-hidden="true" />
                  ) : (
                    <Eye size={15} aria-hidden="true" />
                  )}
                  {isRevealed ? 'Скрыть' : 'Показать'}
                </Button>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line/70 pt-4">
                <p className="flex items-start gap-2 text-xs leading-relaxed text-ink-faint">
                  <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                  После регенерации старый ключ перестанет работать сразу.
                </p>
                <Button variant="danger-ghost" size="sm" onClick={() => setRegenTarget(card.kind)}>
                  <RefreshCw size={14} aria-hidden="true" />
                  Перегенерировать
                </Button>
              </div>
            </section>
          );
        })}
      </div>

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
                Подключённые пользователи
                <span className="rounded-full bg-violet-soft px-2.5 py-0.5 text-xs font-extrabold tracking-normal text-violet">
                  {connections.active.length}
                </span>
              </h2>
              <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-soft">
                Здесь видно, кто открыл этот список по ключу и каким ключом пользуется. Отключённый
                пользователь сразу теряет доступ.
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
              Когда получатель введёт Share Key или Parent Key на странице «Подключиться по ключу»,
              он появится здесь. Вы сможете увидеть тип ключа и отключить пользователя в любой момент.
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.14em] text-ink-faint">
                <UserX size={14} aria-hidden="true" />
                Отключённые
                <span className="rounded-full bg-paper-deep px-2 py-0.5 text-[10px] font-extrabold tracking-normal text-ink-soft">
                  {connections.revoked.length}
                </span>
              </h3>
            </div>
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
              Пока доступ отозван, пользователь не сможет снова открыть список по действующему ключу.
              Нажмите «Вернуть доступ», чтобы восстановить его. Регенерация ключа, по которому был
              выдан доступ, также удаляет запись об отключении.
            </p>
          </div>
        )}
      </section>

      <div className="flex items-start gap-3 rounded-2xl border border-forest/15 bg-forest-soft/60 p-4 text-[13px] leading-relaxed text-forest-dark sm:p-5">
        <ShieldCheck size={19} className="mt-0.5 shrink-0" aria-hidden="true" />
        <p>
          <span className="font-bold">Что произойдёт при регенерации?</span> Старый ключ и доступы,
          выданные по нему, перестанут действовать. Второй ключ продолжит работать. Если нужно
          закрыть оба доступа сразу, перегенерируйте оба ключа.
        </p>
      </div>

      <ConfirmDialog
        open={disconnectTarget !== null}
        title="Отключить пользователя?"
        description={
          disconnectTarget
            ? `Пользователь ${disconnectTarget.email} потеряет доступ к списку «${list.title}». Его подключение по ${
                disconnectTarget.keyType === 'parent' ? 'Parent Key' : 'Share Key'
              } будет отозвано.`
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
          ? `Пока доступ отозван, пользователь не сможет повторно подключиться по действующему ключу. Вы сможете вернуть доступ в разделе «Отключённые» или перегенерировать ключ.`
          : undefined}
      </ConfirmDialog>

      <ConfirmDialog
        open={regenTarget !== null}
        title={regenCard ? `Перегенерировать ${regenCard.title}?` : 'Перегенерировать ключ?'}
        description={
          regenTarget === 'parent'
            ? 'Старый Parent Key перестанет работать сразу. Все, кто подключился по нему, потеряют доступ к списку. Share Key и доступы по нему останутся без изменений.'
            : 'Старый Share Key перестанет работать сразу. Все, кто подключился по нему, потеряют доступ к списку. Parent Key и доступы по нему останутся без изменений.'
        }
        confirmLabel="Перегенерировать"
        loading={regenerating}
        onConfirm={handleRegenerate}
        onClose={() => {
          if (!regenerating) setRegenTarget(null);
        }}
      >
        Новый ключ будет показан в карточке. Это действие нельзя отменить.
      </ConfirmDialog>
    </div>
  );
}
