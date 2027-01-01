import { generateId } from '../crypto.js';
import { withTransaction } from '../db/index.js';
import type { Db } from '../db/index.js';
import { AppError, notFound } from '../errors.js';
import type { TaskFilters, TaskSortField } from '../validation.js';

export type TaskStatus = 'TODO' | 'DONE';

export interface TaskDto {
  id: string;
  listId: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  dueDate: string | null;
  completedAt: string | null;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface TaskStats {
  total: number;
  done: number;
  todo: number;
}

export interface CreateTaskInput {
  title: string;
  description?: string | null;
  dueDate?: string | null;
}

export interface UpdateTaskInput {
  title?: string;
  description?: string | null;
  dueDate?: string | null;
  status?: TaskStatus;
}

interface TaskRow {
  id: string;
  todo_list_id: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  due_date: string | null;
  completed_at: string | null;
  position: number;
  created_at: string;
  updated_at: string;
}

const titleCollator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' });

function toDto(row: TaskRow): TaskDto {
  return {
    id: row.id,
    listId: row.todo_list_id,
    title: row.title,
    description: row.description,
    status: row.status,
    dueDate: row.due_date,
    completedAt: row.completed_at,
    position: row.position,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeDescription(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function tieBreak(a: TaskDto, b: TaskDto): number {
  return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

function compareBy(a: TaskDto, b: TaskDto, field: TaskSortField): number {
  switch (field) {
    case 'manual':
      return a.position - b.position;
    case 'title':
      return titleCollator.compare(a.title, b.title);
    case 'status':
      return Number(a.status === 'DONE') - Number(b.status === 'DONE');
    case 'dueDate':
      // Задачи без срока всегда идут в конце, независимо от направления сортировки.
      if (a.dueDate === null && b.dueDate === null) return 0;
      if (a.dueDate === null) return 1;
      if (b.dueDate === null) return -1;
      return a.dueDate.localeCompare(b.dueDate);
    case 'updatedAt':
      return a.updatedAt.localeCompare(b.updatedAt);
    case 'createdAt':
    default:
      return a.createdAt.localeCompare(b.createdAt);
  }
}

function sortTasks(tasks: TaskDto[], field: TaskSortField, order: 'asc' | 'desc'): TaskDto[] {
  if (field === 'manual') {
    // Ручной порядок всегда хранится по возрастанию position; направление к нему не применяется.
    return [...tasks].sort((a, b) => a.position - b.position || tieBreak(a, b));
  }
  const direction = order === 'asc' ? 1 : -1;
  return [...tasks].sort((a, b) => {
    if (field === 'dueDate') {
      const aMissing = a.dueDate === null;
      const bMissing = b.dueDate === null;
      if (aMissing !== bMissing) return aMissing ? 1 : -1;
    }
    const primary = compareBy(a, b, field);
    if (primary !== 0) return primary * direction;
    return tieBreak(a, b);
  });
}

export function filterAndSortTasks(tasks: TaskDto[], filters: TaskFilters): TaskDto[] {
  const query = filters.q.toLocaleLowerCase('ru-RU').trim();
  const filtered = tasks.filter((task) => {
    if (query && !task.title.toLocaleLowerCase('ru-RU').includes(query)) return false;
    if (filters.status !== 'all' && task.status !== filters.status) return false;
    if (filters.noDue) {
      if (task.dueDate !== null) return false;
    } else if (filters.dueFrom || filters.dueTo) {
      if (task.dueDate === null) return false;
      if (filters.dueFrom && task.dueDate < filters.dueFrom) return false;
      if (filters.dueTo && task.dueDate > filters.dueTo) return false;
    }
    return true;
  });
  return sortTasks(filtered, filters.sort, filters.order);
}

export class TaskService {
  constructor(private readonly db: Db) {}

  private touchList(listId: string, now: string): void {
    this.db.prepare('UPDATE todo_lists SET updated_at = ? WHERE id = ?').run(now, listId);
  }

  private getRow(listId: string, taskId: string): TaskRow | undefined {
    return this.db
      .prepare('SELECT * FROM tasks WHERE id = ? AND todo_list_id = ?')
      .get(taskId, listId) as unknown as TaskRow | undefined;
  }

  listTasks(listId: string, filters: TaskFilters): { tasks: TaskDto[]; stats: TaskStats } {
    const rows = this.db
      .prepare('SELECT * FROM tasks WHERE todo_list_id = ?')
      .all(listId) as unknown as TaskRow[];
    const all = rows.map(toDto);
    const done = all.filter((task) => task.status === 'DONE').length;
    return {
      tasks: filterAndSortTasks(all, filters),
      stats: { total: all.length, done, todo: all.length - done },
    };
  }

  createTask(listId: string, input: CreateTaskInput): TaskDto {
    const id = generateId();
    const now = new Date().toISOString();
    const title = input.title.trim();
    const description = normalizeDescription(input.description);
    const dueDate = input.dueDate ?? null;
    withTransaction(this.db, () => {
      const positionRow = this.db
        .prepare('SELECT COALESCE(MAX(position), -1) AS max_position FROM tasks WHERE todo_list_id = ?')
        .get(listId) as unknown as { max_position: number };
      this.db
        .prepare(
          `INSERT INTO tasks (
             id, todo_list_id, title, description, status, due_date, completed_at, position, created_at, updated_at
           ) VALUES (?, ?, ?, ?, 'TODO', ?, NULL, ?, ?, ?)`,
        )
        .run(id, listId, title, description, dueDate, positionRow.max_position + 1, now, now);
      this.touchList(listId, now);
    });
    const row = this.getRow(listId, id);
    if (!row) throw notFound('task');
    return toDto(row);
  }

  updateTask(listId: string, taskId: string, input: UpdateTaskInput): TaskDto {
    const existing = this.getRow(listId, taskId);
    if (!existing) throw notFound('task');
    const now = new Date().toISOString();
    const updates: string[] = [];
    const values: Array<string | null> = [];

    if (input.title !== undefined) {
      updates.push('title = ?');
      values.push(input.title.trim());
    }
    if (input.description !== undefined) {
      updates.push('description = ?');
      values.push(normalizeDescription(input.description));
    }
    if (input.dueDate !== undefined) {
      updates.push('due_date = ?');
      values.push(input.dueDate);
    }
    if (input.status !== undefined) {
      updates.push('status = ?');
      values.push(input.status);
      if (input.status === 'DONE') {
        // Повторное сохранение уже выполненной задачи не перезаписывает дату выполнения.
        updates.push('completed_at = ?');
        values.push(existing.status === 'DONE' ? existing.completed_at ?? now : now);
      } else {
        updates.push('completed_at = NULL');
      }
    }
    updates.push('updated_at = ?');
    values.push(now);

    withTransaction(this.db, () => {
      this.db
        .prepare(`UPDATE tasks SET ${updates.join(', ')} WHERE id = ? AND todo_list_id = ?`)
        .run(...values, taskId, listId);
      this.touchList(listId, now);
    });
    const updated = this.getRow(listId, taskId);
    if (!updated) throw notFound('task');
    return toDto(updated);
  }

  deleteTask(listId: string, taskId: string): void {
    const now = new Date().toISOString();
    withTransaction(this.db, () => {
      const result = this.db
        .prepare('DELETE FROM tasks WHERE id = ? AND todo_list_id = ?')
        .run(taskId, listId);
      if (result.changes === 0) throw notFound('task');
      this.touchList(listId, now);
    });
  }

  /**
   * Меняет ручной порядок задач. Принимает полный или частичный (видимый после фильтров)
   * список ID: выбранные задачи занимают те же позиции-слоты, что и раньше, в новом порядке.
   */
  reorderTasks(listId: string, taskIds: string[]): void {
    const now = new Date().toISOString();
    withTransaction(this.db, () => {
      const rows = this.db
        .prepare(
          'SELECT id FROM tasks WHERE todo_list_id = ? ORDER BY position ASC, created_at ASC, id ASC',
        )
        .all(listId) as unknown as Array<{ id: string }>;
      const currentIds = rows.map((row) => row.id);
      const allIds = new Set(currentIds);
      const selectedIds = new Set(taskIds);
      if (selectedIds.size !== taskIds.length) {
        throw new AppError(422, 'INVALID_TASK_ORDER', 'Порядок содержит повторяющиеся задачи');
      }
      if (taskIds.some((id) => !allIds.has(id))) {
        throw new AppError(
          422,
          'INVALID_TASK_ORDER',
          'Порядок содержит задачи, не принадлежащие этому списку',
        );
      }

      // Слоты, которые занимают выбранные задачи в полном списке.
      const slots = currentIds
        .map((id, index) => (selectedIds.has(id) ? index : -1))
        .filter((index) => index >= 0);
      const nextIds = [...currentIds];
      slots.forEach((slot, index) => {
        nextIds[slot] = taskIds[index];
      });

      const update = this.db.prepare(
        'UPDATE tasks SET position = ? WHERE id = ? AND todo_list_id = ?',
      );
      nextIds.forEach((id, index) => update.run(index, id, listId));
      this.touchList(listId, now);
    });
  }
}
