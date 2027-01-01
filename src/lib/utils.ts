import { ApiError } from './api';

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

const fullDateTimeFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const shortDateFormatter = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
const longDateFormatter = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' });
const timeFormatter = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });

function parseDate(value: string | Date): Date {
  return value instanceof Date ? value : new Date(value);
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function formatDateTime(iso: string): string {
  const date = parseDate(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return fullDateTimeFormatter.format(date).replace(' г.', '');
}

export function formatShortDate(iso: string): string {
  const date = parseDate(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const now = new Date();
  const base = shortDateFormatter.format(date);
  return date.getFullYear() === now.getFullYear() ? base : `${base} ${date.getFullYear()}`;
}

/** Формат даты срока: dueDate хранится как календарная дата YYYY-MM-DD. */
export function formatDueDate(dueDate: string): string {
  const date = new Date(`${dueDate}T00:00:00`);
  if (Number.isNaN(date.getTime())) return dueDate;
  const now = new Date();
  const base = longDateFormatter.format(date);
  return date.getFullYear() === now.getFullYear() ? base : `${base} ${date.getFullYear()}`;
}

export function formatListUpdated(iso: string): string {
  const date = parseDate(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const now = new Date();
  if (isSameDay(date, now)) return `сегодня, ${timeFormatter.format(date)}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (isSameDay(date, yesterday)) return `вчера, ${timeFormatter.format(date)}`;
  return `${formatShortDate(iso)}, ${timeFormatter.format(date)}`;
}

export function todayLocalDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysToLocalDate(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isOverdue(dueDate: string | null, status: 'TODO' | 'DONE'): boolean {
  return status === 'TODO' && dueDate !== null && dueDate < todayLocalDate();
}

export function pluralize(
  count: number,
  one: string,
  few: string,
  many: string,
): string {
  const abs = Math.abs(count);
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
}

export function tasksWord(count: number): string {
  return pluralize(count, 'задача', 'задачи', 'задач');
}

export function listsWord(count: number): string {
  return pluralize(count, 'список', 'списка', 'списков');
}

export function getInitial(email: string): string {
  return email.trim().charAt(0).toUpperCase() || '?';
}

export function roleLabel(role: 'owner' | 'editor' | 'viewer'): string {
  if (role === 'owner') return 'Владелец';
  if (role === 'editor') return 'Редактор';
  return 'Только просмотр';
}

export function safeRedirect(from: unknown): string {
  return typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from : '/';
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

export function errorMessage(error: unknown, fallback = 'Не удалось выполнить действие. Попробуйте ещё раз'): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof TypeError) return 'Не удалось связаться с сервером. Проверьте подключение и попробуйте ещё раз';
  return fallback;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Ниже — fallback для браузеров без разрешения на Clipboard API.
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '0';
    textarea.style.left = '0';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const copied = document.execCommand('copy');
    textarea.remove();
    return copied;
  } catch {
    return false;
  }
}

const listTones = [
  { tile: 'bg-forest-soft text-forest', bar: 'bg-forest' },
  { tile: 'bg-sun-soft text-sun-strong', bar: 'bg-sun' },
  { tile: 'bg-blue-soft text-blue', bar: 'bg-blue' },
  { tile: 'bg-violet-soft text-violet', bar: 'bg-violet' },
  { tile: 'bg-rose-soft text-rose', bar: 'bg-rose' },
];

export function listTone(id: string): { tile: string; bar: string } {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) >>> 0;
  }
  return listTones[hash % listTones.length];
}
