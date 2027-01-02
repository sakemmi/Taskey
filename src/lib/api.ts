import type {
  AcceptInviteResponse,
  Connections,
  Invite,
  InviteKind,
  InviteResolution,
  ListMeta,
  ListResponse,
  ListsResponse,
  Task,
  TaskInput,
  TaskUpdateInput,
  User,
} from '../types';

export interface ValidationDetail {
  path: string;
  message: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ValidationDetail[];

  constructor(status: number, code: string, message: string, details?: ValidationDetail[]) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  suppressAuthEvent?: boolean;
}

interface ErrorPayload {
  error?: {
    code?: string;
    message?: string;
    details?: ValidationDetail[];
  };
}

const API_BASE = '/api';

export const UNAUTHORIZED_EVENT = 'taski:unauthorized';

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: options.method ?? 'GET',
      headers,
      credentials: 'same-origin',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new TypeError('Network request failed');
  }

  if (response.status === 204) return undefined as T;

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const errorPayload = (payload ?? {}) as ErrorPayload;
    const error = new ApiError(
      response.status,
      errorPayload.error?.code ?? 'UNKNOWN_ERROR',
      errorPayload.error?.message ?? `Ошибка сервера (${response.status})`,
      errorPayload.error?.details,
    );
    if (response.status === 401 && !options.suppressAuthEvent) {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
    throw error;
  }

  if (payload === null) {
    throw new ApiError(500, 'INVALID_RESPONSE', 'Сервер вернул некорректный ответ');
  }
  return payload as T;
}

export const api = {
  auth: {
    me: (signal?: AbortSignal) =>
      request<{ user: User }>('/auth/me', { signal, suppressAuthEvent: true }),
    login: (email: string, password: string) =>
      request<{ user: User }>('/auth/login', {
        method: 'POST',
        body: { email, password },
        suppressAuthEvent: true,
      }),
    register: (email: string, password: string) =>
      request<{ user: User }>('/auth/register', {
        method: 'POST',
        body: { email, password },
        suppressAuthEvent: true,
      }),
    logout: () =>
      request<void>('/auth/logout', { method: 'POST', suppressAuthEvent: true }),
    forgotPassword: (email: string) =>
      request<{ message: string; devResetPath?: string }>('/auth/forgot-password', {
        method: 'POST',
        body: { email },
        suppressAuthEvent: true,
      }),
    resetPassword: (token: string, password: string) =>
      request<{ message: string }>('/auth/reset-password', {
        method: 'POST',
        body: { token, password },
        suppressAuthEvent: true,
      }),
  },
  lists: {
    all: (signal?: AbortSignal) => request<ListsResponse>('/lists', { signal }),
    create: (title: string) =>
      request<{ list: ListMeta }>('/lists', { method: 'POST', body: { title } }),
    rename: (id: string, title: string) =>
      request<{ list: ListMeta }>(`/lists/${id}`, { method: 'PATCH', body: { title } }),
    remove: (id: string) => request<void>(`/lists/${id}`, { method: 'DELETE' }),
    reorder: (listIds: string[]) =>
      request<ListsResponse>('/lists/reorder', { method: 'PUT', body: { listIds } }),
    get: (id: string, query: string, signal?: AbortSignal) =>
      request<ListResponse>(`/lists/${id}${query ? `?${query}` : ''}`, { signal }),
    getMeta: (id: string, signal?: AbortSignal) =>
      request<{ list: ListMeta }>(`/lists/${id}/meta`, { signal }),
    getInvites: (id: string) => request<{ invites: Invite[] }>(`/lists/${id}/invites`),
    createInvite: (id: string, kind: InviteKind) =>
      request<{ invite: Invite }>(`/lists/${id}/invites`, {
        method: 'POST',
        body: { kind },
      }),
    revokeInvite: (id: string, inviteId: string) =>
      request<{ invites: Invite[] }>(`/lists/${id}/invites/${inviteId}`, {
        method: 'DELETE',
      }),
    getConnections: (id: string) =>
      request<{ connections: Connections }>(`/lists/${id}/connections`),
    disconnectConnection: (id: string, userId: string) =>
      request<{ connections: Connections }>(`/lists/${id}/connections/${userId}`, {
        method: 'DELETE',
      }),
    restoreConnection: (id: string, userId: string) =>
      request<{ connections: Connections }>(`/lists/${id}/connections/${userId}/restore`, {
        method: 'POST',
      }),
  },
  tasks: {
    create: (listId: string, input: TaskInput) =>
      request<{ task: Task }>(`/lists/${listId}/tasks`, {
        method: 'POST',
        body: input,
      }),
    update: (listId: string, taskId: string, input: TaskUpdateInput) =>
      request<{ task: Task }>(`/lists/${listId}/tasks/${taskId}`, {
        method: 'PATCH',
        body: input,
      }),
    remove: (listId: string, taskId: string) =>
      request<void>(`/lists/${listId}/tasks/${taskId}`, { method: 'DELETE' }),
    reorder: (listId: string, taskIds: string[]) =>
      request<void>(`/lists/${listId}/tasks/reorder`, {
        method: 'PUT',
        body: { taskIds },
      }),
  },
  invites: {
    resolve: (token: string, query: string, signal?: AbortSignal) =>
      request<InviteResolution>(
        `/invites/${encodeURIComponent(token)}${query ? `?${query}` : ''}`,
        { signal },
      ),
    accept: (token: string) =>
      request<AcceptInviteResponse>(`/invites/${encodeURIComponent(token)}/accept`, {
        method: 'POST',
      }),
  },
};
