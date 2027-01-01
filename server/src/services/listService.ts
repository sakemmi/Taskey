import { generateAccessKey, generateId } from '../crypto.js';
import type { AccessKeyKind, CryptoService } from '../crypto.js';
import { withTransaction } from '../db/index.js';
import type { Db } from '../db/index.js';
import { AppError, forbidden, notFound } from '../errors.js';

export type ListRole = 'owner' | 'editor' | 'viewer';
export type AccessSource = 'owner' | 'parent' | 'share';
export type AccessRequirement = 'view' | 'edit' | 'owner';

export interface ListRow {
  id: string;
  owner_id: string;
  title: string;
  parent_key_hash: string;
  share_key_hash: string;
  parent_key_enc: string;
  share_key_enc: string;
  parent_key_version: number;
  share_key_version: number;
  position: number;
  created_at: string;
  updated_at: string;
}

export interface ListAccess {
  list: ListRow;
  role: ListRole;
  isOwner: boolean;
  source: AccessSource;
}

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

export interface ListKeys {
  parentKey: string;
  shareKey: string;
}

export interface RedemptionResult {
  listId: string;
  title: string;
  role: ListRole;
}

export interface ConnectionDto {
  userId: string;
  email: string;
  role: 'editor' | 'viewer';
  keyType: 'parent' | 'share';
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

interface SharedListRow extends ListCountRow {
  role: 'editor' | 'viewer';
  source: 'parent' | 'share';
  granted_at: string;
}

interface GrantRow {
  id: string;
  role: 'editor' | 'viewer';
  source: 'parent' | 'share';
  revoked_at: string | null;
}

interface ConnectionRow {
  user_id: string;
  email: string;
  role: 'editor' | 'viewer';
  source: 'parent' | 'share';
  created_at: string;
  updated_at: string;
  revoked_at: string | null;
}

export function listMetaFromAccess(access: ListAccess): ListMeta {
  return {
    id: access.list.id,
    title: access.list.title,
    role: access.role,
    isOwner: access.isOwner,
    accessSource: access.source,
    createdAt: access.list.created_at,
    updatedAt: access.list.updated_at,
  };
}

export function roleAllows(role: ListRole, requirement: AccessRequirement): boolean {
  if (requirement === 'view') return true;
  if (requirement === 'edit') return role === 'owner' || role === 'editor';
  return role === 'owner';
}

function keyAad(listId: string, kind: AccessKeyKind): string {
  return `todo-list:${listId}:${kind}-key`;
}

export class ListService {
  constructor(
    private readonly db: Db,
    private readonly crypto: CryptoService,
  ) {}

  getAccess(userId: string, listId: string): ListAccess | null {
    const list = this.db
      .prepare('SELECT * FROM todo_lists WHERE id = ?')
      .get(listId) as unknown as ListRow | undefined;
    if (!list) return null;
    if (list.owner_id === userId) {
      return { list, role: 'owner', isOwner: true, source: 'owner' };
    }
    // Грант действителен только для той версии ключа, по которой он был выдан.
    const grant = this.db
      .prepare(
        `SELECT id, role, source FROM list_access
         WHERE todo_list_id = ? AND user_id = ?
           AND revoked_at IS NULL
           AND ((source = 'parent' AND key_version = ?) OR (source = 'share' AND key_version = ?))`,
      )
      .get(listId, userId, list.parent_key_version, list.share_key_version) as unknown as
      | GrantRow
      | undefined;
    if (!grant) return null;
    return { list, role: grant.role, isOwner: false, source: grant.source };
  }

