import { generateId, generateInviteToken } from '../crypto.js';
import type { CryptoService } from '../crypto.js';
import { withTransaction } from '../db/index.js';
import type { Db } from '../db/index.js';
import { AppError, forbidden, notFound } from '../errors.js';

export type ListRole = 'owner' | 'parent';
export type AccessRequirement = 'view' | 'edit' | 'owner';
export type InviteKind = 'guest' | 'parent';

export interface ListRow {
  id: string;
  owner_id: string;
  title: string;
  position: number;
  created_at: string;
  updated_at: string;
}

export interface ListAccess {
  list: ListRow;
  role: ListRole;
  isOwner: boolean;
}

export interface ListMeta {
  id: string;
  title: string;
  role: ListRole;
  isOwner: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ListSummary extends ListMeta {
  position: number | null;
  totalTasks: number;
  doneTasks: number;
  todoTasks: number;
}

export interface InviteDto {
  id: string;
  kind: InviteKind;
  path: string;
  createdAt: string;
  createdByEmail: string;
  createdByMe: boolean;
}

export interface InviteRow {
  id: string;
  todo_list_id: string;
  kind: InviteKind;
  token_hash: string;
  token_enc: string;
  created_by_user_id: string;
  created_at: string;
  revoked_at: string | null;
}

export interface InviteContext {
  invite: InviteRow;
  list: ListRow;
}

export interface ParentAcceptResult {
  listId: string;
  title: string;
  role: 'owner' | 'parent';
}

export interface ConnectionDto {
  userId: string;
  email: string;
  role: 'parent';
  linkId: string | null;
  connectedAt: string;
  updatedAt: string;
  revokedAt: string | null;
}

export interface ConnectionsResult {
  active: ConnectionDto[];
  revoked: ConnectionDto[];
}

interface ListCountRow {
  id: string;
  title: string;
  position: number;
  created_at: string;
  updated_at: string;
  total_tasks: number;
  done_tasks: number;
}

interface InviteWithCreatorRow extends InviteRow {
  creator_email: string;
}

interface MemberRow {
  id: string;
  role: string;
  revoked_at: string | null;
}

interface ConnectionRow {
  user_id: string;
  email: string;
  role: string;
  source_link_id: string | null;
  created_at: string;
  updated_at: string;
  revoked_at: string | null;
}

const INVITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function listMetaFromAccess(access: ListAccess): ListMeta {
  return {
    id: access.list.id,
    title: access.list.title,
    role: access.role,
    isOwner: access.isOwner,
    createdAt: access.list.created_at,
    updatedAt: access.list.updated_at,
  };
}

export function roleAllows(role: ListRole, requirement: AccessRequirement): boolean {
  if (requirement === 'view') return true;
  if (requirement === 'edit') return role === 'owner' || role === 'parent';
  return role === 'owner';
}

function inviteInvalid(): AppError {
  return new AppError(404, 'INVALID_INVITE', 'Ссылка-приглашение не найдена или больше не действует');
}

function inviteNotFound(): AppError {
  return new AppError(404, 'INVITE_NOT_FOUND', 'Ссылка-приглашение не найдена или уже отозвана');
}

export class ListService {
  constructor(
    private readonly db: Db,
    private readonly crypto: CryptoService,
  ) {}

  private inviteAad(inviteId: string): string {
    return `invite-link:${inviteId}`;
  }

  getAccess(userId: string, listId: string): ListAccess | null {
    const list = this.db
      .prepare('SELECT * FROM todo_lists WHERE id = ?')
      .get(listId) as unknown as ListRow | undefined;
    if (!list) return null;
    if (list.owner_id === userId) {
      return { list, role: 'owner', isOwner: true };
    }
    const member = this.db
      .prepare(
        `SELECT id, role, revoked_at FROM list_members
         WHERE todo_list_id = ? AND user_id = ? AND revoked_at IS NULL`,
      )
      .get(listId, userId) as unknown as MemberRow | undefined;
    if (!member) return null;
    return { list, role: 'parent', isOwner: false };
  }

