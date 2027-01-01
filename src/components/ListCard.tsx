import type { CSSProperties } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { DraggableAttributes, DraggableSyntheticListeners } from '@dnd-kit/core';
import {
  ArrowUpRight,
  Clock3,
  Eye,
  FolderKanban,
  GripVertical,
  Pencil,
  PenLine,
  Trash2,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { cn, formatListUpdated, listTone, tasksWord } from '../lib/utils';
import type { ListSummary } from '../types';

interface ListCardProps {
  list: ListSummary;
  shared?: boolean;
  style?: CSSProperties;
  isDragging?: boolean;
  dragAttributes?: DraggableAttributes;
  dragListeners?: DraggableSyntheticListeners;
  onRename?: (list: ListSummary) => void;
  onDelete?: (list: ListSummary) => void;
}

const iconButtonClass =
  'inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-faint transition-colors hover:bg-paper hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30';

export function ListCard({
  list,
  shared = false,
  style,
  isDragging = false,
  dragAttributes,
  dragListeners,
  onRename,
  onDelete,
}: ListCardProps) {
  const tone = listTone(list.id);
  const percent = list.totalTasks > 0 ? Math.round((list.doneTasks / list.totalTasks) * 100) : 0;

  return (
    <article
      style={style}
      className={cn(
        'group relative flex h-full flex-col rounded-[28px] border bg-surface p-5 transition-all duration-300 sm:p-6',
        isDragging
          ? 'z-20 border-forest/40 opacity-95 shadow-[0_30px_60px_-24px_rgba(23,35,29,0.35)]'
          : 'border-line shadow-[0_1px_2px_rgba(23,35,29,0.03)] hover:-translate-y-0.5 hover:border-forest/20 hover:shadow-[0_20px_45px_-26px_rgba(23,35,29,0.28)]',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span
          className={cn(
            'grid h-11 w-11 shrink-0 place-items-center rounded-2xl transition-transform duration-300 group-hover:scale-105',
            tone.tile,
          )}
          aria-hidden="true"
        >
          <FolderKanban size={21} strokeWidth={2.1} />
        </span>

        {shared ? (
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] font-bold',
              list.role === 'editor' ? 'bg-forest-soft text-forest' : 'bg-blue-soft text-blue',
            )}
          >
            {list.role === 'editor' ? (
              <PenLine size={12} aria-hidden="true" />
            ) : (
              <Eye size={12} aria-hidden="true" />
            )}
            {list.role === 'editor' ? 'Редактор' : 'Только просмотр'}
          </span>
        ) : (
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => onRename?.(list)}
              className={iconButtonClass}
              aria-label={`Переименовать список «${list.title}»`}
              title="Переименовать"
            >
              <Pencil size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onDelete?.(list)}
              className={cn(iconButtonClass, 'hover:bg-danger-soft hover:text-danger')}
              aria-label={`Удалить список «${list.title}»`}
              title="Удалить"
            >
              <Trash2 size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              {...dragAttributes}
              {...dragListeners}
              className={cn(
                iconButtonClass,
                'cursor-grab touch-none active:cursor-grabbing',
                isDragging && 'bg-forest-soft text-forest',
              )}
              aria-label={`Переместить список «${list.title}». Перетащите или нажмите пробел и используйте стрелки.`}
              title="Перетащите, чтобы изменить порядок"
            >
              <GripVertical size={16} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      <Link
        to={`/lists/${list.id}`}
        className="mt-5 flex flex-1 flex-col rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30"
        aria-label={`Открыть список «${list.title}»`}
      >
        <h3 className="line-clamp-2 break-words text-[19px] font-extrabold leading-snug tracking-[-0.025em] text-ink">
          {list.title}
        </h3>

        <div className="mt-5">
          <div className="flex items-center justify-between gap-3 text-xs font-semibold text-ink-soft">
            <span>
              {list.doneTasks} из {list.totalTasks} выполнено
            </span>
            <span className="tabular-nums text-ink-faint">{percent}%</span>
          </div>
          <div
            className="mt-2 h-2 overflow-hidden rounded-full bg-paper-deep"
            role="progressbar"
            aria-label="Прогресс выполнения списка"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <div
              className={cn('h-full rounded-full transition-[width] duration-500 ease-out', tone.bar)}
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>

        <dl className="mt-5 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-paper/80 px-2 py-2.5">
            <dt className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-faint">Всего</dt>
            <dd className="mt-0.5 text-lg font-extrabold tracking-[-0.02em] text-ink">{list.totalTasks}</dd>
          </div>
          <div className="rounded-xl bg-paper/80 px-2 py-2.5">
            <dt className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-faint">Готово</dt>
            <dd className="mt-0.5 text-lg font-extrabold tracking-[-0.02em] text-forest">{list.doneTasks}</dd>
          </div>
          <div className="rounded-xl bg-paper/80 px-2 py-2.5">
            <dt className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-faint">Осталось</dt>
            <dd className="mt-0.5 text-lg font-extrabold tracking-[-0.02em] text-ink">{list.todoTasks}</dd>
          </div>
        </dl>
      </Link>

      <div className="mt-5 flex items-center justify-between gap-2 border-t border-line/70 pt-4 text-xs">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-ink-faint" title="Последнее изменение списка">
          <Clock3 size={13} className="shrink-0" aria-hidden="true" />
          <span className="truncate">{formatListUpdated(list.updatedAt)}</span>
        </span>
        <Link
          to={`/lists/${list.id}`}
          className="inline-flex shrink-0 items-center gap-1 rounded-md font-bold text-forest transition-colors hover:text-forest-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30"
          aria-label={`Открыть список «${list.title}»`}
          tabIndex={-1}
        >
          Открыть
          <ArrowUpRight size={14} aria-hidden="true" />
        </Link>
      </div>

      <span className="sr-only">
        {list.totalTasks} {tasksWord(list.totalTasks)}
      </span>
    </article>
  );
}

export function SortableListCard({
  list,
  disabled = false,
  onRename,
  onDelete,
}: {
  list: ListSummary;
  disabled?: boolean;
  onRename: (list: ListSummary) => void;
  onDelete: (list: ListSummary) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: list.id,
    disabled,
  });
  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition: transition ?? undefined,
  };
  return (
    <div ref={setNodeRef} style={style} className="h-full">
      <ListCard
        list={list}
        isDragging={isDragging}
        dragAttributes={attributes}
        dragListeners={listeners}
        onRename={onRename}
        onDelete={onDelete}
      />
    </div>
  );
}