  requireAccess(userId: string, listId: string, requirement: AccessRequirement): ListAccess {
    const access = this.getAccess(userId, listId);
    if (!access) throw notFound('list');
    if (!roleAllows(access.role, requirement)) {
      throw forbidden(
        requirement === 'owner'
          ? 'Это действие доступно только владельцу списка'
          : 'Недостаточно прав: доступ к этому списку открыт только для чтения',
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
           la.role AS role, la.source AS source, la.created_at AS granted_at,
           (SELECT COUNT(*) FROM tasks t WHERE t.todo_list_id = l.id) AS total_tasks,
           (SELECT COUNT(*) FROM tasks t WHERE t.todo_list_id = l.id AND t.status = 'DONE') AS done_tasks
         FROM list_access la
         JOIN todo_lists l ON l.id = la.todo_list_id
         WHERE la.user_id = ? AND l.owner_id <> ?
           AND la.revoked_at IS NULL
           AND ((la.source = 'parent' AND la.key_version = l.parent_key_version)
             OR (la.source = 'share' AND la.key_version = l.share_key_version))
         ORDER BY l.updated_at DESC`,
      )
      .all(userId, userId) as unknown as SharedListRow[];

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
        accessSource: 'owner' as const,
        position: row.position,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        ...mapCounts(row),
      })),
      shared: sharedRows.map((row) => ({
        id: row.id,
        title: row.title,
        role: row.role,
        isOwner: false,
        accessSource: row.source,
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
    const parentKey = generateAccessKey('parent');
    const shareKey = generateAccessKey('share');
    const parentKeyHash = this.crypto.hashAccessKey(parentKey);
    const shareKeyHash = this.crypto.hashAccessKey(shareKey);
    const parentKeyEnc = this.crypto.encryptAccessKey(parentKey, keyAad(id, 'parent'));
    const shareKeyEnc = this.crypto.encryptAccessKey(shareKey, keyAad(id, 'share'));

    withTransaction(this.db, () => {
      const row = this.db
        .prepare('SELECT COALESCE(MAX(position), -1) AS max_position FROM todo_lists WHERE owner_id = ?')
        .get(ownerId) as unknown as { max_position: number };
      this.db
        .prepare(
          `INSERT INTO todo_lists (
             id, owner_id, title, parent_key_hash, share_key_hash,
             parent_key_enc, share_key_enc, parent_key_version, share_key_version,
             position, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`,
        )
        .run(
          id,
          ownerId,
          title,
          parentKeyHash,
          shareKeyHash,
          parentKeyEnc,
          shareKeyEnc,
          row.max_position + 1,
          now,
          now,
        );
    });

    return {
      id,
      title,
      role: 'owner',
      isOwner: true,
      accessSource: 'owner',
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

  private readKeys(list: ListRow): ListKeys {
    try {
      return {
        parentKey: this.crypto.decryptAccessKey(list.parent_key_enc, keyAad(list.id, 'parent')),
        shareKey: this.crypto.decryptAccessKey(list.share_key_enc, keyAad(list.id, 'share')),
      };
    } catch {
      throw new AppError(
        500,
        'KEY_DECRYPTION_FAILED',
        'Не удалось прочитать ключи списка. Проверьте, что APP_SECRET не менялся после создания списка',
      );
    }
  }

  getKeys(listId: string): ListKeys {
    const list = this.db
      .prepare('SELECT * FROM todo_lists WHERE id = ?')
      .get(listId) as unknown as ListRow | undefined;
    if (!list) throw notFound('list');
    return this.readKeys(list);
  }

  regenerateKeys(listId: string, keyType: 'parent' | 'share' | 'both'): ListKeys {
    withTransaction(this.db, () => {
      const list = this.db
        .prepare('SELECT * FROM todo_lists WHERE id = ?')
        .get(listId) as unknown as ListRow | undefined;
      if (!list) throw notFound('list');
      const now = new Date().toISOString();
      const regenerateParent = keyType === 'parent' || keyType === 'both';
      const regenerateShare = keyType === 'share' || keyType === 'both';

      if (regenerateParent) {
        const key = generateAccessKey('parent');
        this.db
          .prepare(
            `UPDATE todo_lists
             SET parent_key_hash = ?, parent_key_enc = ?, parent_key_version = parent_key_version + 1, updated_at = ?
             WHERE id = ?`,
          )
          .run(
            this.crypto.hashAccessKey(key),
            this.crypto.encryptAccessKey(key, keyAad(listId, 'parent')),
            now,
            listId,
          );
        this.db
          .prepare("DELETE FROM list_access WHERE todo_list_id = ? AND source = 'parent'")
          .run(listId);
      }
      if (regenerateShare) {
        const key = generateAccessKey('share');
        this.db
          .prepare(
            `UPDATE todo_lists
             SET share_key_hash = ?, share_key_enc = ?, share_key_version = share_key_version + 1, updated_at = ?
             WHERE id = ?`,
          )
          .run(
            this.crypto.hashAccessKey(key),
            this.crypto.encryptAccessKey(key, keyAad(listId, 'share')),
            now,
            listId,
          );
        this.db
          .prepare("DELETE FROM list_access WHERE todo_list_id = ? AND source = 'share'")
          .run(listId);
      }
    });
    return this.getKeys(listId);
  }

  listConnections(listId: string): ConnectionsResult {
    const rows = this.db
      .prepare(
        `SELECT la.user_id, u.email, la.role, la.source, la.created_at, la.updated_at, la.revoked_at
         FROM list_access la
         JOIN users u ON u.id = la.user_id
         WHERE la.todo_list_id = ?
         ORDER BY la.updated_at DESC`,
      )
      .all(listId) as unknown as ConnectionRow[];
    const connections: ConnectionDto[] = rows.map((row) => ({
      userId: row.user_id,
      email: row.email,
      role: row.role,
      keyType: row.source,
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
        `UPDATE list_access SET revoked_at = ?, updated_at = ?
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
        `UPDATE list_access SET revoked_at = NULL, updated_at = ?
         WHERE todo_list_id = ? AND user_id = ? AND revoked_at IS NOT NULL`,
      )
      .run(now, listId, userId);
    if (result.changes === 0) {
      throw new AppError(404, 'CONNECTION_NOT_FOUND', 'Отключённый пользователь не найден');
    }
  }

  redeemKey(userId: string, key: string): RedemptionResult {
    const kind: AccessKeyKind = key.startsWith('pk_') ? 'parent' : 'share';
    const hash = this.crypto.hashAccessKey(key);
    const column = kind === 'parent' ? 'parent_key_hash' : 'share_key_hash';
    const list = this.db
      .prepare(`SELECT * FROM todo_lists WHERE ${column} = ?`)
      .get(hash) as unknown as ListRow | undefined;
    if (!list) {
      throw new AppError(404, 'INVALID_KEY', 'Ключ не найден или больше не действует');
    }
    if (list.owner_id === userId) {
      return { listId: list.id, title: list.title, role: 'owner' };
    }
    const requestedRole: 'editor' | 'viewer' = kind === 'parent' ? 'editor' : 'viewer';
    const keyVersion = kind === 'parent' ? list.parent_key_version : list.share_key_version;
    const now = new Date().toISOString();

    let effectiveRole: 'editor' | 'viewer' = requestedRole;
    withTransaction(this.db, () => {
      const existing = this.db
        .prepare(
          'SELECT id, role, source, revoked_at FROM list_access WHERE todo_list_id = ? AND user_id = ?',
        )
        .get(list.id, userId) as unknown as GrantRow | undefined;
      if (existing?.revoked_at) {
        throw new AppError(
          403,
          'ACCESS_REVOKED',
          'Владелец отключил ваш доступ к этому списку. Попросите владельца восстановить доступ',
        );
      }
      // Повторное подключение по Share Key не должно понижать уже выданные права редактора.
      if (existing && existing.role === 'editor' && requestedRole === 'viewer') {
        effectiveRole = 'editor';
        return;
      }
      if (existing) {
        this.db
          .prepare(
            'UPDATE list_access SET role = ?, source = ?, key_version = ?, updated_at = ? WHERE id = ?',
          )
          .run(requestedRole, kind, keyVersion, now, existing.id);
      } else {
        this.db
          .prepare(
            `INSERT INTO list_access (id, todo_list_id, user_id, role, source, key_version, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(generateId(), list.id, userId, requestedRole, kind, keyVersion, now, now);
      }
    });

    return { listId: list.id, title: list.title, role: effectiveRole };
  }
}
