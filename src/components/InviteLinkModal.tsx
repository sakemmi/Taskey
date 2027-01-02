import { useEffect, useState } from 'react';
import { Copy, Eye, Link2, Plus, Share2, Trash2 } from 'lucide-react';
import { Alert } from './Alert';
import { Button } from './Button';
import { Modal } from './Modal';
import { useToast } from '../contexts/ToastContext';
import { api } from '../lib/api';
import {
  copyText,
  errorMessage,
  formatListUpdated,
  isAbortError,
} from '../lib/utils';
import type { Invite } from '../types';

function fullInviteUrl(path: string): string {
  return `${window.location.origin}${path}`;
}

export function InviteLinkModal({
  open,
  listId,
  listTitle,
  onClose,
}: {
  open: boolean;
  listId: string;
  listTitle: string;
  onClose: () => void;
}) {
  const { success, error: toastError } = useToast();
  const [invites, setInvites] = useState<Invite[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    api.lists
      .getInvites(listId)
      .then((response) => {
        if (controller.signal.aborted) return;
        setInvites(response.invites.filter((invite) => invite.kind === 'guest'));
      })
      .catch((caught: unknown) => {
        if (isAbortError(caught) || controller.signal.aborted) return;
        setError(errorMessage(caught, 'Не удалось загрузить гостевые ссылки'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, listId, reloadKey]);

  const handleCreate = async () => {
    if (creating) return;
    setCreating(true);
    setError(null);
    try {
      const response = await api.lists.createInvite(listId, 'guest');
      setInvites((current) => [response.invite, ...current]);
      success('Гостевая ссылка создана');
    } catch (caught) {
      setError(errorMessage(caught, 'Не удалось создать ссылку. Попробуйте ещё раз'));
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async (invite: Invite) => {
    const copied = await copyText(fullInviteUrl(invite.path));
    if (copied) success('Гостевая ссылка скопирована');
    else toastError('Не удалось скопировать ссылку. Скопируйте её вручную.');
  };

  const handleShare = async (invite: Invite) => {
    const url = fullInviteUrl(invite.path);
    const text = `Приглашение в Taski.\nСписок «${listTitle}».\nГостевая ссылка (только просмотр): ${url}`;
    const shareNavigator = navigator as Navigator & {
      share?: (data: { title?: string; text?: string }) => Promise<void>;
    };
    if (typeof shareNavigator.share === 'function') {
      try {
        await shareNavigator.share({ title: `Taski — ${listTitle}`, text });
        return;
      } catch (caught) {
        if (caught instanceof DOMException && caught.name === 'AbortError') return;
      }
    }
    const copied = await copyText(text);
    if (copied) success('Сообщение с гостевой ссылкой скопировано');
    else toastError('Не удалось подготовить сообщение. Скопируйте ссылку кнопкой «Скопировать».');
  };

  const handleRevoke = async (invite: Invite) => {
    if (revokingId) return;
    setRevokingId(invite.id);
    setError(null);
    try {
      const response = await api.lists.revokeInvite(listId, invite.id);
      setInvites(response.invites.filter((item) => item.kind === 'guest'));
      success('Ссылка отозвана');
    } catch (caught) {
      setError(errorMessage(caught, 'Не удалось отозвать ссылку. Попробуйте ещё раз'));
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Пригласить гостя"
      description="Гость сможет открыть список по ссылке без входа в аккаунт. Ему будут доступны только просмотр, фильтры и сортировка."
      size="lg"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Закрыть
        </Button>
      }
    >
      <div className="space-y-4">
        {error && (
          <Alert tone="error">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{error}</span>
              <Button variant="secondary" size="sm" onClick={() => setReloadKey((value) => value + 1)}>
                Повторить
              </Button>
            </div>
          </Alert>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-paper/50 p-4">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-sm font-bold text-ink">
              <Eye size={16} className="text-blue" aria-hidden="true" />
              Гостевой доступ
            </p>
            <p className="mt-1 text-xs leading-relaxed text-ink-soft">
              Ссылка работает без входа и открывает только этот список. Изменять задачи по ней нельзя.
            </p>
          </div>
          <Button onClick={handleCreate} loading={creating}>
            <Plus size={16} aria-hidden="true" />
            Создать гостевую ссылку
          </Button>
        </div>

        {loading ? (
          <div className="space-y-3" role="status" aria-label="Загружаем гостевые ссылки">
            <div className="skeleton h-28 rounded-2xl" />
            <div className="skeleton h-28 rounded-2xl" />
          </div>
        ) : invites.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line-strong px-5 py-7 text-center">
            <span className="mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-blue-soft text-blue" aria-hidden="true">
              <Link2 size={20} />
            </span>
            <p className="mt-3 text-sm font-bold text-ink">Активных гостевых ссылок пока нет</p>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-ink-soft">
              Создайте ссылку и отправьте её гостю. Если ссылка станет не нужна, отзовите её — она сразу перестанет работать.
            </p>
          </div>
        ) : (
          <ul className="space-y-3" aria-label="Гостевые ссылки">
            {invites.map((invite) => {
              const url = fullInviteUrl(invite.path);
              const createdAt = formatListUpdated(invite.createdAt);
              return (
                <li key={invite.id} className="rounded-2xl border border-line bg-paper/40 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-soft px-2.5 py-1 text-[11px] font-bold text-blue">
                        <Eye size={12} aria-hidden="true" />
                        Гостевая ссылка
                      </span>
                      <span className="text-[11px] font-medium text-ink-faint">
                        {invite.createdByMe ? `Создана: ${createdAt}` : `Создал(а): ${invite.createdByEmail} · ${createdAt}`}
                      </span>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <code className="min-w-0 flex-1 break-all rounded-xl border border-line bg-surface px-3 py-2.5 font-mono text-[11px] leading-relaxed text-ink-soft">
                      {url}
                    </code>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <Button variant="primary" size="sm" onClick={() => handleCopy(invite)}>
                        <Copy size={15} aria-hidden="true" />
                        Скопировать
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => handleShare(invite)}>
                        <Share2 size={15} aria-hidden="true" />
                        Поделиться
                      </Button>
                      <Button
                        variant="danger-ghost"
                        size="sm"
                        loading={revokingId === invite.id}
                        disabled={revokingId !== null && revokingId !== invite.id}
                        onClick={() => handleRevoke(invite)}
                      >
                        <Trash2 size={15} aria-hidden="true" />
                        Отозвать
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}