  requireAccess(userId: string, listId: string, requirement: AccessRequirement): ListAccess {
    const access = this.getAccess(userId, listId);
    if (!access) throw notFound('list');
    if (!roleAllows(access.role, requirement)) {
      throw forbidden(
        requirement === 'owner'
          ? 'Это действие доступно только владельцу списка'
          : 'Недостаточно прав для этого действия',
      );
    }
    return access;
  }

  listForUser(userId: string): { owned: ListSummary[]; shared: ListSummary[] } {
    const ownedRows = this.db
      .prepare(
        `SELECT l.id, l.title, l.position, l.created_at, l.updated_at,
           (SELECT COUNT(*) FROM tasks t WHERE t.todo_list_id = l.id) AS total_tasks,
           (SELECT COUNT(*) FROM tasks t WHERE t.todo_list_id = l.id AND t.status = 'DONE') AS done_tasks
         FROM todo_lists l
         WHERE l.owner_id = ?
         ORDER BY l.position ASC, l.created_at ASC`,
      )
      .all(userId) as unknown as ListCountRow[];

    const sharedRows = this.db
      .prepare(
        `SELECT l.id, l.title, l.position, l.created_at, l.updated_at,
           (SELECT COUNT(*) FROM tasks t WHERE t.todo_list_id = l.id) AS total_tasks,
           (SELECT COUNT(*) FROM tasks t WHERE t.todo_list_id = l.id AND t.status = 'DONE') AS done_tasks
         FROM list_members lm
         JOIN todo_lists l ON l.id = lm.todo_list_id
         WHERE lm.user_id = ? AND l.owner_id <> ? AND lm.revoked_at IS NULL
         ORDER BY l.updated_at DESC`,
      )
      .all(userId, userId) as unknown as ListCountRow[];

    const mapCounts = (row: ListCountRow) => ({
      totalTasks: row.total_tasks,
      doneTasks: row.done_tasks,
      todoTasks: row.total_tasks - row.done_tasks,
    });

    return {
      owned: ownedRows.map((row) => ({
        id: row.id,
        title: row.title,
        role: 'owner' as const,
        isOwner: true,
        position: row.position,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        ...mapCounts(row),
      })),
      shared: sharedRows.map((row) => ({
        id: row.id,
        title: row.title,
        role: 'parent' as const,
        isOwner: false,
        position: null,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        ...mapCounts(row),
      })),
    };
  }

  createList(ownerId: string, title: string): ListMeta {
    const id = generateId();
    const now = new Date().toISOString();
    withTransaction(this.db, () => {
      const row = this.db
        .prepare('SELECT COALESCE(MAX(position), -1) AS max_position FROM todo_lists WHERE owner_id = ?')
        .get(ownerId) as unknown as { max_position: number };
      // В унаследованной схеме остались обязательные технические колонки;
      // они больше не используются и заполняются уникальными заглушками.
      this.db
        .prepare(
          `INSERT INTO todo_lists (
             id, owner_id, title, parent_key_hash, share_key_hash,
             parent_key_enc, share_key_enc, position, created_at, updated_at
           ) VALUES (
             ?, ?, ?, lower(hex(randomblob(32))), lower(hex(randomblob(32))),
             'unused', 'unused', ?, ?, ?
           )`,
        )
        .run(id, ownerId, title, row.max_position + 1, now, now);
    });

    return {
      id,
      title,
      role: 'owner',
      isOwner: true,
      createdAt: now,
      updatedAt: now,
    };
  }

  renameList(listId: string, title: string): void {
    const result = this.db
      .prepare('UPDATE todo_lists SET title = ?, updated_at = ? WHERE id = ?')
      .run(title, new Date().toISOString(), listId);
    if (result.changes === 0) throw notFound('list');
  }

  deleteList(listId: string): void {
    this.db.prepare('DELETE FROM todo_lists WHERE id = ?').run(listId);
  }

