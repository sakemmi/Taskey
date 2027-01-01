import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  CalendarDays,
  GripVertical,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { addDaysToLocalDate, cn, todayLocalDate } from '../lib/utils';
import type { DueMode, TaskFilterState, TaskSortField, TaskStatusFilter } from '../types';

interface TaskFiltersProps {
  filters: TaskFilterState;
  onChange: (patch: Partial<TaskFilterState>) => void;
  onReset: () => void;
  activeCount: number;
}

const statusOptions: Array<{ value: TaskStatusFilter; label: string; title: string }> = [
  { value: 'all', label: 'Все', title: 'Все задачи' },
  { value: 'TODO', label: 'TODO', title: 'Только к выполнению' },
  { value: 'DONE', label: 'DONE', title: 'Только выполненные' },
];

const dueOptions: Array<{ value: DueMode; label: string }> = [
  { value: 'any', label: 'Любой' },
  { value: 'none', label: 'Без срока' },
  { value: 'on', label: 'На дату' },
  { value: 'range', label: 'Диапазон' },
];

const sortOptions: Array<{ value: TaskSortField; label: string }> = [
  { value: 'manual', label: 'По порядку' },
  { value: 'createdAt', label: 'По дате создания' },
  { value: 'updatedAt', label: 'По дате изменения' },
  { value: 'dueDate', label: 'По сроку выполнения' },
  { value: 'title', label: 'По названию' },
  { value: 'status', label: 'По статусу' },
];

const dateInputClass =
  'h-9 rounded-[10px] border border-line bg-surface px-2.5 text-[13px] font-medium text-ink outline-none transition-all duration-200 hover:border-line-strong focus:border-forest/50 focus:ring-2 focus:ring-forest/10';

