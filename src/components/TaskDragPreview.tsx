import { CalendarClock, Check, CheckCheck, GripVertical } from 'lucide-react';
import { cn, formatDueDate, isOverdue } from '../lib/utils';
import type { Task } from '../types';

/**
 * «Парящая» карточка, которая следует за курсором через DragOverlay.
 * Не использует хуки сортировки и повторяет основные поля строки задачи.
 */
export function TaskDragPreview({ task }: { task: Task }) {
  const done = task.status === 'DONE';
  const overdue = isOverdue(task.dueDate, task.status);

  return (
    <div className="pointer-events-none flex w-full rotate-[0.7deg] cursor-grabbing items-start gap-3 rounded-2xl border border-forest/35 bg-surface px-4 py-3.5 text-left shadow-[0_30px_60px_-22px_rgba(10,32,24,0.55),0_10px_24px_-14px_rgba(10,32,24,0.35)] ring-1 ring-black/5 sm:gap-3.5">
      <span
        className="mt-0.5 inline-flex h-6 w-5 shrink-0 items-center justify-center text-ink-faint"
        aria-hidden="true"
      >
        <GripVertical size={16} />
      </span>
      <span
        className={cn(
          'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2',
          done ? 'border-brand bg-brand text-white' : 'border-line-strong bg-surface text-transparent',
        )}
        aria-hidden="true"
      >
        <Check size={14} strokeWidth={3.2} className={done ? 'scale-100' : 'scale-0'} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p
            className={cn(
              'break-words text-[15px] font-bold leading-snug tracking-[-0.01em]',
              done ? 'text-ink-faint line-through decoration-ink-faint/60' : 'text-ink',
            )}
          >
            {task.title}
          </p>
          <span
            className={cn(
              'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-extrabold tracking-[0.06em]',
              done ? 'bg-forest-soft text-forest' : 'bg-paper-deep text-ink-soft',
            )}
          >
            {task.status}
          </span>
        </div>
        {task.description && (
          <p className="mt-1.5 line-clamp-2 whitespace-pre-line break-words text-[13px] leading-relaxed text-ink-soft">
            {task.description}
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] font-medium text-ink-faint">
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
            >
              <CalendarClock size={12} aria-hidden="true" />
              {overdue ? 'Просрочено · ' : 'Срок · '}
              {formatDueDate(task.dueDate)}
            </span>
          )}
          {done && task.completedAt && (
            <span className="inline-flex items-center gap-1 text-forest/85">
              <CheckCheck size={12} aria-hidden="true" />
              Выполнено
            </span>
          )}
          <span className="font-semibold text-forest">Отпустите, чтобы поставить задачу на новое место</span>
        </div>
      </div>
    </div>
  );
}