  reorderLists(ownerId: string, listIds: string[]): void {
    if (new Set(listIds).size !== listIds.length) {
      throw new AppError(409, 'REORDER_CONFLICT', 'Порядок списков содержит повторяющиеся элементы');
    }
    withTransaction(this.db, () => {
      const rows = this.db
        .prepare('SELECT id FROM todo_lists WHERE owner_id = ?')
        .all(ownerId) as unknown as Array<{ id: string }>;
      const ownedIds = new Set(rows.map((row) => row.id));
      if (ownedIds.size !== listIds.length || listIds.some((id) => !ownedIds.has(id))) {
        throw new AppError(
          409,
          'REORDER_CONFLICT',
          'Список списков изменился. Обновите страницу и попробуйте снова',
        );
      }
      const update = this.db.prepare('UPDATE todo_lists SET position = ? WHERE id = ? AND owner_id = ?');
      listIds.forEach((id, index) => update.run(index, id, ownerId));
    });
  }

  private toInviteDto(row: InviteWithCreatorRow, currentUserId: string): InviteDto {
    let token: string;
    try {
      token = this.crypto.decryptInviteToken(row.token_enc, this.inviteAad(row.id));
    } catch {
      throw new AppError(
        500,
        'INVITE_READ_FAILED',
        'Не удалось прочитать ссылку-приглашение. Проверьте, что APP_SECRET не менялся после её создания',
      );
    }
    return {
      id: row.id,
      kind: row.kind,
      path: `/invite/${token}`,
      createdAt: row.created_at,
      createdByEmail: row.creator_email,
      createdByMe: row.created_by_user_id === currentUserId,
    };
  }

  listInvites(userId: string, listId: string): InviteDto[] {
    const access = this.getAccess(userId, listId);
    if (!access) throw notFound('list');
    const rows = this.db
      .prepare(
        `SELECT il.*, u.email AS creator_email
         FROM invite_links il
         JOIN users u ON u.id = il.created_by_user_id
         WHERE il.todo_list_id = ? AND il.revoked_at IS NULL
         ORDER BY il.created_at DESC, il.id DESC`,
      )
      .all(listId) as unknown as InviteWithCreatorRow[];
    return rows
      .filter(
        (row) =>
          access.role === 'owner' ||
          (row.kind === 'guest' && row.created_by_user_id === userId),
      )
      .map((row) => this.toInviteDto(row, userId));
  }