export function TaskFilters({ filters, onChange, onReset, activeCount }: TaskFiltersProps) {
  const selectSort = (sort: TaskSortField) => {
    if (sort === filters.sort) return;
    onChange({
      sort,
      ...(sort === 'manual' ? { order: 'asc' as const } : filters.sort === 'manual' ? { order: 'desc' as const } : {}),
    });
  };

  const selectDueMode = (mode: DueMode) => {
    if (mode === filters.dueMode) return;
    if (mode === 'any' || mode === 'none') {
      onChange({ dueMode: mode, dueFrom: '', dueTo: '' });
      return;
    }
    if (mode === 'on') {
      onChange({ dueMode: 'on', dueFrom: filters.dueFrom || todayLocalDate(), dueTo: '' });
      return;
    }
    const from = filters.dueFrom || todayLocalDate();
    const fallbackTo = addDaysToLocalDate(7);
    const to = filters.dueTo && filters.dueTo >= from ? filters.dueTo : fallbackTo >= from ? fallbackTo : from;
    onChange({ dueMode: 'range', dueFrom: from, dueTo: to });
  };

  const handleRangeFrom = (value: string) => {
    if (!value) {
      onChange({ dueFrom: '' });
      return;
    }
    onChange({
      dueFrom: value,
      ...(filters.dueTo && filters.dueTo < value ? { dueTo: value } : {}),
    });
  };

  const handleRangeTo = (value: string) => {
    if (!value) {
      onChange({ dueTo: '' });
      return;
    }
    onChange({
      dueTo: value,
      ...(filters.dueFrom && filters.dueFrom > value ? { dueFrom: value } : {}),
    });
  };

  return (
    <div className="rounded-[26px] border border-line bg-surface p-4 shadow-[0_1px_2px_rgba(23,35,29,0.03)] sm:p-5 xl:sticky xl:top-[80px] xl:z-20 xl:shadow-[0_16px_40px_-32px_rgba(23,35,29,0.3)]">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
        <div className="relative min-w-0 flex-1">
          <Search
            size={18}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint"
            aria-hidden="true"
          />
          <input
            type="search"
            value={filters.q}
            onChange={(event) => onChange({ q: event.target.value })}
            placeholder="Поиск по названию задачи…"
            aria-label="Поиск по названию задачи"
            className="h-11 w-full rounded-xl border border-line bg-paper/60 pl-10 pr-10 text-sm font-medium text-ink outline-none transition-all duration-200 placeholder:text-ink-faint/80 hover:border-line-strong focus:border-forest/50 focus:bg-surface focus:ring-4 focus:ring-forest/[0.08] [&::-webkit-search-cancel-button]:hidden"
          />
          {filters.q && (
            <button
              type="button"
              onClick={() => onChange({ q: '' })}
              className="absolute right-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-ink-faint transition-colors hover:bg-paper-deep hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30"
              aria-label="Очистить поиск"
              title="Очистить поиск"
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="group"
            aria-label="Фильтр по статусу"
            className="inline-flex rounded-xl border border-line bg-paper/60 p-1"
          >
            {statusOptions.map((option) => {
              const active = filters.status === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  title={option.title}
                  aria-pressed={active}
                  onClick={() => onChange({ status: option.value })}
                  className={cn(
                    'h-8 rounded-lg px-3.5 text-xs font-bold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30',
                    active ? 'bg-surface-raised text-ink shadow-[0_2px_8px_rgba(23,35,29,0.08)]' : 'text-ink-faint hover:text-ink',
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="task-sort" className="sr-only">
              Сортировать по
            </label>
            <select
              id="task-sort"
              value={filters.sort}
              onChange={(event) => selectSort(event.target.value as TaskSortField)}
              className="h-11 min-w-[168px] rounded-xl border border-line bg-surface pl-3 pr-8 text-[13px] font-semibold text-ink outline-none transition-all duration-200 hover:border-line-strong focus:border-forest/50 focus:ring-4 focus:ring-forest/[0.08]"
            >
              {sortOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            {filters.sort === 'manual' ? (
              <span
                className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-dashed border-line px-3 text-xs font-medium text-ink-faint"
                title="Порядок задач меняется перетаскиванием за строку задачи или за ручку слева"
              >
                <GripVertical size={15} aria-hidden="true" />
                <span className="hidden sm:inline">Перетаскиванием</span>
                <span className="sr-only">Порядок меняется перетаскиванием задач</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => onChange({ order: filters.order === 'asc' ? 'desc' : 'asc' })}
                className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-[13px] font-semibold text-ink-soft transition-all duration-200 hover:border-forest/25 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30"
                aria-label={
                  filters.order === 'asc'
                    ? 'Сейчас по возрастанию. Переключить на убывание'
                    : 'Сейчас по убыванию. Переключить на возрастание'
                }
                title={filters.order === 'asc' ? 'Сейчас по возрастанию' : 'Сейчас по убыванию'}
              >
                {filters.order === 'asc' ? (
                  <ArrowUpNarrowWide size={16} aria-hidden="true" />
                ) : (
                  <ArrowDownWideNarrow size={16} aria-hidden="true" />
                )}
                <span className="hidden sm:inline">
                  {filters.order === 'asc' ? 'По возрастанию' : 'По убыванию'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-col gap-3 border-t border-line/70 pt-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-0.5 inline-flex items-center gap-1.5 text-xs font-semibold text-ink-faint">
            <CalendarDays size={14} aria-hidden="true" />
            Срок:
          </span>
          <div role="group" aria-label="Фильтр по сроку выполнения" className="flex flex-wrap items-center gap-1.5">
            {dueOptions.map((option) => {
              const active = filters.dueMode === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => selectDueMode(option.value)}
                  className={cn(
                    'h-8 rounded-full border px-3 text-xs font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30',
                    active
                      ? 'border-forest/25 bg-forest-soft text-forest'
                      : 'border-line bg-surface text-ink-soft hover:border-forest/20 hover:text-ink',
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          {filters.dueMode === 'on' && (
            <input
              type="date"
              value={filters.dueFrom}
              onChange={(event) => onChange({ dueFrom: event.target.value })}
              className={dateInputClass}
              aria-label="Конкретная дата срока"
            />
          )}
          {filters.dueMode === 'range' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="date"
                value={filters.dueFrom}
                max={filters.dueTo || undefined}
                onChange={(event) => handleRangeFrom(event.target.value)}
                className={dateInputClass}
                aria-label="Дата начала диапазона"
              />
              <span className="text-xs text-ink-faint">—</span>
              <input
                type="date"
                value={filters.dueTo}
                min={filters.dueFrom || undefined}
                onChange={(event) => handleRangeTo(event.target.value)}
                className={dateInputClass}
                aria-label="Дата окончания диапазона"
              />
            </div>
          )}
        </div>

        {activeCount > 0 && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 self-start rounded-lg px-2 text-xs font-bold text-forest transition-colors hover:bg-forest-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30 lg:self-auto"
          >
            <RotateCcw size={13} aria-hidden="true" />
            Сбросить фильтры
            <span className="grid h-5 min-w-5 place-items-center rounded-full bg-brand px-1 text-[10px] font-extrabold text-white">
              {activeCount}
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
