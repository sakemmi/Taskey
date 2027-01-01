export interface ValidationDetail {
  path: string;
  message: string;
}

export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ValidationDetail[];

  constructor(status: number, code: string, message: string, details?: ValidationDetail[]) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const notFound = (what: 'list' | 'task' = 'list') =>
  what === 'list'
    ? new AppError(404, 'LIST_NOT_FOUND', 'Список не найден или у вас нет к нему доступа')
    : new AppError(404, 'TASK_NOT_FOUND', 'Задача не найдена в этом списке');

export const forbidden = (message = 'Недостаточно прав для этого действия') =>
  new AppError(403, 'FORBIDDEN', message);
