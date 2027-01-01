import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Alert } from './Alert';
import { Button } from './Button';
import { Field, inputClass, textareaClass } from './Field';
import { Modal } from './Modal';
import {
  cn,
  errorMessage,
  formatDateTime,
  formatDueDate,
  isOverdue,
} from '../lib/utils';
import type { Task, TaskInput } from '../types';

export type TaskModalMode = 'create' | 'edit' | 'view';

interface TaskModalProps {
  open: boolean;
  mode: TaskModalMode;
  task: Task | null;
  onClose: () => void;
  onSave?: (input: TaskInput) => Promise<void>;
}

export function TaskModal({ open, mode, task, onClose, onSave }: TaskModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Форма заполняется при открытии; фоновое обновление того же объекта не сбрасывает ввод.
  useEffect(() => {
    if (!open) return;
    setTitle(mode === 'create' ? '' : (task?.title ?? ''));
    setDescription(task?.description ?? '');
    setDueDate(task?.dueDate ?? '');
    setError(null);
    setSaving(false);
  }, [open, mode, task?.id]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!onSave || saving) return;
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Введите название задачи');
      return;
    }
    if (cleanTitle.length > 160) {
      setError('Название задачи должно быть не длиннее 160 символов');
      return;
    }
    if (description.trim().length > 4000) {
      setError('Описание должно быть не длиннее 4000 символов');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSave({
        title: cleanTitle,
        description: description.trim() ? description.trim() : null,
        dueDate: dueDate || null,
      });
    } catch (caught) {
      setError(errorMessage(caught, 'Не удалось сохранить задачу. Попробуйте ещё раз'));
      setSaving(false);
    }
  };

  const titleText = mode === 'create' ? 'Новая задача' : mode === 'edit' ? 'Редактировать задачу' : 'Задача';
  const descriptionText =
    mode === 'create'
      ? 'Новая задача появится в списке со статусом TODO.'
      : mode === 'edit'
        ? 'Измените название, описание или срок выполнения.'
        : 'Подробности задачи. В этом режиме изменения недоступны.';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={titleText}
      description={descriptionText}
      size="md"
      preventClose={saving}
      footer={
        mode === 'view' ? (
          <Button variant="secondary" onClick={onClose}>
            Закрыть
          </Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose} disabled={saving}>
              Отмена
            </Button>
            <Button type="submit" form="task-form" loading={saving}>
              {mode === 'create' ? 'Создать задачу' : 'Сохранить изменения'}
            </Button>
          </>
        )
      }
    >
      {mode === 'view' && task ? (
        <div className="space-y-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  'inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-extrabold tracking-[0.06em]',
                  task.status === 'DONE' ? 'bg-forest-soft text-forest' : 'bg-paper-deep text-ink-soft',
                )}
              >
                {task.status}
              </span>
              {task.dueDate && isOverdue(task.dueDate, task.status) && (
                <span className="inline-flex items-center rounded-full bg-danger-soft px-2.5 py-1 text-[11px] font-bold text-danger">
                  Просрочено
                </span>
              )}
            </div>
            <h3
              className={cn(
                'mt-3 break-words text-xl font-extrabold leading-snug tracking-[-0.025em]',
                task.status === 'DONE' ? 'text-ink-soft line-through decoration-ink-faint/50' : 'text-ink',
              )}
            >
              {task.title}
            </h3>
            {task.description ? (
              <p className="mt-3 whitespace-pre-line break-words text-sm leading-relaxed text-ink-soft">
                {task.description}
              </p>
            ) : (
              <p className="mt-3 text-sm italic text-ink-faint">Описание не добавлено.</p>
            )}
          </div>

          <dl className="grid gap-x-5 gap-y-4 rounded-2xl border border-line bg-paper/60 p-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-faint">Срок выполнения</dt>
              <dd className="mt-1 font-semibold text-ink">
                {task.dueDate ? formatDueDate(task.dueDate) : 'Не установлен'}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-faint">Дата выполнения</dt>
              <dd className="mt-1 font-semibold text-ink">
                {task.completedAt ? formatDateTime(task.completedAt) : 'Ещё не выполнено'}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-faint">Создано</dt>
              <dd className="mt-1 font-semibold text-ink">{formatDateTime(task.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-faint">Изменено</dt>
              <dd className="mt-1 font-semibold text-ink">{formatDateTime(task.updatedAt)}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-faint">ID задачи</dt>
              <dd className="mt-1 break-all font-mono text-xs font-medium text-ink-soft">{task.id}</dd>
            </div>
          </dl>
        </div>
      ) : (
        <form id="task-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
          {error && <Alert tone="error">{error}</Alert>}
          <Field label="Название задачи" htmlFor="task-title">
            <input
              id="task-title"
              name="title"
              className={inputClass}
              placeholder="Что нужно сделать?"
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                if (error) setError(null);
              }}
              maxLength={160}
              autoComplete="off"
              autoFocus
            />
          </Field>
          <Field label="Описание" htmlFor="task-description" hint="Необязательно. До 4000 символов.">
            <textarea
              id="task-description"
              name="description"
              className={textareaClass}
              placeholder="Добавьте детали, ссылки или критерии готовности…"
              value={description}
              onChange={(event) => {
                setDescription(event.target.value);
                if (error) setError(null);
              }}
              maxLength={4000}
              rows={4}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Срок выполнения"
              htmlFor="task-due"
              hint="Необязательно"
              labelAction={
                dueDate ? (
                  <button
                    type="button"
                    onClick={() => setDueDate('')}
                    className="rounded text-xs font-semibold text-forest transition-colors hover:text-forest-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30"
                  >
                    Очистить
                  </button>
                ) : undefined
              }
            >
              <input
                id="task-due"
                name="dueDate"
                type="date"
                className={inputClass}
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
              />
            </Field>
            <div>
              <p className="mb-2 text-[13px] font-semibold text-ink">Статус</p>
              {mode === 'edit' && task ? (
                <div className="flex h-12 items-center gap-2 rounded-xl border border-line bg-paper/60 px-4">
                  <span
                    className={cn(
                      'inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-extrabold tracking-[0.06em]',
                      task.status === 'DONE' ? 'bg-forest-soft text-forest' : 'bg-surface-raised text-ink-soft',
                    )}
                  >
                    {task.status}
                  </span>
                  <span className="text-xs leading-snug text-ink-faint">Меняется галочкой в списке</span>
                </div>
              ) : (
                <div className="flex h-12 items-center gap-2 rounded-xl border border-line bg-paper/60 px-4">
                  <span className="inline-flex items-center rounded-full bg-surface-raised px-2.5 py-1 text-[11px] font-extrabold tracking-[0.06em] text-ink-soft">
                    TODO
                  </span>
                  <span className="text-xs leading-snug text-ink-faint">По умолчанию для новой задачи</span>
                </div>
              )}
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}
