import request from 'supertest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { AppInstance } from '../src/app.js';
import { hashSessionToken } from '../src/crypto.js';
import { MIGRATIONS } from '../src/db/index.js';
import type { InviteKind } from '../src/services/listService.js';
import type { TaskDto } from '../src/services/taskService.js';

const SECRET = 'integration-test-secret-that-is-long-enough-0123456789';
const PASSWORD = 'Password123';

let instance: AppInstance;

beforeEach(() => {
  instance = createApp({
    dbPath: ':memory:',
    appSecret: SECRET,
    nodeEnv: 'test',
    appUrl: 'http://localhost:5173',
  });
});

afterEach(() => {
  instance.close();
});

function rawAgent(): ReturnType<typeof request.agent> {
  return request.agent(instance.app);
}

type Agent = ReturnType<typeof rawAgent>;

async function register(email: string, password = PASSWORD): Promise<Agent> {
  const agent = rawAgent();
  const response = await agent.post('/api/auth/register').send({ email, password });
  expect(response.status).toBe(201);
  return agent;
}

async function createList(agent: Agent, title: string): Promise<string> {
  const response = await agent.post('/api/lists').send({ title });
  expect(response.status).toBe(201);
  return response.body.list.id as string;
}

async function createTask(
  agent: Agent,
  listId: string,
  body: Record<string, unknown>,
): Promise<TaskDto> {
  const response = await agent.post(`/api/lists/${listId}/tasks`).send(body);
  expect(response.status).toBe(201);
  return response.body.task as TaskDto;
}

interface InviteDto {
  id: string;
  kind: InviteKind;
  path: string;
  createdAt: string;
  createdByEmail: string;
  createdByMe: boolean;
}

async function createInvite(agent: Agent, listId: string, kind: InviteKind): Promise<InviteDto> {
  const response = await agent.post(`/api/lists/${listId}/invites`).send({ kind });
  expect(response.status).toBe(201);
  return response.body.invite as InviteDto;
}

function inviteToken(invite: InviteDto): string {
  return invite.path.replace('/invite/', '');
}

async function inviteList(agent: Agent, listId: string): Promise<InviteDto[]> {
  const response = await agent.get(`/api/lists/${listId}/invites`);
  expect(response.status).toBe(200);
  return response.body.invites as InviteDto[];
}