  createInvite(userId: string, listId: string, kind: InviteKind): InviteDto {
    const access = this.getAccess(userId, listId);
    if (!access) throw notFound('list');
    if (kind === 'parent' && access.role !== 'owner') {
      throw forbidden('Создавать ссылки родителя может только владелец списка');
    }
    const id = generateId();
    const token = generateInviteToken();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO invite_links (
           id, todo_list_id, kind, token_hash, token_enc, created_by_user_id, created_at, revoked_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(
        id,
        listId,
        kind,
        this.crypto.hashInviteToken(token),
        this.crypto.encryptInviteToken(token, this.inviteAad(id)),
        userId,
        now,
      );
    const creator = this.db.prepare('SELECT email FROM users WHERE id = ?').get(userId) as unknown as
      | { email: string }
      | undefined;
    return {
      id,
      kind,
      path: `/invite/${token}`,
      createdAt: now,
      createdByEmail: creator?.email ?? '',
      createdByMe: true,
    };
  }

  revokeInvite(userId: string, listId: string, inviteId: string): void {
    const access = this.getAccess(userId, listId);
    if (!access) throw notFound('list');
    const invite = this.db
      .prepare(
        'SELECT * FROM invite_links WHERE id = ? AND todo_list_id = ? AND revoked_at IS NULL',
      )
      .get(inviteId, listId) as unknown as InviteRow | undefined;
    if (
      !invite ||
      (access.role !== 'owner' &&
        (invite.kind !== 'guest' || invite.created_by_user_id !== userId))
    ) {
      throw inviteNotFound();
    }
    this.db
      .prepare('UPDATE invite_links SET revoked_at = ? WHERE id = ? AND todo_list_id = ?')
      .run(new Date().toISOString(), inviteId, listId);
  }

  getInviteContext(token: string): InviteContext {
    if (!INVITE_TOKEN_PATTERN.test(token)) throw inviteInvalid();
    const invite = this.db
      .prepare('SELECT * FROM invite_links WHERE token_hash = ? AND revoked_at IS NULL')
      .get(this.crypto.hashInviteToken(token)) as unknown as InviteRow | undefined;
    if (!invite) throw inviteInvalid();
    const list = this.db
      .prepare('SELECT * FROM todo_lists WHERE id = ?')
      .get(invite.todo_list_id) as unknown as ListRow | undefined;
    if (!list) throw inviteInvalid();
    return { invite, list };
  }

  acceptParentInvite(token: string, userId: string): ParentAcceptResult {
    const { invite, list } = this.getInviteContext(token);
    if (invite.kind !== 'parent') {
      throw new AppError(
        400,
        'NOT_PARENT_INVITE',
        'Это гостевая ссылка: по ней доступен только просмотр',
      );
    }
    if (list.owner_id === userId) {
      return { listId: list.id, title: list.title, role: 'owner' };
    }
    const now = new Date().toISOString();
    withTransaction(this.db, () => {
      const existing = this.db
        .prepare('SELECT id, role, revoked_at FROM list_members WHERE todo_list_id = ? AND user_id = ?')
        .get(list.id, userId) as unknown as MemberRow | undefined;
      if (existing?.revoked_at) {
        throw new AppError(
          403,
          'ACCESS_REVOKED',
          'Владелец отключил ваш доступ к этому списку. Попросите владельца восстановить доступ',
        );
      }
      if (existing) {
        this.db
          .prepare('UPDATE list_members SET updated_at = ? WHERE id = ?')
          .run(now, existing.id);
        return;
      }
      this.db
        .prepare(
          `INSERT INTO list_members (
             id, todo_list_id, user_id, role, source_link_id, created_at, updated_at, revoked_at
           ) VALUES (?, ?, ?, 'parent', ?, ?, ?, NULL)`,
        )
        .run(generateId(), list.id, userId, invite.id, now, now);
    });
    return { listId: list.id, title: list.title, role: 'parent' };
  }

  listConnections(listId: string): ConnectionsResult {
    const rows = this.db
      .prepare(
        `SELECT lm.user_id, u.email, lm.role, lm.source_link_id,
           lm.created_at, lm.updated_at, lm.revoked_at
         FROM list_members lm
         JOIN users u ON u.id = lm.user_id
         WHERE lm.todo_list_id = ?
         ORDER BY lm.updated_at DESC`,
      )
      .all(listId) as unknown as ConnectionRow[];
    const connections: ConnectionDto[] = rows.map((row) => ({
      userId: row.user_id,
      email: row.email,
      role: 'parent',
      linkId: row.source_link_id,
      connectedAt: row.created_at,
      updatedAt: row.updated_at,
      revokedAt: row.revoked_at,
    }));
    return {
      active: connections.filter((connection) => connection.revokedAt === null),
      revoked: connections.filter((connection) => connection.revokedAt !== null),
    };
  }

  disconnectUser(listId: string, userId: string): void {
    const now = new Date().toISOString();
    const result = this.db
      .prepare(
        `UPDATE list_members SET revoked_at = ?, updated_at = ?
         WHERE todo_list_id = ? AND user_id = ? AND revoked_at IS NULL`,
      )
      .run(now, now, listId, userId);
    if (result.changes === 0) {
      throw new AppError(404, 'CONNECTION_NOT_FOUND', 'Подключение не найдено или уже отключено');
    }
  }

  restoreUser(listId: string, userId: string): void {
    const now = new Date().toISOString();
    const result = this.db
      .prepare(
        `UPDATE list_members SET revoked_at = NULL, updated_at = ?
         WHERE todo_list_id = ? AND user_id = ? AND revoked_at IS NOT NULL`,
      )
      .run(now, listId, userId);
    if (result.changes === 0) {
      throw new AppError(404, 'CONNECTION_NOT_FOUND', 'Отключённый пользователь не найден');
    }
  }
}
