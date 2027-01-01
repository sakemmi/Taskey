export interface User {
  id: string;
  email: string;
  createdAt: string;
}

export type ListRole = 'owner' | 'editor' | 'viewer';
export type AccessSource = 'owner' | 'parent' | 'share';

export interface ListMeta {
  id: string;
  title: string;
  role: ListRole;
  isOwner: boolean;
  accessSource: AccessSource;
  createdAt: string;
  updatedAt: string;
}

export interface ListSummary extends ListMeta {
  position: number | null;
  totalTasks: number;
  doneTasks: number;
  todoTasks: number;
}

export interface ListsResponse {
  owned: ListSummary[];
  shared: ListSummary[];
}

export type TaskStatus = 'TODO' | 'DONE';
export type TaskStatusFilter = 'all' | TaskStatus;
export type TaskSortField = 'manual' | 'createdAt' | 'updatedAt' | 'dueDate' | 'title' | 'status';
export type TaskSortOrder = 'asc' | 'desc';

export interface Task {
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

export interface ListResponse {
  list: ListMeta;
  stats: TaskStats;
  tasks: Task[];
}

export interface KeysResponse {
  parentKey: string;
  shareKey: string;
}

export interface RedemptionResult {
  listId: string;
  title: string;
  role: ListRole;
}

export interface Connection {
  userId: string;
  email: string;
  role: 'editor' | 'viewer';
  keyType: 'parent' | 'share';
  connectedAt: string;
  updatedAt: string;
  revokedAt: string | null;
}

export interface Connections {
  active: Connection[];
  revoked: Connection[];
}

export type DueMode = 'any' | 'none' | 'on' | 'range';

export interface TaskFilterState {
  q: string;
  status: TaskStatusFilter;
  dueMode: DueMode;
  dueFrom: string;
  dueTo: string;
  sort: TaskSortField;
  order: TaskSortOrder;
}

export interface TaskInput {
  title: string;
  description: string | null;
  dueDate: string | null;
}

export interface TaskUpdateInput {
  title?: string;
  description?: string | null;
  dueDate?: string | null;
  status?: TaskStatus;
}
