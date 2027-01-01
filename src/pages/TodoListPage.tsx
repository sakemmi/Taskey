import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { DragEndEvent, DragStartEvent } from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import {
  ArrowLeft,
  CalendarX2,
  KeyRound,
  ListPlus,
  LoaderCircle,
  LockKeyhole,
  Plus,
  RefreshCw,
  Settings2,
  ShieldCheck,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { Alert } from '../components/Alert';
import { Button, buttonClasses } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { TaskFilters } from '../components/TaskFilters';
import { TaskDragPreview } from '../components/TaskDragPreview';
import { TaskItem } from '../components/TaskItem';
import { TaskModal } from '../components/TaskModal';
import type { TaskModalMode } from '../components/TaskModal';
import { useToast } from '../contexts/ToastContext';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { ApiError, api } from '../lib/api';
import {
  cn,
  errorMessage,
  isAbortError,
  roleLabel,
  tasksWord,
} from '../lib/utils';
import type {
  ListResponse,
  Task,
  TaskFilterState,
  TaskInput,
} from '../types';

function defaultFilters(): TaskFilterState {
  return {
    q: '',
    status: 'all',
    dueMode: 'any',
    dueFrom: '',
    dueTo: '',
    sort: 'manual',
    order: 'asc',
  };
}

function buildQuery(filters: TaskFilterState, debouncedQ: string): string {
  const params = new URLSearchParams();
  const q = debouncedQ.trim();
  if (q) params.set('q', q);
  if (filters.status !== 'all') params.set('status', filters.status);
  if (filters.dueMode === 'none') {
    params.set('noDue', 'true');
  } else if (filters.dueMode === 'on' && filters.dueFrom) {
    params.set('dueFrom', filters.dueFrom);
    params.set('dueTo', filters.dueFrom);
  } else if (filters.dueMode === 'range') {
    if (filters.dueFrom) params.set('dueFrom', filters.dueFrom);
    if (filters.dueTo) params.set('dueTo', filters.dueTo);
  }
  params.set('sort', filters.sort);
  params.set('order', filters.order);
  return params.toString();
}

function countActiveFilters(filters: TaskFilterState): number {
  let count = 0;
  if (filters.q.trim()) count += 1;
  if (filters.status !== 'all') count += 1;
  const dueActive =
    filters.dueMode === 'none' ||
    (filters.dueMode === 'on' && Boolean(filters.dueFrom)) ||
    (filters.dueMode === 'range' && Boolean(filters.dueFrom || filters.dueTo));
  if (dueActive) count += 1;
  return count;
}

interface TaskModalState {
  mode: TaskModalMode;
  task: Task | null;
}

export function TodoListPage() {
  const { listId = '' } = useParams();
  const { success, error: toastError } = useToast();

  const [data, setData] = useState<ListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [revision, setRevision] = useState(0);
  const revisionRef = useRef(0);
  const pendingClearRevisionRef = useRef<number | null>(null);

  const [filters, setFilters] = useState<TaskFilterState>(defaultFilters);
  const debouncedQ = useDebouncedValue(filters.q, 300);
  const query = useMemo(() => buildQuery(filters, debouncedQ), [filters, debouncedQ]);
  const activeFilters = countActiveFilters(filters);

  const [taskModal, setTaskModal] = useState<TaskModalState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [leavingIds, setLeavingIds] = useState<Set<string>>(new Set());
  const leaveTimers = useRef<number[]>([]);
  const [statusPendingId, setStatusPendingId] = useState<string | null>(null);
  const [isReorderingTasks, setIsReorderingTasks] = useState(false);
  const [activeDragTask, setActiveDragTask] = useState<Task | null>(null);
  const [dragOverlayWidth, setDragOverlayWidth] = useState(0);

  const taskSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const bumpRevision = useCallback(() => {
    revisionRef.current += 1;
    const next = revisionRef.current;
    setRevision(next);
    return next;
  }, []);

  useDocumentTitle(data?.list.title ?? (notFound ? 'Список недоступен' : 'Список задач'));

  // При переходе к другому списку сбрасываем локальное состояние страницы.
  useEffect(() => {
    revisionRef.current = 0;
    pendingClearRevisionRef.current = null;
    for (const timer of leaveTimers.current) window.clearTimeout(timer);
    leaveTimers.current = [];
    setRevision(0);
    setFilters(defaultFilters());
    setData(null);
    setLoading(true);
    setRefreshing(false);
    setLoadError(null);
    setNotFound(false);
    setTaskModal(null);
    setDeleteTarget(null);
    setLeavingIds(new Set());
    setStatusPendingId(null);
    setIsReorderingTasks(false);
    setActiveDragTask(null);
    setDragOverlayWidth(0);
  }, [listId]);

  useEffect(() => {
    return () => {
      for (const timer of leaveTimers.current) window.clearTimeout(timer);
      leaveTimers.current = [];
    };
  }, []);

  const requestRevision = revision;
  useEffect(() => {
    const controller = new AbortController();
    const hasDataForList = data?.list.id === listId;
    if (hasDataForList) setRefreshing(true);
    else setLoading(true);

    api.lists
      .get(listId, query, controller.signal)
      .then((response) => {
        setData(response);
        setNotFound(false);
        setLoadError(null);
      })
      .catch((caught: unknown) => {
        if (isAbortError(caught)) return;
        if (caught instanceof ApiError && (caught.status === 404 || caught.status === 403)) {
          setData(null);
          setNotFound(true);
          return;
        }
        setLoadError(errorMessage(caught, 'Не удалось загрузить задачи. Попробуйте ещё раз'));
      })
      .finally(() => {
        if (controller.signal.aborted) return;
        setLoading(false);
        setRefreshing(false);
        const pendingRevision = pendingClearRevisionRef.current;
        if (pendingRevision !== null && requestRevision >= pendingRevision) {
          pendingClearRevisionRef.current = null;
          setStatusPendingId(null);
        }
      });
    return () => controller.abort();
    // data намеренно не входит в зависимости: эффект запускается изменением списка, фильтров или ревизии.
  }, [listId, query, requestRevision]);

  const canEdit = data?.list.role === 'owner' || data?.list.role === 'editor';
  const isOwner = data?.list.role === 'owner';

  const handleFilterChange = (patch: Partial<TaskFilterState>) => {
    setFilters((current) => ({ ...current, ...patch }));
  };

  const handleResetFilters = () => {
    setFilters((current) => ({
      ...current,
      q: '',
      status: 'all',
      dueMode: 'any',
      dueFrom: '',
      dueTo: '',
    }));
  };

  const openCreateTask = () => {
    if (!canEdit) return;
    setTaskModal({ mode: 'create', task: null });
  };

  const openTask = (task: Task) => {
    setTaskModal({ mode: canEdit ? 'edit' : 'view', task });
  };

  const handleSaveTask = async (input: TaskInput) => {
    if (!taskModal) return;
    if (taskModal.mode === 'create') {
      await api.tasks.create(listId, input);
      success('Задача добавлена');
    } else if (taskModal.mode === 'edit' && taskModal.task) {
      await api.tasks.update(listId, taskModal.task.id, {
        title: input.title,
        description: input.description,
        dueDate: input.dueDate,
      });
      success('Изменения сохранены');
    } else {
      return;
    }
    setTaskModal(null);
    bumpRevision();
  };

  const handleToggleStatus = async (task: Task) => {
    if (!canEdit || !data || statusPendingId) return;
    const previousTask = task;
    const previousStats = data.stats;
    const nextStatus = task.status === 'TODO' ? 'DONE' : 'TODO';
    const optimisticNow = new Date().toISOString();

    setStatusPendingId(task.id);
    setData((current) => {
      if (!current) return current;
      const delta = nextStatus === 'DONE' ? 1 : -1;
      return {
        ...current,
        stats: {
          ...current.stats,
          done: current.stats.done + delta,
          todo: current.stats.todo - delta,
        },
        tasks: current.tasks.map((item) =>
          item.id === task.id
            ? {
                ...item,
                status: nextStatus,
                completedAt: nextStatus === 'DONE' ? optimisticNow : null,
                updatedAt: optimisticNow,
              }
            : item,
        ),
      };
    });

    try {
      await api.tasks.update(listId, task.id, { status: nextStatus });
      // После подтверждения сервером перечитываем список: так фильтр и сортировка по статусу
      // всегда отражают актуальное состояние, а pending снимается только после ответа.
      const nextRevision = bumpRevision();
      pendingClearRevisionRef.current = nextRevision;
    } catch (caught) {
      setData((current) => {
        if (!current) return current;
        return {
          ...current,
          stats: previousStats,
          tasks: current.tasks.map((item) => (item.id === task.id ? previousTask : item)),
        };
      });
      if (!(caught instanceof ApiError && caught.status === 401)) {
        toastError(errorMessage(caught, 'Не удалось изменить статус задачи. Попробуйте ещё раз'));
      }
      const nextRevision = bumpRevision();
      pendingClearRevisionRef.current = nextRevision;
    }
  };

  const closeDeleteDialog = () => {
    if (deleting) return;
    setDeleteTarget(null);
  };

  const handleDeleteTask = async () => {
    if (!deleteTarget || deleting) return;
    const target = deleteTarget;
    setDeleting(true);
    try {
      await api.tasks.remove(listId, target.id);
      setDeleteTarget(null);
      success('Задача удалена');
      setLeavingIds((current) => new Set(current).add(target.id));
      const timer = window.setTimeout(() => {
        setLeavingIds((current) => {
          const next = new Set(current);
          next.delete(target.id);
          return next;
        });
        bumpRevision();
      }, 190);
      leaveTimers.current.push(timer);
    } catch (caught) {
      if (!(caught instanceof ApiError && caught.status === 401)) {
        toastError(errorMessage(caught, 'Не удалось удалить задачу. Попробуйте ещё раз'));
      }
    } finally {
      setDeleting(false);
    }
  };

  const handleTaskDragStart = (event: DragStartEvent) => {
    const task = data?.tasks.find((item) => item.id === event.active.id) ?? null;
    setActiveDragTask(task);
    setDragOverlayWidth(event.active.rect.current.initial?.width ?? 0);
  };

  const handleTaskDragCancel = () => {
    setActiveDragTask(null);
    setDragOverlayWidth(0);
  };

  const handleTaskDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveDragTask(null);
    setDragOverlayWidth(0);
    if (
      !over ||
      active.id === over.id ||
      !data ||
      !canEdit ||
      isReorderingTasks ||
      filters.sort !== 'manual'
    ) {
      return;
    }
    const oldIndex = data.tasks.findIndex((task) => task.id === active.id);
    const newIndex = data.tasks.findIndex((task) => task.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;

    const previous = data;
    const reordered = arrayMove(data.tasks, oldIndex, newIndex);
    setData({ ...data, tasks: reordered });
    setIsReorderingTasks(true);
    try {
      await api.tasks.reorder(
        listId,
        reordered.map((task) => task.id),
      );
      success('Порядок задач сохранён');
      bumpRevision();
    } catch (caught) {
      setData(previous);
      if (!(caught instanceof ApiError && caught.status === 401)) {
        toastError(errorMessage(caught, 'Не удалось сохранить порядок задач. Попробуйте ещё раз'));
      }
    } finally {
      setIsReorderingTasks(false);
    }
  };

  if (notFound) {
    return (
      <div className="mx-auto max-w-xl py-10 text-center sm:py-16">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-blue-soft text-blue">
          <KeyRound size={28} aria-hidden="true" />
        </div>
        <p className="mt-6 text-[11px] font-bold uppercase tracking-[0.2em] text-blue/80">Доступ ограничен</p>
        <h1 className="mt-2 text-[30px] font-extrabold tracking-[-0.04em] text-ink sm:text-[36px]">
          Список недоступен
        </h1>
        <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-ink-soft">
          Возможно, владелец отозвал доступ или ключ был перегенерирован. Если у вас есть новый ключ,
          подключитесь по нему — остальные списки при этом остаются закрыты.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Link to="/" className={buttonClasses('primary', 'md')}>
            <ArrowLeft size={16} aria-hidden="true" />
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

  if (!data && loading) {
    return (
      <div className="space-y-6" role="status" aria-label="Загружаем список">
        <div className="skeleton h-5 w-32 rounded-lg" />
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-3">
            <div className="skeleton h-7 w-28 rounded-full" />
            <div className="skeleton h-11 w-80 max-w-full rounded-xl" />
            <div className="skeleton h-4 w-60 max-w-full rounded-lg" />
          </div>
          <div className="flex gap-2.5">
            <div className="skeleton h-11 w-44 rounded-xl" />
            <div className="skeleton h-11 w-36 rounded-xl" />
          </div>
        </div>
        <div className="skeleton h-[150px] rounded-[26px]" />
        <div className="skeleton h-[420px] rounded-[26px]" />
        <span className="sr-only">Загружаем задачи…</span>
      </div>
    );
  }

  if (!data && loadError) {
    return (
      <div className="mx-auto max-w-xl py-10 text-center sm:py-16">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-danger-soft text-danger">
          <RefreshCw size={27} aria-hidden="true" />
        </div>
        <h1 className="mt-6 text-[28px] font-extrabold tracking-[-0.035em] text-ink">
          Не удалось загрузить список
        </h1>
        <Alert tone="error" className="mt-4 text-left">
          {loadError}
        </Alert>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Button onClick={() => bumpRevision()}>
            <RefreshCw size={16} aria-hidden="true" />
            Попробовать снова
          </Button>
          <Link to="/" className={buttonClasses('secondary', 'md')}>
            К моим спискам
          </Link>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { list, stats, tasks } = data;
  const canReorderTasks =
    canEdit &&
    filters.sort === 'manual' &&
    filters.order === 'asc' &&
    tasks.length > 1 &&
    !isReorderingTasks &&
    !refreshing &&
    statusPendingId === null;
  const roleTone =
    list.role === 'owner'
      ? 'bg-forest-soft text-forest'
      : list.role === 'editor'
        ? 'bg-sun-soft text-sun-strong'
        : 'bg-blue-soft text-blue';

  return (
    <div className="space-y-5 sm:space-y-6">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 rounded-lg text-[13px] font-semibold text-ink-faint transition-colors hover:text-forest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30"
      >
        <ArrowLeft size={15} aria-hidden="true" />
        Все списки
      </Link>

      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-extrabold',
                roleTone,
              )}
            >
              {list.role === 'owner' && <ShieldCheck size={12} aria-hidden="true" />}
              {list.role === 'editor' && <KeyRound size={12} aria-hidden="true" />}
              {list.role === 'viewer' && <LockKeyhole size={12} aria-hidden="true" />}
              {roleLabel(list.role)}
            </span>
            {list.accessSource === 'parent' && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-bold text-ink-soft">
                <KeyRound size={12} aria-hidden="true" />
                Parent Key
              </span>
            )}
            {list.accessSource === 'share' && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-bold text-ink-soft">
                <KeyRound size={12} aria-hidden="true" />
                Share Key
              </span>
            )}
          </div>
          <h1 className="mt-3 break-words text-[30px] font-extrabold leading-[1.08] tracking-[-0.04em] text-ink sm:text-[38px]">
            {list.title}
          </h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] font-medium text-ink-soft">
            <span>
              <span className="font-bold text-ink">{stats.total}</span> {tasksWord(stats.total)}
            </span>
            <span className="h-1 w-1 rounded-full bg-ink-faint/50" aria-hidden="true" />
            <span className="text-forest">Готово: {stats.done}</span>
            <span className="h-1 w-1 rounded-full bg-ink-faint/50" aria-hidden="true" />
            <span>Осталось: {stats.todo}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isOwner && (
            <Link to={`/lists/${list.id}/settings`} className={buttonClasses('secondary', 'md')}>
              <Settings2 size={17} aria-hidden="true" />
              Настройки и ключи
            </Link>
          )}
          {canEdit && (
            <Button onClick={openCreateTask}>
              <Plus size={18} aria-hidden="true" />
              Новая задача
            </Button>
          )}
        </div>
      </div>

      {!canEdit && (
        <Alert tone="info">
          <span className="font-bold">Режим просмотра.</span> Список открыт по Share Key. Вы можете
          изучать задачи, применять фильтры и сортировку, но не можете изменять данные.
        </Alert>
      )}

      {loadError && (
        <Alert tone="error">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{loadError}</span>
            <Button variant="secondary" size="sm" onClick={() => bumpRevision()}>
              <RefreshCw size={14} aria-hidden="true" />
              Повторить
            </Button>
          </div>
        </Alert>
      )}

      <TaskFilters
        filters={filters}
        onChange={handleFilterChange}
        onReset={handleResetFilters}
        activeCount={activeFilters}
      />

      <section
        className="overflow-hidden rounded-[26px] border border-line bg-surface shadow-[0_1px_2px_rgba(23,35,29,0.03)]"
        aria-labelledby="tasks-heading"
      >
        {stats.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/70 px-4 py-4 sm:px-6">
            <div className="flex items-center gap-2.5">
              <h2 id="tasks-heading" className="text-lg font-extrabold tracking-[-0.025em] text-ink">
                Задачи
              </h2>
              <span className="rounded-full bg-paper px-2.5 py-0.5 text-xs font-bold tabular-nums text-ink-faint">
                {activeFilters > 0 ? `${tasks.length} из ${stats.total}` : stats.total}
              </span>
            </div>
            <div className="flex items-center gap-3 text-xs font-medium text-ink-faint">
              {refreshing && (
                <span role="status" className="inline-flex items-center gap-1.5 text-forest">
                  <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
                  Обновляем…
                </span>
              )}
              {!canEdit ? (
                <span className="inline-flex items-center gap-1.5">
                  <LockKeyhole size={13} aria-hidden="true" />
                  Только просмотр
                </span>
              ) : (
                <span className="hidden sm:inline">
                  {filters.sort === 'manual'
                    ? 'Перетаскивайте задачи, удерживая левую кнопку мыши'
                    : 'Нажмите на название, чтобы изменить'}
                </span>
              )}
            </div>
          </div>
        )}

        {stats.total === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center sm:py-20">
            <div className="grid h-16 w-16 place-items-center rounded-2xl bg-forest-soft text-forest" aria-hidden="true">
              <ListPlus size={29} />
            </div>
            <h2 id="tasks-heading" className="mt-5 text-xl font-extrabold tracking-[-0.025em] text-ink">
              {canEdit ? 'В списке пока нет задач' : 'Список пока пуст'}
            </h2>
            <p className="mt-2 max-w-sm text-sm leading-relaxed text-ink-soft">
              {canEdit
                ? 'Добавьте первую задачу: название обязательно, описание и срок выполнения — по желанию.'
                : 'Владелец ещё не добавил задачи. Загляните позже или обновите страницу.'}
            </p>
            {canEdit && (
              <Button className="mt-6" onClick={openCreateTask}>
                <Plus size={17} aria-hidden="true" />
                Добавить задачу
              </Button>
            )}
          </div>
        ) : tasks.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center sm:py-16">
            <div className="grid h-14 w-14 place-items-center rounded-2xl bg-paper text-ink-faint" aria-hidden="true">
              <CalendarX2 size={25} />
            </div>
            <h2 className="mt-4 text-lg font-extrabold tracking-[-0.02em] text-ink">
              Ничего не найдено
            </h2>
            <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-ink-soft">
              По выбранным условиям задач нет. Измените фильтры или сбросьте их, чтобы увидеть весь список.
            </p>
            <Button variant="secondary" className="mt-5" onClick={handleResetFilters}>
              Сбросить фильтры
            </Button>
          </div>
        ) : (
          <DndContext
            sensors={taskSensors}
            collisionDetection={closestCenter}
            onDragStart={handleTaskDragStart}
            onDragCancel={handleTaskDragCancel}
            onDragEnd={handleTaskDragEnd}
          >
            <SortableContext items={tasks.map((task) => task.id)} strategy={verticalListSortingStrategy}>
              <ul
                className={cn(
                  'transition-opacity duration-200',
                  refreshing && 'opacity-65',
                )}
                aria-label="Задачи списка"
                aria-busy={refreshing || undefined}
              >
                {tasks.map((task) => (
                  <TaskItem
                    key={task.id}
                    task={task}
                    canEdit={canEdit}
                    sortable={canReorderTasks && !leavingIds.has(task.id)}
                    pending={statusPendingId === task.id}
                    leaving={leavingIds.has(task.id)}
                    onToggle={handleToggleStatus}
                    onEdit={openTask}
                    onDelete={setDeleteTarget}
                  />
                ))}
              </ul>
            </SortableContext>
            <DragOverlay dropAnimation={null} zIndex={60}>
              {activeDragTask ? (
                <div
                  className="pointer-events-none"
                  style={{
                    width: dragOverlayWidth > 0 ? `${dragOverlayWidth}px` : undefined,
                    maxWidth: 'calc(100vw - 1.5rem)',
                  }}
                >
                  <TaskDragPreview task={activeDragTask} />
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>
        )}
      </section>

      <TaskModal
        open={taskModal !== null}
        mode={taskModal?.mode ?? 'create'}
        task={taskModal?.task ?? null}
        onClose={() => setTaskModal(null)}
        onSave={handleSaveTask}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Удалить задачу?"
        description={
          deleteTarget
            ? `Задача «${deleteTarget.title}» будет удалена из списка без возможности восстановления.`
            : undefined
        }
        confirmLabel="Удалить задачу"
        loading={deleting}
        onConfirm={handleDeleteTask}
        onClose={closeDeleteDialog}
      />
    </div>
  );
}
