import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { AppInstance } from '../src/app.js';
import { hashSessionToken } from '../src/crypto.js';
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

async function register(email: string, password = PASSWORD): Promise<ReturnType<typeof request.agent>> {
  const agent = rawAgent();
  const response = await agent.post('/api/auth/register').send({ email, password });
  expect(response.status).toBe(201);
  return agent;
}

async function createList(agent: ReturnType<typeof request.agent>, title: string): Promise<string> {
  const response = await agent.post('/api/lists').send({ title });
  expect(response.status).toBe(201);
  return response.body.list.id as string;
}

async function createTask(
  agent: ReturnType<typeof request.agent>,
  listId: string,
  body: Record<string, unknown>,
): Promise<TaskDto> {
  const response = await agent.post(`/api/lists/${listId}/tasks`).send(body);
  expect(response.status).toBe(201);
  return response.body.task as TaskDto;
}

function cookieHeader(response: request.Response): string {
  const header = response.headers['set-cookie'];
  const list = Array.isArray(header) ? header : header ? [header] : [];
  return list.join('; ');
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('Аутентификация и сессии', () => {
  it('регистрирует пользователя, выдаёт httpOnly-cookie и не хранит пароль открытым текстом', async () => {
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
    expect(cookies).toContain('taskey_session=');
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

    const rawToken = /taskey_session=([^;]+)/.exec(cookies)?.[1];
    expect(rawToken).toBeTruthy();
    const sessionRow = instance.db
      .prepare('SELECT token_hash FROM sessions LIMIT 1')
      .get() as unknown as { token_hash: string };
    expect(sessionRow.token_hash).toBe(hashSessionToken(rawToken!));
    expect(sessionRow.token_hash).not.toBe(rawToken);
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

  it('выполняет вход, выход и защищает маршруты без сессии', async () => {
    await register('login@example.com');
    const anonymous = rawAgent();
    expect((await anonymous.get('/api/auth/me')).status).toBe(401);
    expect((await anonymous.get('/api/lists')).status).toBe(401);
    expect((await anonymous.post('/api/access/redeem').send({ key: 'pk_x' })).status).toBe(401);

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
    expect(cookieHeader(login)).toContain('taskey_session=');
    expect((await agent.get('/api/auth/me')).status).toBe(200);

    const logout = await agent.post('/api/auth/logout');
    expect(logout.status).toBe(204);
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

    const reorderAgain = await agent.put('/api/lists/reorder').send({ listIds: [third, first, second] });
    expect(reorderAgain.status).toBe(200);
    expect((await agent.put('/api/lists/reorder').send({ listIds: [first] })).status).toBe(409);
    expect((await agent.put('/api/lists/reorder').send({ listIds: [third, third, second] })).status).toBe(409);

    const renamed = await agent.patch(`/api/lists/${first}`).send({ title: 'Работа и проекты' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.list.title).toBe('Работа и проекты');
    expect((await agent.patch(`/api/lists/${first}`).send({ title: '' })).status).toBe(422);

    // Повторный вход не сбрасывает сохранённый порядок.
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
    expect((await stranger.get(`/api/lists/${listId}/keys`)).status).toBe(404);
    expect((await stranger.patch(`/api/lists/${listId}`).send({ title: 'Чужое' })).status).toBe(404);
    expect((await stranger.delete(`/api/lists/${listId}`)).status).toBe(404);
    expect((await stranger.post(`/api/lists/${listId}/tasks`).send({ title: 'Взлом' })).status).toBe(404);
    expect((await stranger.get('/api/lists')).body).toEqual({ owned: [], shared: [] });

    const ownerLists = await owner.get('/api/lists');
    expect(ownerLists.body.owned).toHaveLength(1);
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

    const done = await agent
      .patch(`/api/lists/${listId}/tasks/${created.id}`)
      .send({ status: 'DONE' });
    expect(done.status).toBe(200);
    expect(done.body.task.status).toBe('DONE');
    expect(done.body.task.completedAt).toBeTruthy();
    const completedAt = done.body.task.completedAt;

    const renamedDone = await agent
      .patch(`/api/lists/${listId}/tasks/${created.id}`)
      .send({ title: 'Релиз готов и проверен' });
    expect(renamedDone.body.task.completedAt).toBe(completedAt);

    const reopened = await agent
      .patch(`/api/lists/${listId}/tasks/${created.id}`)
      .send({ status: 'TODO' });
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
    const cross = await agent
      .patch(`/api/lists/${second}/tasks/${task.id}`)
      .send({ title: 'Подмена' });
    expect(cross.status).toBe(404);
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
  async function seed(agent: Awaited<ReturnType<typeof register>>): Promise<string> {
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
    expect(titles(await get('?status=TODO'))).toEqual(
      expect.arrayContaining(['Написать отчёт', 'Купить молоко', 'Сделать презентацию', 'Йога утром']),
    );
    expect(titles(await get('?status=TODO'))).toHaveLength(4);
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
    const narrowed = await get('?status=TODO&dueFrom=2026-02-11&dueTo=2026-02-28');
    expect(titles(narrowed)).toEqual(['Сделать презентацию']);

    expect(combined.body.stats).toEqual({ total: 5, done: 1, todo: 4 });
    expect(titles(await get('?status=TODO&q=нет-такого-текста'))).toEqual([]);
  });

  it('сортирует по названию, сроку, статусу, созданию и изменению в обе стороны', async () => {
    const agent = await register('sort@example.com');
    const id = await seed(agent);
    const get = (query: string) => agent.get(`/api/lists/${id}${query}`);

    expect(titles(await get('?sort=title&order=asc'))).toEqual([
      'Йога утром',
      'Купить молоко',
      'Написать отчёт',
      'Проверить почту',
      'Сделать презентацию',
    ]);
    expect(titles(await get('?sort=title&order=desc'))).toEqual([
      'Сделать презентацию',
      'Проверить почту',
      'Написать отчёт',
      'Купить молоко',
      'Йога утром',
    ]);

    expect(titles(await get('?sort=createdAt&order=asc'))).toEqual([
      'Написать отчёт',
      'Купить молоко',
      'Сделать презентацию',
      'Проверить почту',
      'Йога утром',
    ]);
    expect(titles(await get('?sort=createdAt&order=desc'))).toEqual([
      'Йога утром',
      'Проверить почту',
      'Сделать презентацию',
      'Купить молоко',
      'Написать отчёт',
    ]);

    expect(titles(await get('?sort=updatedAt&order=asc'))).toEqual([
      'Йога утром',
      'Проверить почту',
      'Написать отчёт',
      'Купить молоко',
      'Сделать презентацию',
    ]);

    expect(titles(await get('?sort=dueDate&order=asc'))).toEqual([
      'Написать отчёт',
      'Йога утром',
      'Сделать презентацию',
      'Проверить почту',
      'Купить молоко',
    ]);
    expect(titles(await get('?sort=dueDate&order=desc'))).toEqual([
      'Проверить почту',
      'Сделать презентацию',
      'Написать отчёт',
      'Йога утром',
      'Купить молоко',
    ]);

    const statusAsc = titles(await get('?sort=status&order=asc'));
    expect(statusAsc[statusAsc.length - 1]).toBe('Проверить почту');
    expect(statusAsc).toHaveLength(5);
    const statusDesc = titles(await get('?sort=status&order=desc'));
    expect(statusDesc[0]).toBe('Проверить почту');
  });

  it('возвращает 422 для некорректных параметров фильтрации и сортировки', async () => {
    const agent = await register('badfilter@example.com');
    const id = await createList(agent, 'Ошибки');
    const badQueries = [
      '?status=IN_PROGRESS',
      '?sort=priority',
      '?order=up',
      '?dueFrom=2026-02-31',
      '?dueFrom=2026-03-10&dueTo=2026-03-01',
      '?noDue=true&dueFrom=2026-01-01',
      '?noDue=yes',
    ];
    for (const query of badQueries) {
      const response = await agent.get(`/api/lists/${id}${query}`);
      expect(response.status, query).toBe(422);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
  });
});

describe('Ручной порядок задач', () => {
  async function taskKeys(agent: Awaited<ReturnType<typeof register>>, listId: string) {
    const response = await agent.get(`/api/lists/${listId}/keys`);
    expect(response.status).toBe(200);
    return response.body as { parentKey: string; shareKey: string };
  }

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
    let list = await agent.get(`/api/lists/${listId}`);
    expect(taskTitles(list)).toEqual(['Первая', 'Вторая', 'Третья']);
    expect(list.body.tasks.map((task: TaskDto) => task.position)).toEqual([0, 1, 2]);

    const fullReorder = await agent
      .put(`/api/lists/${listId}/tasks/reorder`)
      .send({ taskIds: [third.id, first.id, second.id] });
    expect(fullReorder.status).toBe(204);
    list = await agent.get(`/api/lists/${listId}`);
    expect(taskTitles(list)).toEqual(['Третья', 'Первая', 'Вторая']);
    expect(list.body.tasks.map((task: TaskDto) => task.position)).toEqual([0, 1, 2]);

    // Новая задача всегда добавляется в конец ручного порядка.
    const fourth = await createTask(agent, listId, { title: 'Четвёртая' });
    expect(fourth.position).toBe(3);
    list = await agent.get(`/api/lists/${listId}`);
    expect(taskTitles(list)).toEqual(['Третья', 'Первая', 'Вторая', 'Четвёртая']);

    // Частичный порядок (например, видимые после фильтра задачи) занимает свои прежние слоты.
    const partial = await agent
      .put(`/api/lists/${listId}/tasks/reorder`)
      .send({ taskIds: [fourth.id, first.id] });
    expect(partial.status).toBe(204);
    list = await agent.get(`/api/lists/${listId}`);
    expect(taskTitles(list)).toEqual(['Третья', 'Четвёртая', 'Вторая', 'Первая']);
    expect(list.body.tasks.map((task: TaskDto) => task.position)).toEqual([0, 1, 2, 3]);

    // Другой режим сортировки — только представление, ручной порядок в БД не меняется.
    const byTitle = await agent.get(`/api/lists/${listId}?sort=title&order=asc`);
    expect(taskTitles(byTitle)).toEqual(['Вторая', 'Первая', 'Третья', 'Четвёртая']);
    const manual = await agent.get(`/api/lists/${listId}?sort=manual`);
    expect(taskTitles(manual)).toEqual(['Третья', 'Четвёртая', 'Вторая', 'Первая']);

    // Фильтр сохраняет ручной порядок среди подходящих задач; DONE не меняет позиции.
    await agent.patch(`/api/lists/${listId}/tasks/${second.id}`).send({ status: 'DONE' });
    const todoOnly = await agent.get(`/api/lists/${listId}?status=TODO&sort=manual`);
    expect(taskTitles(todoOnly)).toEqual(['Третья', 'Четвёртая', 'Первая']);
    const afterStatusChange = await agent.get(`/api/lists/${listId}`);
    expect(taskTitles(afterStatusChange)).toEqual(['Третья', 'Четвёртая', 'Вторая', 'Первая']);

    // Порядок сохраняется между сессиями.
    await agent.post('/api/auth/logout');
    const login = await agent
      .post('/api/auth/login')
      .send({ email: 'manual-order@example.com', password: PASSWORD });
    expect(login.status).toBe(200);
    expect(taskTitles(await agent.get(`/api/lists/${listId}`))).toEqual([
      'Третья',
      'Четвёртая',
      'Вторая',
      'Первая',
    ]);
  });

  it('разрешает перестановку только редактору и владельцу и отклоняет некорректный порядок', async () => {
    const owner = await register('order-owner@example.com');
    const editor = await register('order-editor@example.com');
    const viewer = await register('order-viewer@example.com');
    const stranger = await register('order-stranger@example.com');
    const listId = await createList(owner, 'Права на порядок');
    const otherListId = await createList(owner, 'Другой список');
    const first = await createTask(owner, listId, { title: 'Первая' });
    const second = await createTask(owner, listId, { title: 'Вторая' });
    const foreign = await createTask(owner, otherListId, { title: 'Чужая задача' });
    const listKeys = await taskKeys(owner, listId);

    expect((await editor.post('/api/access/redeem').send({ key: listKeys.parentKey })).status).toBe(200);
    expect((await viewer.post('/api/access/redeem').send({ key: listKeys.shareKey })).status).toBe(200);

    // Viewer может смотреть ручной порядок, но не менять его.
    expect(taskTitles(await viewer.get(`/api/lists/${listId}?sort=manual`))).toEqual(['Первая', 'Вторая']);
    const viewerAttempt = await viewer
      .put(`/api/lists/${listId}/tasks/reorder`)
      .send({ taskIds: [second.id, first.id] });
    expect(viewerAttempt.status).toBe(403);
    expect(viewerAttempt.body.error.code).toBe('FORBIDDEN');
    const strangerAttempt = await stranger
      .put(`/api/lists/${listId}/tasks/reorder`)
      .send({ taskIds: [second.id, first.id] });
    expect(strangerAttempt.status).toBe(404);

    // Редактор по Parent Key может менять порядок задач.
    const editorReorder = await editor
      .put(`/api/lists/${listId}/tasks/reorder`)
      .send({ taskIds: [second.id, first.id] });
    expect(editorReorder.status).toBe(204);
    expect(taskTitles(await owner.get(`/api/lists/${listId}`))).toEqual(['Вторая', 'Первая']);
    expect(taskTitles(await viewer.get(`/api/lists/${listId}`))).toEqual(['Вторая', 'Первая']);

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

    // Неудачные попытки не изменили сохранённый порядок.
    expect(taskTitles(await owner.get(`/api/lists/${listId}`))).toEqual(['Вторая', 'Первая']);
    // Задача из другого списка не пострадала.
    expect(taskTitles(await owner.get(`/api/lists/${otherListId}`))).toEqual(['Чужая задача']);
  });
});

describe('Parent Key и Share Key', () => {
  async function keys(agent: Awaited<ReturnType<typeof register>>, listId: string) {
    const response = await agent.get(`/api/lists/${listId}/keys`);
    expect(response.status).toBe(200);
    return response.body as { parentKey: string; shareKey: string };
  }

  async function connections(agent: Awaited<ReturnType<typeof register>>, listId: string) {
    const response = await agent.get(`/api/lists/${listId}/connections`);
    expect(response.status).toBe(200);
    return response.body.connections as {
      active: Array<{
        userId: string;
        email: string;
        role: 'editor' | 'viewer';
        keyType: 'parent' | 'share';
        connectedAt: string;
        updatedAt: string;
        revokedAt: string | null;
      }>;
      revoked: Array<{
        userId: string;
        email: string;
        role: 'editor' | 'viewer';
        keyType: 'parent' | 'share';
        connectedAt: string;
        updatedAt: string;
        revokedAt: string | null;
      }>;
    };
  }

  async function userId(agent: Awaited<ReturnType<typeof register>>): Promise<string> {
    const response = await agent.get('/api/auth/me');
    expect(response.status).toBe(200);
    return response.body.user.id as string;
  }

  it('генерирует независимые 256-битные ключи и не хранит их в открытом виде', async () => {
    const owner = await register('keys@example.com');
    const listId = await createList(owner, 'Ключи');
    const first = await keys(owner, listId);
    expect(first.parentKey).toMatch(/^pk_[A-Za-z0-9_-]{43}$/);
    expect(first.shareKey).toMatch(/^sk_[A-Za-z0-9_-]{43}$/);
    expect(first.parentKey).not.toBe(first.shareKey);

    const second = await keys(owner, listId);
    expect(second).toEqual(first);

    const row = instance.db.prepare('SELECT * FROM todo_lists WHERE id = ?').get(listId) as unknown as Record<string, unknown>;
    const dump = JSON.stringify(row);
    expect(dump).not.toContain(first.parentKey);
    expect(dump).not.toContain(first.shareKey);
    expect(dump).not.toContain(first.parentKey.slice(3));
    expect(dump).not.toContain(first.shareKey.slice(3));
    expect(String(row.parent_key_enc)).not.toContain(first.parentKey);
    expect(String(row.share_key_enc)).not.toContain(first.shareKey);
    expect(row.parent_key_hash).not.toBe(first.parentKey);

    const another = await createList(owner, 'Другие ключи');
    const otherKeys = await keys(owner, another);
    expect(otherKeys.parentKey).not.toBe(first.parentKey);
    expect(otherKeys.shareKey).not.toBe(first.shareKey);
  });

  it('Share Key даёт только чтение, а Parent Key — редактирование задач без прав владельца', async () => {
    const owner = await register('owner-keys@example.com');
    const guest = await register('guest-keys@example.com');
    const otherListId = await createList(owner, 'Другой список');
    const listId = await createList(owner, 'Общий проект');
    const task = await createTask(owner, listId, { title: 'Обсудить макет', description: 'Детали' });
    const { parentKey, shareKey } = await keys(owner, listId);

    const share = await guest.post('/api/access/redeem').send({ key: shareKey });
    expect(share.status).toBe(200);
    expect(share.body).toMatchObject({ listId, role: 'viewer', title: 'Общий проект' });

    const sharedView = await guest.get(`/api/lists/${listId}`);
    expect(sharedView.status).toBe(200);
    expect(sharedView.body.list).toMatchObject({ role: 'viewer', isOwner: false, accessSource: 'share' });
    expect(sharedView.body.tasks[0]).toMatchObject({ id: task.id, title: 'Обсудить макет', description: 'Детали' });
    expect((await guest.get(`/api/lists/${listId}?q=макет`)).body.tasks).toHaveLength(1);
    expect((await guest.get(`/api/lists/${listId}?sort=title&order=asc`)).status).toBe(200);

    // Все изменяющие операции для Share Key должны быть запрещены на сервере.
    const forbiddenRequests = [
      guest.post(`/api/lists/${listId}/tasks`).send({ title: 'Нельзя' }),
      guest.patch(`/api/lists/${listId}/tasks/${task.id}`).send({ title: 'Нельзя' }),
      guest.patch(`/api/lists/${listId}/tasks/${task.id}`).send({ status: 'DONE' }),
      guest.delete(`/api/lists/${listId}/tasks/${task.id}`),
      guest.patch(`/api/lists/${listId}`).send({ title: 'Нельзя' }),
      guest.delete(`/api/lists/${listId}`),
      guest.get(`/api/lists/${listId}/keys`),
      guest.post(`/api/lists/${listId}/keys/regenerate`).send({ keyType: 'both' }),
    ];
    for (const forbidden of forbiddenRequests) {
      const response = await forbidden;
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('FORBIDDEN');
    }
    expect((await guest.put('/api/lists/reorder').send({ listIds: [listId] })).status).toBe(409);
    expect((await guest.get(`/api/lists/${otherListId}`)).status).toBe(404);

    const ownerLists = await owner.get('/api/lists');
    expect(ownerLists.body.owned.find((list: { id: string }) => list.id === listId).title).toBe('Общий проект');
    expect((await owner.get(`/api/lists/${listId}`)).body.tasks[0]).toMatchObject({
      title: 'Обсудить макет',
      status: 'TODO',
    });

    const guestLists = await guest.get('/api/lists');
    expect(guestLists.body.owned).toEqual([]);
    expect(guestLists.body.shared).toHaveLength(1);
    expect(guestLists.body.shared[0]).toMatchObject({ id: listId, role: 'viewer', accessSource: 'share' });

    // Подключение по Parent Key повышает роль до редактора.
    const parent = await guest.post('/api/access/redeem').send({ key: parentKey });
    expect(parent.status).toBe(200);
    expect(parent.body.role).toBe('editor');
    const editorView = await guest.get(`/api/lists/${listId}`);
    expect(editorView.body.list).toMatchObject({ role: 'editor', isOwner: false, accessSource: 'parent' });

    const created = await guest.post(`/api/lists/${listId}/tasks`).send({ title: 'Задача редактора' });
    expect(created.status).toBe(201);
    const toggled = await guest
      .patch(`/api/lists/${listId}/tasks/${task.id}`)
      .send({ status: 'DONE', title: 'Обсудить макет (готово)' });
    expect(toggled.status).toBe(200);
    expect(toggled.body.task.status).toBe('DONE');
    expect((await guest.delete(`/api/lists/${listId}/tasks/${created.body.task.id}`)).status).toBe(204);

    // Редактор по ключу не становится владельцем: настройки и ключи ему недоступны.
    for (const forbidden of [
      guest.patch(`/api/lists/${listId}`).send({ title: 'Переименовать нельзя' }),
      guest.delete(`/api/lists/${listId}`),
      guest.get(`/api/lists/${listId}/keys`),
      guest.post(`/api/lists/${listId}/keys/regenerate`).send({ keyType: 'share' }),
    ]) {
      const response = await forbidden;
      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('FORBIDDEN');
    }
    expect((await guest.get(`/api/lists/${otherListId}`)).status).toBe(404);

    // Повторное подключение по Share Key не понижает права редактора.
    const again = await guest.post('/api/access/redeem').send({ key: shareKey });
    expect(again.status).toBe(200);
    expect(again.body.role).toBe('editor');
    expect((await guest.get(`/api/lists/${listId}`)).body.list.role).toBe('editor');
  });

  it('регенерация ключа немедленно отзывает старый ключ и выданные по нему доступы', async () => {
    const owner = await register('regen-owner@example.com');
    const parentUser = await register('regen-parent@example.com');
    const shareUser = await register('regen-share@example.com');
    const newUser = await register('regen-new@example.com');
    const listId = await createList(owner, 'Регенерация');
    await createTask(owner, listId, { title: 'Проверить доступ' });
    const oldKeys = await keys(owner, listId);

    expect((await parentUser.post('/api/access/redeem').send({ key: oldKeys.parentKey })).status).toBe(200);
    expect((await shareUser.post('/api/access/redeem').send({ key: oldKeys.shareKey })).status).toBe(200);
    expect((await parentUser.get(`/api/lists/${listId}`)).status).toBe(200);
    expect((await shareUser.get(`/api/lists/${listId}`)).status).toBe(200);

    // Регенерация Parent Key отзывает только доступы, выданные по Parent Key.
    const parentRegenerated = await owner
      .post(`/api/lists/${listId}/keys/regenerate`)
      .send({ keyType: 'parent' });
    expect(parentRegenerated.status).toBe(200);
    const afterParent = parentRegenerated.body as { parentKey: string; shareKey: string };
    expect(afterParent.parentKey).toMatch(/^pk_/);
    expect(afterParent.parentKey).not.toBe(oldKeys.parentKey);
    expect(afterParent.shareKey).toBe(oldKeys.shareKey);

    expect((await newUser.post('/api/access/redeem').send({ key: oldKeys.parentKey })).status).toBe(404);
    expect((await parentUser.get(`/api/lists/${listId}`)).status).toBe(404);
    expect((await parentUser.post(`/api/lists/${listId}/tasks`).send({ title: 'Нельзя' })).status).toBe(404);
    expect((await shareUser.get(`/api/lists/${listId}`)).status).toBe(200);
    expect((await newUser.post('/api/access/redeem').send({ key: afterParent.parentKey })).status).toBe(200);
    expect((await newUser.get(`/api/lists/${listId}`)).body.list.role).toBe('editor');

    // Регенерация Share Key отзывает старый Share Key и доступы, выданные по нему.
    const shareRegenerated = await owner
      .post(`/api/lists/${listId}/keys/regenerate`)
      .send({ keyType: 'share' });
    expect(shareRegenerated.status).toBe(200);
    const afterShare = shareRegenerated.body as { parentKey: string; shareKey: string };
    expect(afterShare.shareKey).toMatch(/^sk_/);
    expect(afterShare.shareKey).not.toBe(oldKeys.shareKey);
    expect(afterShare.parentKey).toBe(afterParent.parentKey);

    expect((await shareUser.get(`/api/lists/${listId}`)).status).toBe(404);
    expect((await shareUser.post('/api/access/redeem').send({ key: oldKeys.shareKey })).status).toBe(404);
    expect((await newUser.get(`/api/lists/${listId}`)).status).toBe(200);
    expect((await newUser.post('/api/access/redeem').send({ key: afterShare.shareKey })).status).toBe(200);
    expect((await newUser.get(`/api/lists/${listId}`)).body.list.role).toBe('editor');

    // Владелец по-прежнему имеет полный доступ и может прочитать актуальные ключи.
    expect(await keys(owner, listId)).toEqual(afterShare);
    expect((await owner.get(`/api/lists/${listId}`)).status).toBe(200);
  });

  it('владелец может открыть свой список по собственному ключу, а неизвестные ключи отклоняются', async () => {
    const owner = await register('self@example.com');
    const listId = await createList(owner, 'Свой список');
    const ownKeys = await keys(owner, listId);
    const own = await owner.post('/api/access/redeem').send({ key: ownKeys.shareKey });
    expect(own.status).toBe(200);
    expect(own.body.role).toBe('owner');
    expect((await owner.get(`/api/lists/${listId}`)).body.list.role).toBe('owner');

    const guest = await register('unknown-key@example.com');
    expect((await guest.post('/api/access/redeem').send({ key: 'pk_' + 'A'.repeat(43) })).status).toBe(404);
    expect((await guest.post('/api/access/redeem').send({ key: 'not-a-key' })).status).toBe(422);
    expect((await guest.post('/api/access/redeem').send({ key: '' })).status).toBe(422);
    expect((await guest.post('/api/access/redeem').send({})).status).toBe(422);
  });

  it('удаление списка закрывает доступ по ключам и удаляет задачи', async () => {
    const owner = await register('delete-owner@example.com');
    const guest = await register('delete-guest@example.com');
    const listId = await createList(owner, 'Временный');
    await createTask(owner, listId, { title: 'Исчезнет' });
    const listKeys = await keys(owner, listId);
    expect((await guest.post('/api/access/redeem').send({ key: listKeys.parentKey })).status).toBe(200);
    expect((await owner.delete(`/api/lists/${listId}`)).status).toBe(204);
    expect((await guest.get(`/api/lists/${listId}`)).status).toBe(404);
    expect((await guest.post('/api/access/redeem').send({ key: listKeys.parentKey })).status).toBe(404);
    expect(await guest.get('/api/lists')).toEqual(expect.objectContaining({ body: { owned: [], shared: [] } }));
    const taskCount = instance.db.prepare('SELECT COUNT(*) AS count FROM tasks').get() as unknown as { count: number };
    expect(taskCount.count).toBe(0);
  });

  it('владелец видит подключённых пользователей и может отключить или вернуть доступ', async () => {
    const owner = await register('connections-owner@example.com');
    const viewer = await register('connections-viewer@example.com');
    const editor = await register('connections-editor@example.com');
    const stranger = await register('connections-stranger@example.com');
    const listId = await createList(owner, 'Командный проект');
    const listKeys = await keys(owner, listId);
    const viewerId = await userId(viewer);
    const editorId = await userId(editor);

    expect((await viewer.post('/api/access/redeem').send({ key: listKeys.shareKey })).status).toBe(200);
    expect((await editor.post('/api/access/redeem').send({ key: listKeys.parentKey })).status).toBe(200);

    const listed = await connections(owner, listId);
    expect(listed.active).toHaveLength(2);
    expect(listed.revoked).toEqual([]);
    expect(listed.active.find((item) => item.email === 'connections-viewer@example.com')).toMatchObject({
      role: 'viewer',
      keyType: 'share',
      revokedAt: null,
    });
    expect(listed.active.find((item) => item.email === 'connections-editor@example.com')).toMatchObject({
      role: 'editor',
      keyType: 'parent',
      revokedAt: null,
    });
    // Ключи и их фрагменты никогда не попадают в список подключений.
    expect(JSON.stringify(listed)).not.toContain(listKeys.parentKey);
    expect(JSON.stringify(listed)).not.toContain(listKeys.shareKey);
    expect(JSON.stringify(listed)).not.toContain(listKeys.parentKey.slice(3));
    expect(JSON.stringify(listed)).not.toContain(listKeys.shareKey.slice(3));

    // Управлять подключениями может только владелец.
    expect((await viewer.get(`/api/lists/${listId}/connections`)).status).toBe(403);
    expect((await editor.get(`/api/lists/${listId}/connections`)).status).toBe(403);
    expect((await editor.delete(`/api/lists/${listId}/connections/${viewerId}`)).status).toBe(403);
    expect((await viewer.post(`/api/lists/${listId}/connections/${viewerId}/restore`)).status).toBe(403);
    expect((await stranger.get(`/api/lists/${listId}/connections`)).status).toBe(404);
    expect((await stranger.delete(`/api/lists/${listId}/connections/${viewerId}`)).status).toBe(404);

    const disconnected = await owner.delete(`/api/lists/${listId}/connections/${viewerId}`);
    expect(disconnected.status).toBe(200);
    expect(disconnected.body.connections.active).toHaveLength(1);
    expect(disconnected.body.connections.revoked).toHaveLength(1);
    expect(disconnected.body.connections.revoked[0]).toMatchObject({
      userId: viewerId,
      email: 'connections-viewer@example.com',
      role: 'viewer',
      keyType: 'share',
    });
    expect(disconnected.body.connections.revoked[0].revokedAt).toBeTruthy();

    // Отключённый пользователь теряет доступ и не может вернуться по действующему ключу.
    expect((await viewer.get(`/api/lists/${listId}`)).status).toBe(404);
    expect((await viewer.get(`/api/lists/${listId}/meta`)).status).toBe(404);
    expect((await viewer.get('/api/lists')).body).toEqual({ owned: [], shared: [] });
    const redeemedWhileRevoked = await viewer.post('/api/access/redeem').send({ key: listKeys.shareKey });
    expect(redeemedWhileRevoked.status).toBe(403);
    expect(redeemedWhileRevoked.body.error.code).toBe('ACCESS_REVOKED');
    expect((await viewer.post('/api/access/redeem').send({ key: listKeys.parentKey })).status).toBe(403);
    // Редактор, подключённый по Parent Key, не затронут.
    expect((await editor.get(`/api/lists/${listId}`)).status).toBe(200);
    expect((await editor.get(`/api/lists/${listId}/connections`)).status).toBe(403);
    expect((await owner.delete(`/api/lists/${listId}/connections/${viewerId}`)).status).toBe(404);
    expect((await owner.delete(`/api/lists/${listId}/connections/${editorId}`)).status).toBe(200);
    expect((await editor.get(`/api/lists/${listId}`)).status).toBe(404);
    expect((await owner.post(`/api/lists/${listId}/connections/${editorId}/restore`)).status).toBe(200);
    expect((await editor.get(`/api/lists/${listId}`)).status).toBe(200);

    const restored = await owner.post(`/api/lists/${listId}/connections/${viewerId}/restore`);
    expect(restored.status).toBe(200);
    expect(restored.body.connections.revoked).toEqual([]);
    expect(restored.body.connections.active).toHaveLength(2);
    expect((await viewer.get(`/api/lists/${listId}`)).status).toBe(200);
    expect((await viewer.get(`/api/lists/${listId}`)).body.list.role).toBe('viewer');
    expect((await owner.post(`/api/lists/${listId}/connections/${viewerId}/restore`)).status).toBe(404);
  });

  it('блокировка отключённого пользователя снимается восстановлением доступа или регенерацией ключа', async () => {
    const owner = await register('revoke-owner@example.com');
    const guest = await register('revoke-guest@example.com');
    const listId = await createList(owner, 'Закрытый список');
    const guestId = await userId(guest);
    const firstKeys = await keys(owner, listId);

    expect((await guest.post('/api/access/redeem').send({ key: firstKeys.shareKey })).status).toBe(200);
    expect((await owner.delete(`/api/lists/${listId}/connections/${guestId}`)).status).toBe(200);
    expect((await guest.post('/api/access/redeem').send({ key: firstKeys.shareKey })).status).toBe(403);

    // Регенерация ключа-источника удаляет и отозванную запись, и старый ключ.
    const regenerated = await owner.post(`/api/lists/${listId}/keys/regenerate`).send({ keyType: 'share' });
    expect(regenerated.status).toBe(200);
    const newKeys = regenerated.body as { parentKey: string; shareKey: string };
    expect((await guest.post('/api/access/redeem').send({ key: firstKeys.shareKey })).status).toBe(404);
    expect((await connections(owner, listId)).revoked).toEqual([]);
    expect((await guest.post('/api/access/redeem').send({ key: newKeys.shareKey })).status).toBe(200);

    // Повторное отключение блокирует и другой (Parent) ключ, пока доступ не восстановлен.
    expect((await owner.delete(`/api/lists/${listId}/connections/${guestId}`)).status).toBe(200);
    const regeneratedParent = await owner
      .post(`/api/lists/${listId}/keys/regenerate`)
      .send({ keyType: 'parent' });
    expect(regeneratedParent.status).toBe(200);
    const afterParent = regeneratedParent.body as { parentKey: string; shareKey: string };
    expect((await connections(owner, listId)).revoked).toHaveLength(1);
    expect((await guest.post('/api/access/redeem').send({ key: afterParent.parentKey })).status).toBe(403);

    expect((await owner.post(`/api/lists/${listId}/connections/${guestId}/restore`)).status).toBe(200);
    const upgraded = await guest.post('/api/access/redeem').send({ key: afterParent.parentKey });
    expect(upgraded.status).toBe(200);
    expect(upgraded.body.role).toBe('editor');
    const listed = await connections(owner, listId);
    expect(listed.active).toHaveLength(1);
    expect(listed.active[0]).toMatchObject({
      userId: guestId,
      role: 'editor',
      keyType: 'parent',
    });
    expect((await guest.get(`/api/lists/${listId}`)).body.list.role).toBe('editor');
  });
});