function cookieHeader(response: request.Response): string {
  const header = response.headers['set-cookie'];
  const list = Array.isArray(header) ? header : header ? [header] : [];
  return list.join('; ');
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('Аутентификация и сессии', () => {
  it('регистрирует пользователя, выдаёт httpOnly-cookie taski_session и хранит только хеш пароля', async () => {
    const agent = rawAgent();
    const response = await agent.post('/api/auth/register').send({
      email: '  Owner@Example.com ',
      password: PASSWORD,
    });
    expect(response.status).toBe(201);
    expect(response.body.user).toMatchObject({ email: 'owner@example.com' });
    expect(response.body.user).not.toHaveProperty('password');
    expect(response.body.user).not.toHaveProperty('passwordHash');
    const cookies = cookieHeader(response);
    expect(cookies).toContain('taski_session=');
    expect(cookies).toContain('HttpOnly');
    expect(cookies).toContain('SameSite=Lax');

    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('owner@example.com');

    const userRow = instance.db
      .prepare('SELECT password_hash FROM users WHERE email = ?')
      .get('owner@example.com') as unknown as { password_hash: string };
    expect(userRow.password_hash).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(userRow.password_hash).not.toContain(PASSWORD);

    const rawToken = /taski_session=([^;]+)/.exec(cookies)?.[1];
    expect(rawToken).toBeTruthy();
    const sessionRow = instance.db
      .prepare('SELECT token_hash FROM sessions LIMIT 1')
      .get() as unknown as { token_hash: string };
    expect(sessionRow.token_hash).toBe(hashSessionToken(rawToken!));
    expect(sessionRow.token_hash).not.toBe(rawToken);
  });

  it('принимает старую cookie taskey_session, чтобы активные сессии не потерялись', async () => {
    const response = await rawAgent().post('/api/auth/register').send({
      email: 'legacy-cookie@example.com',
      password: PASSWORD,
    });
    expect(response.status).toBe(201);
    const rawToken = /taski_session=([^;]+)/.exec(cookieHeader(response))?.[1];
    expect(rawToken).toBeTruthy();
    const legacy = rawAgent();
    const me = await legacy.get('/api/auth/me').set('Cookie', `taskey_session=${rawToken}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('legacy-cookie@example.com');
  });

  it('отклоняет дубликат email без учёта регистра и слабый пароль', async () => {
    await register('dup@example.com');
    const duplicate = await rawAgent()
      .post('/api/auth/register')
      .send({ email: 'DUP@example.com', password: PASSWORD });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('EMAIL_TAKEN');

    const weak = await rawAgent()
      .post('/api/auth/register')
      .send({ email: 'weak@example.com', password: '12345678' });
    expect(weak.status).toBe(422);
    expect(weak.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('выполняет вход, выход и защищает приватные маршруты без сессии', async () => {
    await register('login@example.com');
    const anonymous = rawAgent();
    expect((await anonymous.get('/api/auth/me')).status).toBe(401);
    expect((await anonymous.get('/api/lists')).status).toBe(401);
    expect((await anonymous.post('/api/lists')).status).toBe(401);

    const wrong = await anonymous
      .post('/api/auth/login')
      .send({ email: 'login@example.com', password: 'WrongPassword1' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');

    const agent = rawAgent();
    const login = await agent
      .post('/api/auth/login')
      .send({ email: 'LOGIN@example.com', password: PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.user.email).toBe('login@example.com');
    expect(cookieHeader(login)).toContain('taski_session=');
    expect((await agent.get('/api/auth/me')).status).toBe(200);

    const logout = await agent.post('/api/auth/logout');
    expect(logout.status).toBe(204);
    expect(cookieHeader(logout)).toMatch(/taski_session=;/);
    expect(cookieHeader(logout)).toMatch(/taskey_session=;/);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
    expect((await agent.get('/api/lists')).status).toBe(401);
  });

  it('сбрасывает пароль по одноразовому токену и завершает все сессии', async () => {
    const agent = await register('reset@example.com');
    const forgot = await rawAgent().post('/api/auth/forgot-password').send({ email: 'reset@example.com' });
    expect(forgot.status).toBe(200);
    expect(forgot.body.devResetPath).toMatch(/^\/reset-password\?token=/);
    const token = new URL(forgot.body.devResetPath, 'http://localhost').searchParams.get('token')!;

    const unknown = await rawAgent()
      .post('/api/auth/forgot-password')
      .send({ email: 'nobody@example.com' });
    expect(unknown.status).toBe(200);
    expect(unknown.body.devResetPath).toBeUndefined();

    const reset = await rawAgent()
      .post('/api/auth/reset-password')
      .send({ token, password: 'NewPassword456' });
    expect(reset.status).toBe(200);
    expect((await agent.get('/api/auth/me')).status).toBe(401);

    const replay = await rawAgent()
      .post('/api/auth/reset-password')
      .send({ token, password: 'AnotherPassword789' });
    expect(replay.status).toBe(400);
    expect(replay.body.error.code).toBe('INVALID_RESET_TOKEN');

    const oldLogin = await rawAgent()
      .post('/api/auth/login')
      .send({ email: 'reset@example.com', password: PASSWORD });
    expect(oldLogin.status).toBe(401);
    const newLogin = await rawAgent()
      .post('/api/auth/login')
      .send({ email: 'reset@example.com', password: 'NewPassword456' });
    expect(newLogin.status).toBe(200);
  });

  it('отклоняет изменяющий запрос с чужим Origin', async () => {
    const agent = await register('origin@example.com');
    const evil = await agent
      .post('/api/lists')
      .set('Origin', 'https://evil.example')
      .send({ title: 'Взлом' });
    expect(evil.status).toBe(403);
    expect(evil.body.error.code).toBe('ORIGIN_MISMATCH');
    const ok = await agent
      .post('/api/lists')
      .set('Origin', 'http://localhost:5173')
      .send({ title: 'Нормальный список' });
    expect(ok.status).toBe(201);
  });
});

describe('Todo Lists: CRUD, порядок и изоляция владельцев', () => {
  it('создаёт несколько списков, переименовывает, сохраняет порядок и удаляет', async () => {
    const agent = await register('lists@example.com');
    expect((await agent.post('/api/lists').send({ title: '   ' })).status).toBe(422);
    const first = await createList(agent, 'Работа');
    const second = await createList(agent, 'Дом');
    const third = await createList(agent, 'Учёба');

    let lists = await agent.get('/api/lists');
    expect(lists.status).toBe(200);
    expect(lists.body.owned.map((list: { title: string }) => list.title)).toEqual(['Работа', 'Дом', 'Учёба']);
    expect(lists.body.owned.map((list: { position: number }) => list.position)).toEqual([0, 1, 2]);
    expect(lists.body.owned[0]).toMatchObject({ totalTasks: 0, doneTasks: 0, todoTasks: 0, role: 'owner' });

    const reordered = await agent.put('/api/lists/reorder').send({ listIds: [third, first, second] });
    expect(reordered.status).toBe(200);
    expect(reordered.body.owned.map((list: { id: string }) => list.id)).toEqual([third, first, second]);
    expect((await agent.put('/api/lists/reorder').send({ listIds: [first] })).status).toBe(409);
    expect((await agent.put('/api/lists/reorder').send({ listIds: [third, third, second] })).status).toBe(409);

    const renamed = await agent.patch(`/api/lists/${first}`).send({ title: 'Работа и проекты' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.list.title).toBe('Работа и проекты');
    expect((await agent.patch(`/api/lists/${first}`).send({ title: '' })).status).toBe(422);

    await agent.post('/api/auth/logout');
    const login = await agent.post('/api/auth/login').send({ email: 'lists@example.com', password: PASSWORD });
    expect(login.status).toBe(200);
    lists = await agent.get('/api/lists');
    expect(lists.body.owned.map((list: { id: string }) => list.id)).toEqual([third, first, second]);

    expect((await agent.delete(`/api/lists/${second}`)).status).toBe(204);
    lists = await agent.get('/api/lists');
    expect(lists.body.owned.map((list: { id: string }) => list.id)).toEqual([third, first]);
    expect((await agent.get(`/api/lists/${second}`)).status).toBe(404);
  });

  it('не раскрывает и не изменяет чужие списки', async () => {
    const owner = await register('owner@example.com');
    const stranger = await register('stranger@example.com');
    const listId = await createList(owner, 'Личное');
    await createTask(owner, listId, { title: 'Секретная задача' });

    expect((await stranger.get(`/api/lists/${listId}`)).status).toBe(404);
    expect((await stranger.get(`/api/lists/${listId}/meta`)).status).toBe(404);
    expect((await stranger.get(`/api/lists/${listId}/invites`)).status).toBe(404);
    expect((await stranger.post(`/api/lists/${listId}/invites`).send({ kind: 'guest' })).status).toBe(404);
    expect((await stranger.patch(`/api/lists/${listId}`).send({ title: 'Чужое' })).status).toBe(404);
    expect((await stranger.delete(`/api/lists/${listId}`)).status).toBe(404);
    expect((await stranger.post(`/api/lists/${listId}/tasks`).send({ title: 'Взлом' })).status).toBe(404);
    expect((await stranger.get('/api/lists')).body).toEqual({ owned: [], shared: [] });

    const ownerLists = await owner.get('/api/lists');
    expect(ownerLists.body.owned).toHaveLength(1);
    expect(ownerLists.body.shared).toEqual([]);
    expect(ownerLists.body.owned[0].title).toBe('Личное');
  });
});

describe('Задачи: CRUD и статусы', () => {
  it('создаёт, редактирует, переключает статус и удаляет задачу, сохраняя все поля', async () => {
    const agent = await register('tasks@example.com');
    const listId = await createList(agent, 'Мои задачи');
    const created = await createTask(agent, listId, {
      title: '  Подготовить релиз  ',
      description: '  Собрать сборку и проверить миграции  ',
      dueDate: '2027-02-15',
    });
    expect(created).toMatchObject({
      listId,
      title: 'Подготовить релиз',
      description: 'Собрать сборку и проверить миграции',
      status: 'TODO',
      dueDate: '2027-02-15',
      completedAt: null,
    });
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(Number.isNaN(Date.parse(created.createdAt))).toBe(false);
    expect(created.updatedAt).toBe(created.createdAt);

    expect((await agent.post(`/api/lists/${listId}/tasks`).send({ title: '' })).status).toBe(422);
    expect((await agent.post(`/api/lists/${listId}/tasks`).send({ title: 'X', dueDate: '2026-02-31' })).status).toBe(422);
    expect((await agent.post(`/api/lists/${listId}/tasks`).send({ title: 'X', status: 'DONE' })).status).toBe(422);

    await delay(10);
    const edited = await agent
      .patch(`/api/lists/${listId}/tasks/${created.id}`)
      .send({ title: 'Релиз готов', description: '  Обновлённое описание ', dueDate: '2027-03-01' });
    expect(edited.status).toBe(200);
    expect(edited.body.task).toMatchObject({
      title: 'Релиз готов',
      description: 'Обновлённое описание',
      dueDate: '2027-03-01',
      status: 'TODO',
    });
    expect(edited.body.task.updatedAt > created.updatedAt).toBe(true);

    const done = await agent.patch(`/api/lists/${listId}/tasks/${created.id}`).send({ status: 'DONE' });
    expect(done.status).toBe(200);
    expect(done.body.task.status).toBe('DONE');
    expect(done.body.task.completedAt).toBeTruthy();
    const completedAt = done.body.task.completedAt;

    const renamedDone = await agent
      .patch(`/api/lists/${listId}/tasks/${created.id}`)
      .send({ title: 'Релиз готов и проверен' });
    expect(renamedDone.body.task.completedAt).toBe(completedAt);

    const reopened = await agent.patch(`/api/lists/${listId}/tasks/${created.id}`).send({ status: 'TODO' });
    expect(reopened.body.task.status).toBe('TODO');
    expect(reopened.body.task.completedAt).toBeNull();

    const cleared = await agent
      .patch(`/api/lists/${listId}/tasks/${created.id}`)
      .send({ description: null, dueDate: null });
    expect(cleared.body.task.description).toBeNull();
    expect(cleared.body.task.dueDate).toBeNull();
    expect((await agent.patch(`/api/lists/${listId}/tasks/${created.id}`).send({})).status).toBe(422);

    const list = await agent.get(`/api/lists/${listId}`);
    expect(list.body.stats).toEqual({ total: 1, done: 0, todo: 1 });
    expect(list.body.tasks).toHaveLength(1);

    expect((await agent.delete(`/api/lists/${listId}/tasks/${created.id}`)).status).toBe(204);
    expect((await agent.delete(`/api/lists/${listId}/tasks/${created.id}`)).status).toBe(404);
    const empty = await agent.get(`/api/lists/${listId}`);
    expect(empty.body.tasks).toEqual([]);
    expect(empty.body.stats).toEqual({ total: 0, done: 0, todo: 0 });
  });

  it('не позволяет изменить задачу через другой список и обновляет дату изменения списка', async () => {
    const agent = await register('isolation@example.com');
    const first = await createList(agent, 'Первый');
    const second = await createList(agent, 'Второй');
    const before = await agent.get('/api/lists');
    const firstBefore = before.body.owned.find((list: { id: string }) => list.id === first);
    await delay(10);
    const task = await createTask(agent, first, { title: 'Только в первом' });
    const secondTask = await createTask(agent, second, { title: 'Только во втором' });

    await delay(10);
    expect((await agent.patch(`/api/lists/${second}/tasks/${task.id}`).send({ title: 'Подмена' })).status).toBe(404);
    expect((await agent.patch(`/api/lists/${first}/tasks/${secondTask.id}`).send({ status: 'DONE' })).status).toBe(404);
    expect((await agent.delete(`/api/lists/${second}/tasks/${task.id}`)).status).toBe(404);

    const firstTasks = await agent.get(`/api/lists/${first}`);
    expect(firstTasks.body.tasks[0].title).toBe('Только в первом');
    const afterCreate = await agent.get('/api/lists');
    const firstAfter = afterCreate.body.owned.find((list: { id: string }) => list.id === first);
    expect(firstAfter.updatedAt > firstBefore.updatedAt).toBe(true);
    expect(firstAfter.totalTasks).toBe(1);
    expect(firstAfter.todoTasks).toBe(1);
  });
});

describe('Фильтрация и сортировка', () => {
  async function seed(agent: Agent): Promise<string> {
    const id = await createList(agent, 'Фильтры');
    const a = await createTask(agent, id, { title: 'Написать отчёт', dueDate: '2026-02-10' });
    const b = await createTask(agent, id, { title: 'Купить молоко' });
    const c = await createTask(agent, id, { title: 'Сделать презентацию', dueDate: '2026-02-15' });
    const d = await createTask(agent, id, { title: 'Проверить почту', dueDate: '2026-03-01' });
    const e = await createTask(agent, id, { title: 'Йога утром', dueDate: '2026-02-10' });
    await agent.patch(`/api/lists/${id}/tasks/${d.id}`).send({ status: 'DONE' });

    const setTimes = instance.db.prepare('UPDATE tasks SET created_at = ?, updated_at = ? WHERE id = ?');
    // created: A < B < C < D < E; updated: E < D < A < B < C
    setTimes.run('2027-01-01T10:00:00.000Z', '2027-01-05T10:00:00.000Z', a.id);
    setTimes.run('2027-01-01T11:00:00.000Z', '2027-01-06T10:00:00.000Z', b.id);
    setTimes.run('2027-01-01T12:00:00.000Z', '2027-01-07T10:00:00.000Z', c.id);
    setTimes.run('2027-01-01T13:00:00.000Z', '2027-01-02T10:00:00.000Z', d.id);
    setTimes.run('2027-01-01T14:00:00.000Z', '2027-01-01T10:00:00.000Z', e.id);
    return id;
  }

  function titles(response: request.Response): string[] {
    return response.body.tasks.map((task: TaskDto) => task.title);
  }

  it('применяет поиск, статус и все варианты фильтра по дате совместно', async () => {
    const agent = await register('filter@example.com');
    const id = await seed(agent);
    const get = (query = '') => agent.get(`/api/lists/${id}${query}`);

    expect(titles(await get('?q=ОТЧЁТ'))).toEqual(['Написать отчёт']);
    expect(titles(await get('?q=отчёт'))).toEqual(['Написать отчёт']);
    const todo = await get('?status=TODO');
    expect(todo.body.tasks).toHaveLength(4);
    expect(titles(todo)).toEqual(
      expect.arrayContaining(['Написать отчёт', 'Купить молоко', 'Сделать презентацию', 'Йога утром']),
    );
    expect(titles(await get('?status=DONE'))).toEqual(['Проверить почту']);

    expect(new Set(titles(await get('?dueFrom=2026-02-10&dueTo=2026-02-15')))).toEqual(
      new Set(['Написать отчёт', 'Сделать презентацию', 'Йога утром']),
    );
    expect(new Set(titles(await get('?dueFrom=2026-02-10&dueTo=2026-02-10')))).toEqual(
      new Set(['Написать отчёт', 'Йога утром']),
    );
    expect(new Set(titles(await get('?dueFrom=2026-02-15')))).toEqual(
      new Set(['Сделать презентацию', 'Проверить почту']),
    );
    expect(new Set(titles(await get('?dueTo=2026-02-10')))).toEqual(
      new Set(['Написать отчёт', 'Йога утром']),
    );
    expect(titles(await get('?noDue=true'))).toEqual(['Купить молоко']);

    const combined = await get('?status=TODO&dueFrom=2026-02-10&dueTo=2026-02-15&q=т');
    expect(new Set(titles(combined))).toEqual(new Set(['Написать отчёт', 'Сделать презентацию', 'Йога утром']));
    expect(titles(await get('?status=TODO&dueFrom=2026-02-11&dueTo=2026-02-28'))).toEqual(['Сделать презентацию']);
    expect(combined.body.stats).toEqual({ total: 5, done: 1, todo: 4 });
    expect(titles(await get('?status=TODO&q=нет-такого-текста'))).toEqual([]);
  });

  it('сортирует по названию, сроку, статусу, созданию и изменению в обе стороны', async () => {
    const agent = await register('sort@example.com');
    const id = await seed(agent);
    const get = (query: string) => agent.get(`/api/lists/${id}${query}`);

    expect(titles(await get('?sort=title&order=asc'))).toEqual([
      'Йога утром', 'Купить молоко', 'Написать отчёт', 'Проверить почту', 'Сделать презентацию',
    ]);
    expect(titles(await get('?sort=title&order=desc'))).toEqual([
      'Сделать презентацию', 'Проверить почту', 'Написать отчёт', 'Купить молоко', 'Йога утром',
    ]);
    expect(titles(await get('?sort=createdAt&order=asc'))).toEqual([
      'Написать отчёт', 'Купить молоко', 'Сделать презентацию', 'Проверить почту', 'Йога утром',
    ]);
    expect(titles(await get('?sort=updatedAt&order=asc'))).toEqual([
      'Йога утром', 'Проверить почту', 'Написать отчёт', 'Купить молоко', 'Сделать презентацию',
    ]);
    expect(titles(await get('?sort=dueDate&order=asc'))).toEqual([
      'Написать отчёт', 'Йога утром', 'Сделать презентацию', 'Проверить почту', 'Купить молоко',
    ]);
    expect(titles(await get('?sort=dueDate&order=desc'))).toEqual([
      'Проверить почту', 'Сделать презентацию', 'Написать отчёт', 'Йога утром', 'Купить молоко',
    ]);
    const statusAsc = titles(await get('?sort=status&order=asc'));
    expect(statusAsc[statusAsc.length - 1]).toBe('Проверить почту');
    expect(titles(await get('?sort=status&order=desc'))[0]).toBe('Проверить почту');
  });

  it('возвращает 422 для некорректных параметров фильтрации и сортировки', async () => {
    const agent = await register('badfilter@example.com');
    const id = await createList(agent, 'Ошибки');
    for (const query of [
      '?status=IN_PROGRESS', '?sort=priority', '?order=up', '?dueFrom=2026-02-31',
      '?dueFrom=2026-03-10&dueTo=2026-03-01', '?noDue=true&dueFrom=2026-01-01', '?noDue=yes',
    ]) {
      const response = await agent.get(`/api/lists/${id}${query}`);
      expect(response.status, query).toBe(422);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
  });
});

describe('Ручной порядок задач', () => {
  function taskTitles(response: request.Response): string[] {
    return response.body.tasks.map((task: TaskDto) => task.title);
  }

  it('сохраняет ручной порядок, добавляет новые задачи в конец и поддерживает частичную перестановку', async () => {
    const agent = await register('manual-order@example.com');
    const listId = await createList(agent, 'Ручной порядок');
    const first = await createTask(agent, listId, { title: 'Первая' });
    const second = await createTask(agent, listId, { title: 'Вторая' });
    const third = await createTask(agent, listId, { title: 'Третья' });

    expect([first.position, second.position, third.position]).toEqual([0, 1, 2]);
    expect(taskTitles(await agent.get(`/api/lists/${listId}`))).toEqual(['Первая', 'Вторая', 'Третья']);

    expect((await agent.put(`/api/lists/${listId}/tasks/reorder`).send({
      taskIds: [third.id, first.id, second.id],
    })).status).toBe(204);
    let list = await agent.get(`/api/lists/${listId}`);
    expect(taskTitles(list)).toEqual(['Третья', 'Первая', 'Вторая']);
    expect(list.body.tasks.map((task: TaskDto) => task.position)).toEqual([0, 1, 2]);

    const fourth = await createTask(agent, listId, { title: 'Четвёртая' });
    expect(fourth.position).toBe(3);
    expect(taskTitles(await agent.get(`/api/lists/${listId}`))).toEqual([
      'Третья', 'Первая', 'Вторая', 'Четвёртая',
    ]);

    expect((await agent.put(`/api/lists/${listId}/tasks/reorder`).send({
      taskIds: [fourth.id, first.id],
    })).status).toBe(204);
    list = await agent.get(`/api/lists/${listId}`);
    expect(taskTitles(list)).toEqual(['Третья', 'Четвёртая', 'Вторая', 'Первая']);
    expect(list.body.tasks.map((task: TaskDto) => task.position)).toEqual([0, 1, 2, 3]);

    expect(taskTitles(await agent.get(`/api/lists/${listId}?sort=title&order=asc`))).toEqual([
      'Вторая', 'Первая', 'Третья', 'Четвёртая',
    ]);
    expect(taskTitles(await agent.get(`/api/lists/${listId}?sort=manual`))).toEqual([
      'Третья', 'Четвёртая', 'Вторая', 'Первая',
    ]);

    await agent.patch(`/api/lists/${listId}/tasks/${second.id}`).send({ status: 'DONE' });
    expect(taskTitles(await agent.get(`/api/lists/${listId}?status=TODO&sort=manual`))).toEqual([
      'Третья', 'Четвёртая', 'Первая',
    ]);
    expect(taskTitles(await agent.get(`/api/lists/${listId}`))).toEqual([
      'Третья', 'Четвёртая', 'Вторая', 'Первая',
    ]);

    await agent.post('/api/auth/logout');
    await agent.post('/api/auth/login').send({ email: 'manual-order@example.com', password: PASSWORD });
    expect(taskTitles(await agent.get(`/api/lists/${listId}`))).toEqual([
      'Третья', 'Четвёртая', 'Вторая', 'Первая',
    ]);
  });

  it('разрешает перестановку владельцу и родителю, но не гостю по ссылке и не постороннему', async () => {
    const owner = await register('order-owner@example.com');
    const parentUser = await register('order-parent@example.com');
    const stranger = await register('order-stranger@example.com');
    const listId = await createList(owner, 'Права на порядок');
    const otherListId = await createList(owner, 'Другой список');
    const first = await createTask(owner, listId, { title: 'Первая' });
    const second = await createTask(owner, listId, { title: 'Вторая' });
    const foreign = await createTask(owner, otherListId, { title: 'Чужая задача' });

    const parentLink = await createInvite(owner, listId, 'parent');
    expect((await parentUser.post(`/api/invites/${inviteToken(parentLink)}/accept`)).status).toBe(200);

    expect((await stranger.put(`/api/lists/${listId}/tasks/reorder`).send({
      taskIds: [second.id, first.id],
    })).status).toBe(404);
    expect((await rawAgent().put(`/api/lists/${listId}/tasks/reorder`).send({
      taskIds: [second.id, first.id],
    })).status).toBe(401);

    expect((await parentUser.put(`/api/lists/${listId}/tasks/reorder`).send({
      taskIds: [second.id, first.id],
    })).status).toBe(204);
    expect(taskTitles(await owner.get(`/api/lists/${listId}`))).toEqual(['Вторая', 'Первая']);
    expect(taskTitles(await parentUser.get(`/api/lists/${listId}`))).toEqual(['Вторая', 'Первая']);

    const invalidPayloads: Array<{ body: unknown; code: string }> = [
      { body: { taskIds: [first.id, first.id] }, code: 'INVALID_TASK_ORDER' },
      { body: { taskIds: [first.id, foreign.id] }, code: 'INVALID_TASK_ORDER' },
      { body: { taskIds: ['00000000-0000-4000-8000-000000000000'] }, code: 'INVALID_TASK_ORDER' },
      { body: { taskIds: [] }, code: 'VALIDATION_ERROR' },
      { body: { taskIds: [first.id], extra: true }, code: 'VALIDATION_ERROR' },
      { body: { taskIds: 'not-an-array' }, code: 'VALIDATION_ERROR' },
      { body: {}, code: 'VALIDATION_ERROR' },
    ];
    for (const { body, code } of invalidPayloads) {
      const response = await owner.put(`/api/lists/${listId}/tasks/reorder`).send(body as object);
      expect(response.status, JSON.stringify(body)).toBe(422);
      expect(response.body.error.code).toBe(code);
    }
    expect(taskTitles(await owner.get(`/api/lists/${listId}`))).toEqual(['Вторая', 'Первая']);
    expect(taskTitles(await owner.get(`/api/lists/${otherListId}`))).toEqual(['Чужая задача']);
  });
});

describe('Миграция существующей базы', () => {
  it('сохраняет аккаунты, списки и задачи, переносит редакторов в list_members и удаляет list_access', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'taski-migration-test-'));
    const dbPath = join(dir, 'legacy.db');
    let migrated: AppInstance | null = null;
    try {
      const legacy = new DatabaseSync(dbPath);
      legacy.exec('PRAGMA foreign_keys = ON;');
      legacy.exec(`
        CREATE TABLE schema_migrations (
          version INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          applied_at TEXT NOT NULL
        );
      `);
      const appliedAt = '2027-01-01T00:00:00.000Z';
      for (const migration of MIGRATIONS.filter((item) => item.version <= 3)) {
        legacy.exec(migration.sql);
        legacy
          .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
          .run(migration.version, migration.name, appliedAt);
      }

      const ownerId = '11111111-1111-4111-8111-111111111111';
      const editorId = '22222222-2222-4222-8222-222222222222';
      const viewerId = '33333333-3333-4333-8333-333333333333';
      const listId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      const taskId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      const insertUser = legacy.prepare(
        'INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)',
      );
      insertUser.run(ownerId, 'legacy-owner@example.com', 'scrypt$legacy-owner', appliedAt);
      insertUser.run(editorId, 'legacy-editor@example.com', 'scrypt$legacy-editor', appliedAt);
      insertUser.run(viewerId, 'legacy-viewer@example.com', 'scrypt$legacy-viewer', appliedAt);
      legacy
        .prepare(
          `INSERT INTO todo_lists (
             id, owner_id, title, parent_key_hash, share_key_hash, parent_key_enc, share_key_enc,
             position, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        )
        .run(
          listId,
          ownerId,
          'Старый список',
          'legacy-parent-hash',
          'legacy-share-hash',
          'legacy-parent-enc',
          'legacy-share-enc',
          appliedAt,
          appliedAt,
        );
      legacy
        .prepare(
          `INSERT INTO tasks (
             id, todo_list_id, title, description, status, due_date, completed_at,
             created_at, updated_at, position
           ) VALUES (?, ?, ?, ?, 'DONE', ?, ?, ?, ?, 0)`,
        )
        .run(
          taskId,
          listId,
          'Старая задача',
          'Описание сохранится',
          '2027-01-10',
          '2027-01-02T00:00:00.000Z',
          appliedAt,
          appliedAt,
        );
      const insertAccess = legacy.prepare(
        `INSERT INTO list_access (
           id, todo_list_id, user_id, role, source, key_version, created_at, updated_at, revoked_at
         ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, NULL)`,
      );
      insertAccess.run('legacy-access-editor', listId, editorId, 'editor', 'parent', appliedAt, appliedAt);
      insertAccess.run('legacy-access-viewer', listId, viewerId, 'viewer', 'share', appliedAt, appliedAt);
      legacy.close();

      migrated = createApp({
        dbPath,
        appSecret: SECRET,
        nodeEnv: 'test',
        appUrl: 'http://localhost:5173',
        staticDir: null,
      });
      expect(migrated.db.prepare('SELECT COUNT(*) AS n FROM users').get()).toEqual({ n: 3 });
      expect(migrated.db.prepare('SELECT COUNT(*) AS n FROM todo_lists').get()).toEqual({ n: 1 });
      expect(migrated.db.prepare('SELECT COUNT(*) AS n FROM tasks').get()).toEqual({ n: 1 });
      expect(migrated.db.prepare("SELECT title FROM todo_lists WHERE id = ?").get(listId)).toEqual({
        title: 'Старый список',
      });
      expect(
        migrated.db.prepare('SELECT title, description, status, due_date, completed_at FROM tasks WHERE id = ?').get(taskId),
      ).toEqual({
        title: 'Старая задача',
        description: 'Описание сохранится',
        status: 'DONE',
        due_date: '2027-01-10',
        completed_at: '2027-01-02T00:00:00.000Z',
      });

      const members = migrated.db
        .prepare('SELECT todo_list_id, user_id, role, source_link_id, revoked_at FROM list_members')
        .all();
      expect(members).toEqual([
        {
          todo_list_id: listId,
          user_id: editorId,
          role: 'parent',
          source_link_id: null,
          revoked_at: null,
        },
      ]);
      const accessTable = migrated.db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'list_access'")
        .get();
      expect(accessTable).toBeUndefined();
      expect(
        migrated.db.prepare('SELECT version FROM schema_migrations WHERE version = 4').get(),
      ).toEqual({ version: 4 });

      const newOwner = request.agent(migrated.app);
      const registration = await newOwner
        .post('/api/auth/register')
        .send({ email: 'after-migration@example.com', password: PASSWORD });
      expect(registration.status).toBe(201);
      const created = await newOwner.post('/api/lists').send({ title: 'Список после миграции' });
      expect(created.status).toBe(201);
      expect(created.body.list.title).toBe('Список после миграции');
    } finally {
      if (migrated) migrated.close();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Ссылки-приглашения', () => {
  it('создаёт гостевую и родительскую ссылки, хранит только HMAC-хеш и AES-шифртекст', async () => {
    const owner = await register('links-owner@example.com');
    const listId = await createList(owner, 'Ссылки');
    const guest = await createInvite(owner, listId, 'guest');
    const parent = await createInvite(owner, listId, 'parent');

    for (const invite of [guest, parent]) {
      expect(invite.path).toMatch(/^\/invite\/[A-Za-z0-9_-]{43}$/);
      expect(invite.createdByMe).toBe(true);
      expect(invite.createdByEmail).toBe('links-owner@example.com');
    }
    expect(inviteToken(guest)).not.toBe(inviteToken(parent));
    expect(guest.kind).toBe('guest');
    expect(parent.kind).toBe('parent');
    expect(await inviteList(owner, listId)).toHaveLength(2);

    const rows = instance.db.prepare('SELECT * FROM invite_links').all() as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(2);
    const guestToken = inviteToken(guest);
    const parentToken = inviteToken(parent);
    const dump = JSON.stringify(rows);
    expect(dump).not.toContain(guestToken);
    expect(dump).not.toContain(parentToken);
    for (const row of rows) {
      expect(typeof row.token_hash).toBe('string');
      expect(row.token_hash).not.toBe(guestToken);
      expect(row.token_hash).not.toBe(parentToken);
      expect(String(row.token_enc)).not.toContain(guestToken);
      expect(String(row.token_enc)).not.toContain(parentToken);
    }

    const anotherList = await createList(owner, 'Другие ссылки');
    expect(inviteToken(await createInvite(owner, anotherList, 'guest'))).not.toBe(guestToken);
    expect((await owner.post(`/api/lists/${listId}/invites`).send({ kind: 'viewer' })).status).toBe(422);
    expect((await owner.post(`/api/lists/${listId}/invites`).send({ kind: 'guest', extra: true })).status).toBe(422);
  });

  it('гостевая ссылка открывает доску без авторизации, но не даёт входа в приватный список', async () => {
    const owner = await register('guest-owner@example.com');
    const stranger = await register('guest-stranger@example.com');
    const listId = await createList(owner, 'Гостевая доска');
    await createTask(owner, listId, { title: 'Написать отчёт', dueDate: '2027-02-10' });
    await createTask(owner, listId, { title: 'Купить молоко' });
    const invite = await createInvite(owner, listId, 'guest');
    const token = inviteToken(invite);

    const anonymous = rawAgent();
    const board = await anonymous.get(`/api/invites/${token}`);
    expect(board.status).toBe(200);
    expect(board.body.kind).toBe('guest');
    expect(board.body.list).toMatchObject({ id: listId, title: 'Гостевая доска' });
    expect(board.body.list).not.toHaveProperty('ownerId');
    expect(board.body.list).not.toHaveProperty('role');
    expect(board.body.stats).toEqual({ total: 2, done: 0, todo: 2 });
    expect(board.body.tasks.map((task: TaskDto) => task.title)).toEqual(['Написать отчёт', 'Купить молоко']);

    const filtered = await anonymous.get(`/api/invites/${token}?status=TODO&sort=title&order=desc&q=молоко`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.tasks.map((task: TaskDto) => task.title)).toEqual(['Купить молоко']);
    expect(filtered.body.stats).toEqual({ total: 2, done: 0, todo: 2 });
    expect((await anonymous.get(`/api/invites/${token}?sort=priority`)).status).toBe(422);

    expect((await anonymous.post(`/api/lists/${listId}/tasks`).send({ title: 'Нельзя' })).status).toBe(401);
    expect((await anonymous.post(`/api/invites/${token}/accept`)).status).toBe(401);
    expect((await stranger.post(`/api/invites/${token}/accept`)).status).toBe(400);
    expect((await stranger.get(`/api/lists/${listId}`)).status).toBe(404);
    expect((await stranger.get('/api/lists')).body.shared).toEqual([]);
    const stillPublic = await stranger.get(`/api/invites/${token}`);
    expect(stillPublic.status).toBe(200);
    expect(stillPublic.body.kind).toBe('guest');
  });

  it('ссылка родителя до входа раскрывает только название, а после входа даёт права родителя', async () => {
    const owner = await register('parent-owner@example.com');
    const parentUser = await register('parent-user@example.com');
    const listId = await createList(owner, 'Совместный список');
    const invite = await createInvite(owner, listId, 'parent');
    const token = inviteToken(invite);
    await createTask(owner, listId, { title: 'Секретная задача' });

    const anonymous = rawAgent();
    const preview = await anonymous.get(`/api/invites/${token}`);
    expect(preview.status).toBe(200);
    expect(preview.body).toEqual({ kind: 'parent', list: { title: 'Совместный список' } });
    expect(JSON.stringify(preview.body)).not.toContain('Секретная задача');
    expect((await anonymous.post(`/api/invites/${token}/accept`)).status).toBe(401);

    const ownerAccept = await owner.post(`/api/invites/${token}/accept`);
    expect(ownerAccept.status).toBe(200);
    expect(ownerAccept.body).toMatchObject({ listId, title: 'Совместный список', role: 'owner' });

    const accepted = await parentUser.post(`/api/invites/${token}/accept`);
    expect(accepted.status).toBe(200);
    expect(accepted.body).toEqual({ listId, title: 'Совместный список', role: 'parent' });
    const again = await parentUser.post(`/api/invites/${token}/accept`);
    expect(again.status).toBe(200);
    expect(again.body.role).toBe('parent');

    const shared = await parentUser.get('/api/lists');
    expect(shared.body.owned).toEqual([]);
    expect(shared.body.shared).toHaveLength(1);
    expect(shared.body.shared[0]).toMatchObject({ id: listId, role: 'parent', isOwner: false });
    const meta = await parentUser.get(`/api/lists/${listId}/meta`);
    expect(meta.body.list).toMatchObject({ id: listId, role: 'parent', isOwner: false });
    const board = await parentUser.get(`/api/lists/${listId}`);
    expect(board.status).toBe(200);
    expect(board.body.list.role).toBe('parent');
    expect(board.body.tasks).toHaveLength(1);
  });

  it('гостевая ссылка не принимается как родительская, а неизвестные ссылки возвращают 404', async () => {
    const owner = await register('invalid-owner@example.com');
    const listId = await createList(owner, 'Проверка ссылок');
    const guestInvite = await createInvite(owner, listId, 'guest');
    const guestAccept = await owner.post(`/api/invites/${inviteToken(guestInvite)}/accept`);
    expect(guestAccept.status).toBe(400);
    expect(guestAccept.body.error.code).toBe('NOT_PARENT_INVITE');

    const unknown = `A${'B'.repeat(42)}`;
    expect((await rawAgent().get(`/api/invites/${unknown}`)).status).toBe(404);
    expect((await owner.get(`/api/invites/${unknown}`)).status).toBe(404);
    expect((await owner.post(`/api/invites/${unknown}/accept`)).status).toBe(404);
    expect((await owner.get('/api/invites/not-a-token')).status).toBe(404);
    const invalid = await owner.post(`/api/invites/${unknown}/accept`);
    expect(invalid.body.error.code).toBe('INVALID_INVITE');
  });

  it('родитель ищет и создаёт только гостевые ссылки, но не управляет списком и чужими ссылками', async () => {
    const owner = await register('rights-owner@example.com');
    const parentUser = await register('rights-parent@example.com');
    const listId = await createList(owner, 'Права родителя');
    const parentInvite = await createInvite(owner, listId, 'parent');
    await parentUser.post(`/api/invites/${inviteToken(parentInvite)}/accept`);

    expect(await inviteList(parentUser, listId)).toEqual([]);
    expect((await owner.post(`/api/lists/${listId}/invites`).send({ kind: 'guest' })).status).toBe(201);
    const ownerGuest = (await inviteList(owner, listId)).find((invite) => invite.kind === 'guest')!;
    expect(await inviteList(parentUser, listId)).toEqual([]);

    const ownGuest = await createInvite(parentUser, listId, 'guest');
    expect(ownGuest.createdByMe).toBe(true);
    expect(ownGuest.createdByEmail).toBe('rights-parent@example.com');
    expect(ownGuest.kind).toBe('guest');
    const parentView = await inviteList(parentUser, listId);
    expect(parentView.map((invite) => invite.id)).toEqual([ownGuest.id]);
    const ownerView = await inviteList(owner, listId);
    expect(ownerView.map((invite) => invite.id)).toEqual(expect.arrayContaining([parentInvite.id, ownerGuest.id, ownGuest.id]));

    const parentAttempt = await parentUser.post(`/api/lists/${listId}/invites`).send({ kind: 'parent' });
    expect(parentAttempt.status).toBe(403);
    expect(parentAttempt.body.error.code).toBe('FORBIDDEN');
    expect((await parentUser.delete(`/api/lists/${listId}/invites/${ownerGuest.id}`)).status).toBe(404);
    expect((await parentUser.delete(`/api/lists/${listId}/invites/${parentInvite.id}`)).status).toBe(404);
    expect((await parentUser.delete(`/api/lists/${listId}/invites/${ownGuest.id}`)).status).toBe(200);
    expect(await inviteList(parentUser, listId)).toEqual([]);

    expect((await parentUser.patch(`/api/lists/${listId}`).send({ title: 'Нельзя' })).status).toBe(403);
    expect((await parentUser.delete(`/api/lists/${listId}`)).status).toBe(403);
    expect((await parentUser.get(`/api/lists/${listId}/connections`)).status).toBe(403);
    const stranger = await register('rights-stranger@example.com');
    expect((await stranger.get(`/api/lists/${listId}/connections`)).status).toBe(404);

    expect((await parentUser.post(`/api/lists/${listId}/tasks`).send({ title: 'Новая задача' })).status).toBe(201);
    const created = await owner.get(`/api/lists/${listId}?q=Новая`);
    expect(created.body.tasks).toHaveLength(1);
    const taskId = created.body.tasks[0].id;
    expect((await parentUser.patch(`/api/lists/${listId}/tasks/${taskId}`).send({ status: 'DONE' })).status).toBe(200);

    expect((await owner.delete(`/api/lists/${listId}/invites/${ownGuest.id}`)).status).toBe(404);
    const ownerDeletesParentGuest = await owner.delete(`/api/lists/${listId}/invites/${ownerGuest.id}`);
    expect(ownerDeletesParentGuest.status).toBe(200);
    expect(ownerDeletesParentGuest.body.invites.map((invite: InviteDto) => invite.id)).not.toContain(ownerGuest.id);
  });

  it('отключение родителя блокирует повторное принятие ссылки, а восстановление возвращает доступ', async () => {
    const owner = await register('connections-owner@example.com');
    const parentUser = await register('connections-parent@example.com');
    const listId = await createList(owner, 'Подключения');
    const invite = await createInvite(owner, listId, 'parent');
    const token = inviteToken(invite);
    const accepted = await parentUser.post(`/api/invites/${token}/accept`);
    expect(accepted.status).toBe(200);

    let connections = await owner.get(`/api/lists/${listId}/connections`);
    expect(connections.status).toBe(200);
    expect(connections.body.connections.active).toHaveLength(1);
    expect(connections.body.connections.revoked).toEqual([]);
    expect(connections.body.connections.active[0]).toMatchObject({
      email: 'connections-parent@example.com',
      role: 'parent',
      linkId: invite.id,
      revokedAt: null,
    });
    expect(JSON.stringify(connections.body)).not.toContain(token);
    expect(JSON.stringify(connections.body)).not.toContain(invite.path);

    expect((await parentUser.get('/api/auth/me')).body.user.id).toBe(connections.body.connections.active[0].userId);
    expect((await owner.delete(`/api/lists/${listId}/connections/${connections.body.connections.active[0].userId}`)).status).toBe(200);
    connections = await owner.get(`/api/lists/${listId}/connections`);
    expect(connections.body.connections.active).toEqual([]);
    expect(connections.body.connections.revoked).toHaveLength(1);
    expect(connections.body.connections.revoked[0].revokedAt).toBeTruthy();
    expect((await parentUser.get(`/api/lists/${listId}`)).status).toBe(404);
    const blocked = await parentUser.post(`/api/invites/${token}/accept`);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('ACCESS_REVOKED');

    const restored = await owner.post(`/api/lists/${listId}/connections/${connections.body.connections.revoked[0].userId}/restore`);
    expect(restored.status).toBe(200);
    expect(restored.body.connections.active).toHaveLength(1);
    expect(restored.body.connections.revoked).toEqual([]);
    expect((await parentUser.get(`/api/lists/${listId}`)).status).toBe(200);
    expect((await parentUser.post(`/api/invites/${token}/accept`)).status).toBe(200);
  });

  it('отзыв ссылки закрывает публичный доступ, а отзыв ссылки родителя не отключает уже подключённых', async () => {
    const owner = await register('revoke-owner@example.com');
    const parentUser = await register('revoke-parent@example.com');
    const newcomer = await register('revoke-newcomer@example.com');
    const listId = await createList(owner, 'Отзыв');
    const guestInvite = await createInvite(owner, listId, 'guest');
    const parentInvite = await createInvite(owner, listId, 'parent');
    await parentUser.post(`/api/invites/${inviteToken(parentInvite)}/accept`);

    expect((await owner.delete(`/api/lists/${listId}/invites/${guestInvite.id}`)).status).toBe(200);
    expect((await rawAgent().get(`/api/invites/${inviteToken(guestInvite)}`)).status).toBe(404);
    expect((await rawAgent().get(`/api/invites/${inviteToken(guestInvite)}`)).body.error.code).toBe('INVALID_INVITE');
    expect((await owner.get(`/api/lists/${listId}/invites`)).body.invites).toHaveLength(1);
    expect((await owner.delete(`/api/lists/${listId}/invites/${guestInvite.id}`)).status).toBe(404);

    expect((await owner.delete(`/api/lists/${listId}/invites/${parentInvite.id}`)).status).toBe(200);
    expect((await newcomer.post(`/api/invites/${inviteToken(parentInvite)}/accept`)).status).toBe(404);
    expect((await parentUser.get(`/api/lists/${listId}`)).status).toBe(200);
    expect((await owner.get(`/api/lists/${listId}/connections`)).body.connections.active).toHaveLength(1);
  });

  it('удаление списка закрывает доступ по всем ссылкам и удаляет данные', async () => {
    const owner = await register('delete-owner@example.com');
    const parentUser = await register('delete-parent@example.com');
    const listId = await createList(owner, 'Удаление');
    await createTask(owner, listId, { title: 'Исчезнет' });
    const guestInvite = await createInvite(owner, listId, 'guest');
    const parentInvite = await createInvite(owner, listId, 'parent');
    const token = inviteToken(parentInvite);
    await parentUser.post(`/api/invites/${token}/accept`);

    expect((await owner.delete(`/api/lists/${listId}`)).status).toBe(204);
    expect((await parentUser.get(`/api/lists/${listId}`)).status).toBe(404);
    expect((await parentUser.post(`/api/invites/${token}/accept`)).status).toBe(404);
    expect((await rawAgent().get(`/api/invites/${inviteToken(guestInvite)}`)).status).toBe(404);
    expect(instance.db.prepare('SELECT COUNT(*) AS count FROM invite_links').get()).toEqual({ count: 0 });
    expect(instance.db.prepare('SELECT COUNT(*) AS count FROM list_members').get()).toEqual({ count: 0 });
    expect(instance.db.prepare('SELECT COUNT(*) AS count FROM tasks').get()).toEqual({ count: 0 });
  });
});
