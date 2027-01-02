import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import {
  CheckCircle2,
  Eye,
  FolderKanban,
  FolderPlus,
  Link2,
  ListChecks,
  PenLine,
  Plus,
  RefreshCw,
  Timer,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Alert } from '../components/Alert';
import { Button } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Field, inputClass } from '../components/Field';
import { ListCard, SortableListCard } from '../components/ListCard';
import { Modal } from '../components/Modal';
import { useToast } from '../contexts/ToastContext';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { ApiError, api } from '../lib/api';
import {
  errorMessage,
  isAbortError,
  tasksWord,
} from '../lib/utils';
import type { ListSummary, ListsResponse } from '../types';

export function DashboardPage() {
  useDocumentTitle('Мои списки');
  const navigate = useNavigate();
  const { success, error: toastError } = useToast();
  const [data, setData] = useState<ListsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [createOpen, setCreateOpen] = useState(false);
  const [createTitle, setCreateTitle] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [renameTarget, setRenameTarget] = useState<ListSummary | null>(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<ListSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [isReordering, setIsReordering] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    api.lists
      .all(controller.signal)
      .then((response) => {
        setData(response);
        setLoadError(null);
      })
      .catch((caught: unknown) => {
        if (isAbortError(caught)) return;
        setLoadError(errorMessage(caught, 'Не удалось загрузить списки. Попробуйте ещё раз'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [reloadKey]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const summary = useMemo(() => {
    const owned = data?.owned ?? [];
    const total = owned.reduce((sum, list) => sum + list.totalTasks, 0);
    const done = owned.reduce((sum, list) => sum + list.doneTasks, 0);
    return {
      lists: owned.length,
      shared: data?.shared.length ?? 0,
      total,
      done,
      todo: Math.max(0, total - done),
    };
  }, [data]);

  const openCreate = () => {
    setCreateTitle('');
    setCreateError(null);
    setCreateOpen(true);
  };

  const closeCreate = () => {
    if (creating) return;
    setCreateOpen(false);
    setCreateError(null);
  };

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (creating) return;
    const title = createTitle.trim();
    if (!title) {
      setCreateError('Введите название списка');
      return;
    }
    setCreateError(null);
    setCreating(true);
    try {
      const response = await api.lists.create(title);
      setCreateOpen(false);
      success('Список создан. Добавьте первую задачу');
      navigate(`/lists/${response.list.id}`);
    } catch (caught) {
      setCreateError(errorMessage(caught, 'Не удалось создать список. Попробуйте ещё раз'));
      setCreating(false);
    }
  };

  const openRename = (list: ListSummary) => {
    setRenameTarget(list);
    setRenameTitle(list.title);
    setRenameError(null);
  };

  const closeRename = () => {
    if (renaming) return;
    setRenameTarget(null);
    setRenameError(null);
  };

  const handleRename = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!renameTarget || renaming) return;
    const title = renameTitle.trim();
    if (!title) {
      setRenameError('Введите название списка');
      return;
    }
    setRenameError(null);
    setRenaming(true);
    try {
      const response = await api.lists.rename(renameTarget.id, title);
      setData((current) =>
        current
          ? {
              ...current,
              owned: current.owned.map((list) =>
                list.id === renameTarget.id
                  ? { ...list, title: response.list.title, updatedAt: response.list.updatedAt }
                  : list,
              ),
            }
          : current,
      );
      setRenameTarget(null);
      success('Список переименован');
    } catch (caught) {
      setRenameError(errorMessage(caught, 'Не удалось переименовать список. Попробуйте ещё раз'));
    } finally {
      setRenaming(false);
    }
  };

  const closeDelete = () => {
    if (deleting) return;
    setDeleteTarget(null);
  };

  const handleDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await api.lists.remove(deleteTarget.id);
      const deletedTitle = deleteTarget.title;
      setData((current) =>
        current ? { ...current, owned: current.owned.filter((list) => list.id !== deleteTarget.id) } : current,
      );
      setDeleteTarget(null);
      success(`Список «${deletedTitle}» удалён`);
    } catch (caught) {
      if (!(caught instanceof ApiError && caught.status === 401)) {
        toastError(errorMessage(caught, 'Не удалось удалить список. Попробуйте ещё раз'));
      }
    } finally {
      setDeleting(false);
    }
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id || !data || isReordering) return;
    const oldIndex = data.owned.findIndex((list) => list.id === active.id);
    const newIndex = data.owned.findIndex((list) => list.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;

    const previous = data;
    const reordered = arrayMove(data.owned, oldIndex, newIndex).map((list, index) => ({
      ...list,
      position: index,
    }));
    setData({ ...data, owned: reordered });
    setIsReordering(true);
    try {
      const response = await api.lists.reorder(reordered.map((list) => list.id));
      setData(response);
      success('Порядок списков сохранён');
    } catch (caught) {
      setData(previous);
      if (!(caught instanceof ApiError && caught.status === 401)) {
        toastError(errorMessage(caught, 'Не удалось сохранить порядок. Попробуйте ещё раз'));
      }
    } finally {
      setIsReordering(false);
    }
  };

  const owned = data?.owned ?? [];
  const shared = data?.shared ?? [];

  const stats: Array<{
    label: string;
    value: string | number;
    icon: typeof FolderKanban;
    tone: string;
    title?: string;
  }> = [
    { label: 'Мои списки', value: loading && !data ? '—' : summary.lists, icon: FolderKanban, tone: 'bg-forest-soft text-forest' },
    { label: 'Всего задач', value: loading && !data ? '—' : summary.total, icon: ListChecks, tone: 'bg-blue-soft text-blue' },
    { label: 'Выполнено', value: loading && !data ? '—' : summary.done, icon: CheckCircle2, tone: 'bg-lime-soft text-forest' },
    { label: 'Осталось', value: loading && !data ? '—' : summary.todo, icon: Timer, tone: 'bg-sun-soft text-sun-strong' },
    {
      label: 'По ссылке',
      value: loading && !data ? '—' : summary.shared,
      icon: Link2,
      tone: 'bg-violet-soft text-violet',
      title: 'Списки, к которым вы получили права родителя по ссылке',
    },
  ];

  return (
    <div className="space-y-6 sm:space-y-8">
      <section className="hero-enter relative isolate overflow-hidden rounded-[32px] bg-brand px-6 py-8 text-white shadow-[0_32px_80px_-48px_rgba(20,69,53,0.9)] sm:px-9 sm:py-10 lg:px-11 lg:py-12">
        <div className="hero-grid pointer-events-none absolute inset-0" aria-hidden="true" />
        <div
          className="pointer-events-none absolute -right-20 -top-28 h-96 w-96 rounded-full bg-lime/[0.16] blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-36 left-1/3 h-80 w-80 rounded-full bg-[#7bc7a5]/10 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative z-10 grid items-center gap-10 xl:grid-cols-[minmax(0,1fr)_350px]">
          <div className="max-w-2xl">
            <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-lime/90">
              Личный штаб задач
            </p>
            <h1 className="mt-4 text-[32px] font-extrabold leading-[1.07] tracking-[-0.04em] sm:text-[42px] lg:text-[48px]">
              Задачи под вашим контролем<span className="text-lime">.</span>
            </h1>
            <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-white/70">
              Собирайте дела в отдельные списки и делитесь ими по ссылке. Гостевая ссылка открывает
              доску без входа и только для просмотра, ссылка родителя после входа даёт редактирование.
              Доступ всегда ограничен одним списком.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Button variant="lime" size="lg" onClick={openCreate}>
                <Plus size={18} aria-hidden="true" />
                Новый список
              </Button>
            </div>
          </div>

          <div className="relative hidden h-[236px] xl:block" aria-hidden="true">
            <div className="absolute left-0 top-0 w-[272px] -rotate-[5deg] rounded-[24px] border border-white/15 bg-white/[0.08] p-5 shadow-[0_28px_50px_-24px_rgba(0,0,0,0.5)] backdrop-blur-md">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-white/55">
                  <PenLine size={12} aria-hidden="true" />
                  Ссылка родителя
                </span>
                <span className="rounded-full bg-lime/20 px-2.5 py-1 text-[10px] font-bold text-lime">
                  Редактирование
                </span>
              </div>
              <div className="mt-4 break-all rounded-xl border border-white/10 bg-black/20 px-3.5 py-3 font-mono text-[11px] tracking-tight text-white/85">
                localhost:5173/invite/7fK2••••••••
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-4">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.16em] text-white/40">Доступ</p>
                  <p className="mt-1 text-[13px] font-bold text-white">Только этот список</p>
                </div>
              </div>
            </div>
            <div className="absolute -bottom-2 -right-3 w-[204px] rotate-[5deg] rounded-[20px] border border-white/15 bg-[#164b3a] p-4 shadow-[0_24px_40px_-20px_rgba(0,0,0,0.55)]">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-white/55">
                  <Eye size={12} aria-hidden="true" />
                  Гостевая ссылка
                </span>
              </div>
              <p className="mt-3 break-all font-mono text-[11px] text-white/80">
                localhost:5173/invite/9pQ4••••••••
              </p>
              <p className="mt-2 text-[11px] font-semibold text-[#b8d9f0]">Только просмотр · без входа</p>
            </div>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" aria-label="Сводка по спискам">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div
              key={stat.label}
              className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3.5 shadow-[0_1px_2px_rgba(23,35,29,0.03)]"
              title={stat.title}
              aria-label={stat.title ? `${stat.label}: ${stat.title}` : undefined}
            >
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${stat.tone}`} aria-hidden="true">
                <Icon size={19} />
              </span>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-faint sm:text-[11px]">
                  {stat.label}
                </p>
                <p className="mt-0.5 text-[22px] font-extrabold leading-none tracking-[-0.03em] text-ink sm:text-2xl">
                  {stat.value}
                </p>
              </div>
            </div>
          );
        })}
      </section>

      {loadError && (
        <Alert tone="error" className="items-center">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{loadError}</span>
            <Button variant="secondary" size="sm" onClick={() => setReloadKey((key) => key + 1)}>
              <RefreshCw size={14} aria-hidden="true" />
              Повторить
            </Button>
          </div>
        </Alert>
      )}

      <section aria-labelledby="owned-heading">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-forest/70">Ваши пространства</p>
            <h2 id="owned-heading" className="mt-1.5 flex items-center gap-2.5 text-[26px] font-extrabold tracking-[-0.035em] text-ink sm:text-[30px]">
              Мои списки
              {data && (
                <span className="rounded-full bg-forest-soft px-2.5 py-1 text-xs font-extrabold tracking-normal text-forest">
                  {owned.length}
                </span>
              )}
            </h2>
          </div>
          {owned.length > 1 && (
            <p className="hidden items-center gap-1.5 text-xs text-ink-faint sm:inline-flex">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-line bg-surface text-ink-faint">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                  <circle cx="4" cy="3" r="1.2" />
                  <circle cx="8" cy="3" r="1.2" />
                  <circle cx="4" cy="6" r="1.2" />
                  <circle cx="8" cy="6" r="1.2" />
                  <circle cx="4" cy="9" r="1.2" />
                  <circle cx="8" cy="9" r="1.2" />
                </svg>
              </span>
              Перетаскивайте за ручку, чтобы изменить порядок
            </p>
          )}
        </div>

        {loading && !data ? (
          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2].map((item) => (
              <div key={item} className="skeleton h-[312px] rounded-[28px]" aria-hidden="true" />
            ))}
            <span className="sr-only">Загружаем списки…</span>
          </div>
        ) : owned.length === 0 ? (
          <div className="mt-5 flex flex-col items-center justify-center rounded-[28px] border border-dashed border-line-strong bg-surface/60 px-6 py-12 text-center sm:py-16">
            <div className="grid h-16 w-16 place-items-center rounded-2xl bg-forest-soft text-forest" aria-hidden="true">
              <FolderPlus size={29} />
            </div>
            <h3 className="mt-5 text-xl font-extrabold tracking-[-0.025em] text-ink">Создайте первый список</h3>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-soft">
              Разделите задачи по проектам или сферам жизни. После создания списка вы сможете создать
              гостевую ссылку или ссылку родителя.
            </p>
            <Button className="mt-6" onClick={openCreate}>
              <Plus size={17} aria-hidden="true" />
              Новый список
            </Button>
          </div>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={owned.map((list) => list.id)} strategy={rectSortingStrategy}>
              <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {owned.map((list) => (
                  <SortableListCard
                    key={list.id}
                    list={list}
                    disabled={isReordering}
                    onRename={openRename}
                    onDelete={setDeleteTarget}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        )}
      </section>

      {shared.length > 0 && (
        <section aria-labelledby="shared-heading">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-blue/80">Доступ по ссылке</p>
              <h2 id="shared-heading" className="mt-1.5 flex items-center gap-2.5 text-[26px] font-extrabold tracking-[-0.035em] text-ink sm:text-[30px]">
                Списки, открытые мне
                <span className="rounded-full bg-blue-soft px-2.5 py-1 text-xs font-extrabold tracking-normal text-blue">
                  {shared.length}
                </span>
              </h2>
            </div>
            <p className="text-xs text-ink-faint">Списки других владельцев, к которым у вас есть права родителя</p>
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {shared.map((list) => (
              <ListCard key={list.id} list={list} shared />
            ))}
          </div>
        </section>
      )}

      <Modal
        open={createOpen}
        onClose={closeCreate}
        title="Новый список"
        description="Дайте списку понятное название. Ссылки-приглашения можно создать после открытия списка."
        size="sm"
        preventClose={creating}
        footer={
          <>
            <Button variant="secondary" onClick={closeCreate} disabled={creating}>
              Отмена
            </Button>
            <Button type="submit" form="create-list-form" loading={creating}>
              Создать список
            </Button>
          </>
        }
      >
        <form id="create-list-form" onSubmit={handleCreate} className="space-y-4" noValidate>
          {createError && <Alert tone="error">{createError}</Alert>}
          <Field label="Название списка" htmlFor="create-list-title" hint="Например: «Работа», «Дом» или «Запуск проекта».">
            <input
              id="create-list-title"
              name="title"
              className={inputClass}
              placeholder="Введите название"
              value={createTitle}
              onChange={(event) => {
                setCreateTitle(event.target.value);
                if (createError) setCreateError(null);
              }}
              maxLength={80}
              autoComplete="off"
              autoFocus
            />
          </Field>
        </form>
      </Modal>

      <Modal
        open={renameTarget !== null}
        onClose={closeRename}
        title="Переименовать список"
        description={renameTarget ? `Новое название для списка «${renameTarget.title}».` : undefined}
        size="sm"
        preventClose={renaming}
        footer={
          <>
            <Button variant="secondary" onClick={closeRename} disabled={renaming}>
              Отмена
            </Button>
            <Button type="submit" form="rename-list-form" loading={renaming}>
              Сохранить
            </Button>
          </>
        }
      >
        <form id="rename-list-form" onSubmit={handleRename} className="space-y-4" noValidate>
          {renameError && <Alert tone="error">{renameError}</Alert>}
          <Field label="Название списка" htmlFor="rename-list-title">
            <input
              id="rename-list-title"
              name="title"
              className={inputClass}
              value={renameTitle}
              onChange={(event) => {
                setRenameTitle(event.target.value);
                if (renameError) setRenameError(null);
              }}
              maxLength={80}
              autoComplete="off"
              autoFocus
            />
          </Field>
        </form>
      </Modal>

      <ConfirmDialog
        open={deleteTarget !== null}
        title={deleteTarget ? `Удалить список «${deleteTarget.title}»?` : 'Удалить список?'}
        description="Список, все его задачи и выданные ссылки будут удалены без возможности восстановления."
        confirmLabel="Удалить список"
        loading={deleting}
        onConfirm={handleDelete}
        onClose={closeDelete}
      >
        {deleteTarget && deleteTarget.totalTasks > 0
          ? `В списке ${deleteTarget.totalTasks} ${tasksWord(deleteTarget.totalTasks)}. Пользователи с правами родителя и гости потеряют доступ.`
          : 'Пользователи с правами родителя и гости потеряют доступ.'}
      </ConfirmDialog>
    </div>
  );
}
