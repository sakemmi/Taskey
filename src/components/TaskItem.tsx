import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import type { DraggableAttributes, DraggableSyntheticListeners } from '@dnd-kit/core';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  CalendarClock,
  CalendarDays,
  Check,
  CheckCheck,
  Eye,
  GripVertical,
  Pencil,
  PencilLine,
  Trash2,
} from 'lucide-react';
import {
  cn,
  formatDateTime,
  formatDueDate,
  formatShortDate,
  isOverdue,
} from '../lib/utils';
import type { Task } from '../types';

interface TaskItemProps {
  task: Task;
  canEdit: boolean;
  sortable?: boolean;
  pending?: boolean;
  leaving?: boolean;
  onToggle?: (task: Task) => void;
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
}

const actionButtonClass =
  'inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-faint transition-colors hover:bg-paper hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30';

export function TaskItem({
  task,
  canEdit,
  sortable = false,
  pending = false,
  leaving = false,
  onToggle,
  onEdit,
  onDelete,
}: TaskItemProps) {
  const done = task.status === 'DONE';
  const overdue = isOverdue(task.dueDate, task.status);
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: task.id, disabled: !sortable });
  const dragAttributes: DraggableAttributes = attributes;
  const dragListeners: DraggableSyntheticListeners = listeners;
  const style: CSSProperties | undefined = sortable
    ? {
        transform: CSS.Transform.toString(transform),
        // Зелёный слот под перетаскиваемой карточкой должен успевать за курсором,
        // поэтому ему не нужна длинная transition соседних строк.
        transition: isDragging ? 'transform 140ms cubic-bezier(0.2, 0, 0, 1)' : (transition ?? undefined),
        zIndex: isDragging ? 30 : undefined,
      }
    : undefined;

  const handleRowPointerDown = (event: ReactPointerEvent<HTMLLIElement>) => {
    if (!sortable) return;
    dragListeners?.onPointerDown?.(event);
  };
  const handleHandleKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!sortable) return;
    dragListeners?.onKeyDown?.(event);
  };

  return (
    <li
      ref={setNodeRef}
      style={style}
      onPointerDown={sortable ? handleRowPointerDown : undefined}
      className={cn(
        'task-enter group relative border-b border-line/70 transition-colors duration-200 last:border-b-0',
        done ? 'bg-paper/35' : 'hover:bg-paper/40',
        sortable && 'cursor-grab active:cursor-grabbing',
        isDragging && 'z-30 bg-forest-soft/25',
        leaving && 'task-leave pointer-events-none',
      )}
      aria-busy={pending || undefined}
    >
      {isDragging && (
        <div className="pointer-events-none absolute inset-x-2 inset-y-1.5 z-10 flex items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-forest/45 bg-forest-soft/35 px-3 text-center text-xs font-bold text-forest sm:inset-x-4">
          <GripVertical size={15} aria-hidden="true" />
          Задача встанет сюда
        </div>
      )}

      <div
        className={cn(
          'flex gap-3 px-4 py-4 sm:gap-3.5 sm:px-6 sm:py-5',
          isDragging && 'invisible',
        )}
      >
      {sortable && (
        <button
          type="button"
          {...dragAttributes}
          onKeyDown={handleHandleKeyDown}
          className="-ml-1 mt-0.5 inline-flex h-6 w-5 shrink-0 touch-none cursor-grab items-center justify-center rounded-md text-ink-faint/70 transition-colors hover:bg-paper hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30 active:cursor-grabbing"
          aria-label={`Переместить задачу «${task.title}». Перетащите или нажмите пробел и используйте стрелки.`}
          title="Перетащите, удерживая левую кнопку мыши"
        >
          <GripVertical size={16} aria-hidden="true" />
        </button>
      )}

      {canEdit ? (
        <button
          type="button"
          role="checkbox"
          aria-checked={done}
          aria-label={
            done
              ? `Отметить задачу «${task.title}» как невыполненную`
              : `Отметить задачу «${task.title}» как выполненную`
          }
          disabled={pending}
          onClick={() => onToggle?.(task)}
          className={cn(
            'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30 focus-visible:ring-offset-2 disabled:cursor-wait',
            done
              ? 'border-brand bg-brand text-white shadow-[0_3px_10px_-4px_rgba(28,91,70,0.7)]'
              : 'border-line-strong bg-surface text-transparent hover:border-forest hover:bg-forest-soft/60',
            pending && 'animate-pulse',
          )}
        >
          <Check
            size={14}
            strokeWidth={3.2}
            aria-hidden="true"
            className={cn('transition-transform duration-200', done ? 'scale-100' : 'scale-0')}
          />
        </button>
      ) : (
        <span
          className={cn(
            'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2',
            done ? 'border-brand bg-brand text-white' : 'border-line-strong bg-surface text-transparent',
          )}
          aria-hidden="true"
        >
          <Check
            size={14}
            strokeWidth={3.2}
            className={cn('transition-transform duration-200', done ? 'scale-100' : 'scale-0')}
          />
        </span>
      )}

      <div className="min-w-0 flex-1">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0 flex-1">
            <h3 className="break-words text-[15px] font-bold leading-snug tracking-[-0.01em]">
              <button
                type="button"
                onClick={() => onEdit(task)}
                className={cn(
                  'rounded-md text-left transition-colors duration-200 hover:text-forest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30',
                  done ? 'text-ink-faint line-through decoration-ink-faint/60 decoration-[1.5px]' : 'text-ink',
                )}
                title={canEdit ? 'Редактировать задачу' : 'Посмотреть подробности задачи'}
              >
                {task.title}
              </button>
            </h3>

            {task.description && (
              <p
                className={cn(
                  'mt-1.5 whitespace-pre-line break-words text-[13px] leading-relaxed sm:text-sm',
                  done ? 'text-ink-faint/85' : 'text-ink-soft',
                )}
              >
                {task.description}
              </p>
            )}

            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] font-medium text-ink-faint">
              <span
                className={cn(
                  'inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-extrabold tracking-[0.06em]',
                  done ? 'bg-forest-soft text-forest' : 'bg-paper-deep text-ink-soft',
                )}
              >
                {task.status}
              </span>
              <span className="font-mono tracking-tight" title={`ID задачи: ${task.id}`}>
                #{task.id.slice(0, 8)}
              </span>
              <span className="inline-flex items-center gap-1" title={`Создано: ${formatDateTime(task.createdAt)}`}>
                <CalendarDays size={12} aria-hidden="true" />
                Создано {formatShortDate(task.createdAt)}
              </span>
              <span className="inline-flex items-center gap-1" title={`Изменено: ${formatDateTime(task.updatedAt)}`}>
                <PencilLine size={12} aria-hidden="true" />
                Изменено {formatShortDate(task.updatedAt)}
              </span>
              {task.dueDate && (
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold',
                    overdue
                      ? 'bg-danger-soft text-danger'
                      : done
                        ? 'bg-paper-deep text-ink-faint'
                        : 'bg-sun-soft text-sun-strong',
                  )}
                  title="Срок выполнения"
                >
                  <CalendarClock size={12} aria-hidden="true" />
                  {overdue ? 'Просрочено · ' : 'Срок · '}
                  {formatDueDate(task.dueDate)}
                </span>
              )}
              {done && task.completedAt && (
                <span
                  className="inline-flex items-center gap-1 text-forest/85"
                  title={`Выполнено: ${formatDateTime(task.completedAt)}`}
                >
                  <CheckCheck size={12} aria-hidden="true" />
                  Выполнено {formatShortDate(task.completedAt)}
                </span>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1 self-end sm:self-start lg:opacity-0 lg:transition-opacity lg:duration-200 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
            {canEdit ? (
              <>
                <button
                  type="button"
                  onClick={() => onEdit(task)}
                  className={actionButtonClass}
                  aria-label={`Редактировать задачу «${task.title}»`}
                  title="Редактировать"
                >
                  <Pencil size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(task)}
                  className={cn(actionButtonClass, 'hover:bg-danger-soft hover:text-danger')}
                  aria-label={`Удалить задачу «${task.title}»`}
                  title="Удалить"
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onEdit(task)}
                className={actionButtonClass}
                aria-label={`Просмотреть задачу «${task.title}»`}
                title="Подробности"
              >
                <Eye size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>
      </div>
    </li>
  );
}
