import { z } from 'zod';
import { AppError } from './errors.js';
import type { ValidationDetail } from './errors.js';

export function parseInput<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const details: ValidationDetail[] = result.error.issues.map((issue) => ({
      path: issue.path.map(String).join('.') || 'body',
      message: issue.message,
    }));
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      details[0]?.message ?? 'Проверьте правильность заполненных полей',
      details,
    );
  }
  return result.data;
}

const emailSchema = z
  .string({ error: 'Укажите email' })
  .trim()
  .toLowerCase()
  .min(1, 'Укажите email')
  .max(254, 'Email слишком длинный')
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Введите корректный email');

export const passwordSchema = z
  .string({ error: 'Укажите пароль' })
  .min(8, 'Пароль должен содержать минимум 8 символов')
  .max(128, 'Пароль должен быть не длиннее 128 символов')
  .refine((value) => /\p{L}/u.test(value) && /\d/.test(value), {
    message: 'Пароль должен содержать хотя бы одну букву и одну цифру',
  });

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string({ error: 'Укажите пароль' }).min(1, 'Укажите пароль').max(128, 'Слишком длинный пароль'),
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z.object({
  token: z.string({ error: 'Отсутствует токен сброса' }).trim().min(20, 'Некорректный токен сброса').max(200),
  password: passwordSchema,
});

export const listTitleSchema = z
  .string({ error: 'Введите название списка' })
  .trim()
  .min(1, 'Введите название списка')
  .max(80, 'Название списка должно быть не длиннее 80 символов');

export const createListSchema = z.object({ title: listTitleSchema });
export const renameListSchema = z.object({ title: listTitleSchema });

export const reorderListsSchema = z.object({
  listIds: z
    .array(z.string({ error: 'Некорректный идентификатор списка' }).min(1))
    .min(1, 'Передайте порядок списков')
    .max(5000, 'Слишком много списков'),
});

export const regenerateKeysSchema = z.object({
  keyType: z.enum(['parent', 'share', 'both'], {
    error: 'Укажите тип ключа: parent, share или both',
  }),
});

export const redeemKeySchema = z.object({
  key: z
    .string({ error: 'Введите ключ доступа' })
    .trim()
    .regex(/^(pk|sk)_[A-Za-z0-9_-]{43}$/, 'Ключ выглядит некорректно. Проверьте, что он скопирован полностью'),
});

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const idSchema = z
  .string({ error: 'Некорректный идентификатор' })
  .regex(UUID_PATTERN, 'Некорректный идентификатор');

function isValidCalendarDate(value: string): boolean {
  const [yearText, monthText, dayText] = value.split('-');
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  if (year < 1900 || year > 2100) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export const dueDateSchema = z
  .string({ error: 'Некорректная дата' })
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Укажите дату в формате ГГГГ-ММ-ДД')
  .refine(isValidCalendarDate, 'Такой даты не существует');

const taskTitleSchema = z
  .string({ error: 'Введите название задачи' })
  .trim()
  .min(1, 'Введите название задачи')
  .max(160, 'Название задачи должно быть не длиннее 160 символов');

const taskDescriptionSchema = z
  .string({ error: 'Описание должно быть строкой' })
  .trim()
  .max(4000, 'Описание должно быть не длиннее 4000 символов');

const taskStatusSchema = z.enum(['TODO', 'DONE'], {
  error: 'Статус должен быть TODO или DONE',
});

export const createTaskSchema = z
  .object({
    title: taskTitleSchema,
    description: taskDescriptionSchema.nullable().optional(),
    dueDate: dueDateSchema.nullable().optional(),
  })
  .strict();

export const updateTaskSchema = z
  .object({
    title: taskTitleSchema.optional(),
    description: taskDescriptionSchema.nullable().optional(),
    dueDate: dueDateSchema.nullable().optional(),
    status: taskStatusSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.description !== undefined ||
      value.dueDate !== undefined ||
      value.status !== undefined,
    { message: 'Передайте хотя бы одно поле для изменения' },
  );

export const taskReorderSchema = z
  .object({
    taskIds: z
      .array(idSchema)
      .min(1, 'Передайте порядок задач')
      .max(10000, 'Слишком много задач в одном запросе'),
  })
  .strict();

const sortFields = ['manual', 'createdAt', 'updatedAt', 'dueDate', 'title', 'status'] as const;
export type TaskSortField = (typeof sortFields)[number];
export type TaskSortOrder = 'asc' | 'desc';
export type TaskStatusFilter = 'all' | 'TODO' | 'DONE';

export interface TaskFilters {
  q: string;
  status: TaskStatusFilter;
  dueFrom: string | null;
  dueTo: string | null;
  noDue: boolean;
  sort: TaskSortField;
  order: TaskSortOrder;
}

const optionalQueryDate = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  dueDateSchema.optional(),
);

export const taskQuerySchema = z
  .object({
    q: z.string().trim().max(160, 'Поисковый запрос слишком длинный').optional().default(''),
    status: z.enum(['all', 'TODO', 'DONE'], { error: 'Некорректный фильтр статуса' }).optional().default('all'),
    dueFrom: optionalQueryDate,
    dueTo: optionalQueryDate,
    noDue: z
      .enum(['true', 'false'], { error: 'Параметр noDue должен быть true или false' })
      .optional()
      .transform((value) => value === 'true'),
    sort: z.enum(sortFields, { error: 'Некорректное поле сортировки' }).optional().default('manual'),
    order: z.enum(['asc', 'desc'], { error: 'Некорректное направление сортировки' }).optional().default('asc'),
  })
  .superRefine((value, ctx) => {
    if (value.noDue && (value.dueFrom || value.dueTo)) {
      ctx.addIssue({
        code: 'custom',
        path: ['noDue'],
        message: 'Нельзя одновременно выбрать задачи без срока и фильтр по датам',
      });
    }
    if (value.dueFrom && value.dueTo && value.dueFrom > value.dueTo) {
      ctx.addIssue({
        code: 'custom',
        path: ['dueTo'],
        message: 'Дата окончания диапазона не может быть раньше даты начала',
      });
    }
  })
  .transform(
    (value): TaskFilters => ({
      q: value.q,
      status: value.status,
      dueFrom: value.dueFrom ?? null,
      dueTo: value.dueTo ?? null,
      noDue: value.noDue,
      sort: value.sort,
      order: value.order,
    }),
  );
