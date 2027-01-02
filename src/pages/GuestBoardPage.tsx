import { useEffect, useMemo, useRef, useState } from 'react';
import { DndContext } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import {
  CalendarX2,
  Eye,
  Link2,
  ListPlus,
  LoaderCircle,
  RefreshCw,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Alert } from '../components/Alert';
import { Button, buttonClasses } from '../components/Button';
import { PublicShell } from '../components/PublicShell';
import { TaskFilters } from '../components/TaskFilters';
import { TaskItem } from '../components/TaskItem';
import { TaskModal } from '../components/TaskModal';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { ApiError, api } from '../lib/api';
import {
  errorMessage,
  isAbortError,
  tasksWord,
} from '../lib/utils';
import type {
  GuestInviteResponse,
  Task,
  TaskFilterState,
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

export function GuestBoardPage({
  token,
  initialData,
}: {
  token: string;
  initialData: GuestInviteResponse;
}) {
  const [data, setData] = useState<GuestInviteResponse>(initialData);
  const [filters, setFilters] = useState<TaskFilterState>(defaultFilters);
  const debouncedQ = useDebouncedValue(filters.q, 300);
  const query = useMemo(() => buildQuery(filters, debouncedQ), [filters, debouncedQ]);
  const initialQueryRef = useRef(buildQuery(defaultFilters(), ''));
  const firstEffectRef = useRef(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [unavailable, setUnavailable] = useState(false);
  const [viewTask, setViewTask] = useState<Task | null>(null);

  useDocumentTitle(`${data.list.title} — гостевой доступ`);

  useEffect(() => {
    if (firstEffectRef.current) {
      firstEffectRef.current = false;
      if (query === initialQueryRef.current && revision === 0) return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    api.invites
      .resolve(token, query, controller.signal)
      .then((response) => {
        if (response.kind !== 'guest') {
          setUnavailable(true);
          return;
        }
        setData(response);
      })
      .catch((caught: unknown) => {
        if (isAbortError(caught) || controller.signal.aborted) return;
        if (caught instanceof ApiError && caught.status === 404) {
          setUnavailable(true);
          return;
        }
        setError(errorMessage(caught, 'Не удалось загрузить список. Попробуйте ещё раз'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [token, query, revision]);

  if (unavailable) {
    return (
      <PublicShell backTo={`/invite/${token}`}>
        <div className="mx-auto max-w-xl py-10 text-center sm:py-16">
          <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-blue-soft text-blue">
            <Link2 size={28} aria-hidden="true" />
          </div>
          <p className="mt-6 text-[11px] font-bold uppercase tracking-[0.2em] text-blue/80">Доступ ограничен</p>
          <h1 className="mt-2 text-[30px] font-extrabold tracking-[-0.04em] text-ink sm:text-[36px]">
            Ссылка больше не действует
          </h1>
          <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-ink-soft">
            Владелец отозвал эту гостевую ссылку. Попросите у него новую ссылку-приглашение.
          </p>
          <Link to="/" className={buttonClasses('primary', 'md', 'mt-7')}>
            На главную
          </Link>
        </div>
      </PublicShell>
    );
  }

  const { list, stats, tasks } = data;
  const activeFilters = countActiveFilters(filters);

  return (
    <PublicShell backTo={`/invite/${token}`}>
      <div className="space-y-5 sm:space-y-6">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-soft px-2.5 py-1 text-[11px] font-extrabold text-blue">
              <Eye size={12} aria-hidden="true" />
              Гость
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-bold text-ink-soft">
              <Link2 size={12} aria-hidden="true" />
              Доступ по гостевой ссылке
            </span>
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

        <Alert tone="info">
          <span className="font-bold">Режим просмотра.</span> Вы открыли список по гостевой ссылке.
          Можно смотреть задачи, применять фильтры и сортировку; изменения и создание задач
          недоступны. Для редактирования попросите у владельца ссылку родителя.
        </Alert>

        {error && (
          <Alert tone="error">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{error}</span>
              <Button variant="secondary" size="sm" onClick={() => setRevision((value) => value + 1)}>
                <RefreshCw size={14} aria-hidden="true" />
                Повторить
              </Button>
            </div>
          </Alert>
        )}

        <TaskFilters
          filters={filters}
          onChange={(patch) => setFilters((current) => ({ ...current, ...patch }))}
          onReset={() =>
            setFilters((current) => ({
              ...current,
              q: '',
              status: 'all',
              dueMode: 'any',
              dueFrom: '',
              dueTo: '',
            }))
          }
          activeCount={activeFilters}
        />

        <section
          className="overflow-hidden rounded-[26px] border border-line bg-surface shadow-[0_1px_2px_rgba(23,35,29,0.03)]"
          aria-labelledby="guest-tasks-heading"
        >
          {stats.total > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/70 px-4 py-4 sm:px-6">
              <div className="flex items-center gap-2.5">
                <h2 id="guest-tasks-heading" className="text-lg font-extrabold tracking-[-0.025em] text-ink">
                  Задачи
                </h2>
                <span className="rounded-full bg-paper px-2.5 py-0.5 text-xs font-bold tabular-nums text-ink-faint">
                  {activeFilters > 0 ? `${tasks.length} из ${stats.total}` : stats.total}
                </span>
              </div>
              <div className="flex items-center gap-3 text-xs font-medium text-ink-faint">
                {loading && (
                  <span role="status" className="inline-flex items-center gap-1.5 text-forest">
                    <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
                    Обновляем…
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <Eye size={13} aria-hidden="true" />
                  Только просмотр
                </span>
              </div>
            </div>
          )}

          {stats.total === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center sm:py-20">
              <div className="grid h-16 w-16 place-items-center rounded-2xl bg-forest-soft text-forest" aria-hidden="true">
                <ListPlus size={29} />
              </div>
              <h2 id="guest-tasks-heading" className="mt-5 text-xl font-extrabold tracking-[-0.025em] text-ink">
                В списке пока нет задач
              </h2>
              <p className="mt-2 max-w-sm text-sm leading-relaxed text-ink-soft">
                Владелец ещё не добавил задачи. Загляните позже или обновите страницу.
              </p>
            </div>
          ) : tasks.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center sm:py-16">
              <div className="grid h-14 w-14 place-items-center rounded-2xl bg-paper text-ink-faint" aria-hidden="true">
                <CalendarX2 size={25} />
              </div>
              <h2 className="mt-4 text-lg font-extrabold tracking-[-0.02em] text-ink">Ничего не найдено</h2>
              <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-ink-soft">
                По выбранным условиям задач нет. Измените фильтры или сбросьте их, чтобы увидеть весь список.
              </p>
              <Button
                variant="secondary"
                className="mt-5"
                onClick={() =>
                  setFilters((current) => ({
                    ...current,
                    q: '',
                    status: 'all',
                    dueMode: 'any',
                    dueFrom: '',
                    dueTo: '',
                  }))
                }
              >
                Сбросить фильтры
              </Button>
            </div>
          ) : (
            <DndContext>
              <SortableContext items={tasks.map((task) => task.id)} strategy={verticalListSortingStrategy}>
                <ul
                  className={`transition-opacity duration-200 ${loading ? 'opacity-65' : ''}`}
                  aria-label="Задачи списка"
                  aria-busy={loading || undefined}
                >
                  {tasks.map((task) => (
                    <TaskItem
                      key={task.id}
                      task={task}
                      canEdit={false}
                      sortable={false}
                      onEdit={setViewTask}
                      onDelete={() => undefined}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
          )}
        </section>

        <p className="text-center text-xs leading-relaxed text-ink-faint">
          Ссылка действует, пока владелец не отзовёт её. Права на редактирование по гостевой ссылке не предоставляются.
        </p>

        <TaskModal
          open={viewTask !== null}
          mode="view"
          task={viewTask}
          onClose={() => setViewTask(null)}
        />
      </div>
    </PublicShell>
  );
}
