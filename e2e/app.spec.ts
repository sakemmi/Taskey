import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const PASSWORD = 'Password123';
const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function register(page: Page, email: string): Promise<void> {
  await page.goto('/register');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Подтверждение пароля').fill(PASSWORD);
  await page.getByRole('button', { name: 'Создать аккаунт', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: /Мои списки/ })).toBeVisible();
}

async function createTask(
  page: Page,
  task: { title: string; description?: string; dueDate?: string },
): Promise<void> {
  await page.getByRole('button', { name: 'Новая задача', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByLabel('Название задачи').fill(task.title);
  if (task.description) await page.getByLabel('Описание').fill(task.description);
  if (task.dueDate) await page.getByLabel('Срок выполнения').fill(task.dueDate);
  await page.getByRole('button', { name: 'Создать задачу', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.locator('ul[aria-label="Задачи списка"]')).toContainText(task.title);
}

test('переключатель темы сохраняет выбор после перезагрузки', async ({ page }) => {
  await page.goto('/login');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'Переключить на тёмную тему', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Переключить на светлую тему', exact: true })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem('taskey-theme')))
    .toBe('dark');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Переключить на светлую тему', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem('taskey-theme')))
    .toBe('light');
});

test('полный сценарий: списки, задачи, фильтры, ключи и права двух пользователей', async ({
  browser,
  page,
}) => {
  test.setTimeout(180_000);
  const ownerEmail = `owner.${runId}@example.test`;
  const viewerEmail = `viewer.${runId}@example.test`;
  const editorEmail = `editor.${runId}@example.test`;
  const baseURL = test.info().project.use.baseURL ?? 'http://127.0.0.1:4300';

  // 1. Регистрация владельца и создание списка.
  await register(page, ownerEmail);
  await page.getByRole('button', { name: 'Новый список', exact: true }).first().click();
  await page.getByLabel('Название списка').fill('Проект «Атлас»');
  await page.getByRole('button', { name: 'Создать список', exact: true }).click();
  await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/);
  const listId = new URL(page.url()).pathname.split('/').pop()!;
  await expect(page.getByRole('heading', { name: 'Проект «Атлас»', exact: true })).toBeVisible();

  // 2. CRUD задач и быстрый перевод в DONE.
  await createTask(page, {
    title: 'Подготовить презентацию',
    description: 'Собрать слайды для защиты проекта и проверить цифры.',
    dueDate: '2027-01-10',
  });
  await createTask(page, {
    title: 'Купить продукты',
    description: 'Молоко, хлеб, фрукты и кофе.',
  });
  await createTask(page, {
    title: 'Позвонить клиенту',
    description: 'Уточнить сроки запуска и согласовать демо.',
    dueDate: '2027-01-05',
  });
  await createTask(page, { title: 'Проверить почту' });

  const rows = page.locator('ul[aria-label="Задачи списка"] > li');
  await expect(rows).toHaveCount(4);
  const mailRow = rows.filter({ hasText: 'Проверить почту' });
  await mailRow.getByRole('checkbox').click();
  await expect(mailRow.getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('Готово: 1', { exact: true })).toBeVisible();
  await expect(page.locator('ul[aria-label="Задачи списка"]')).toContainText('DONE');

  // 3. Совместные фильтры: поиск + статус, затем срок и сброс.
  await page.getByLabel('Поиск по названию задачи').fill('презентац');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Подготовить презентацию');
  await page.getByRole('button', { name: 'DONE', exact: true }).click();
  await expect(page.getByText('Ничего не найдено', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Сбросить фильтры/ }).first().click();
  await expect(rows).toHaveCount(4);

  await page.getByRole('button', { name: 'Без срока', exact: true }).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: 'Купить продукты' })).toHaveCount(1);
  await expect(rows.filter({ hasText: 'Проверить почту' })).toHaveCount(1);
  await page.getByRole('button', { name: /Сбросить фильтры/ }).first().click();
  await expect(rows).toHaveCount(4);

  // 4. Сортировка по названию в обе стороны.
  await page.getByLabel('Сортировать по').selectOption('title');
  await expect(rows.first()).toContainText('Проверить почту');
  await page
    .getByRole('button', { name: 'Сейчас по убыванию. Переключить на возрастание', exact: true })
    .click();
  await expect(rows.first()).toContainText('Купить продукты');
  await expect(rows.last()).toContainText('Проверить почту');

  // 5. Владелец видит и раскрывает оба ключа.
  await page.getByRole('link', { name: 'Настройки и ключи', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/lists/${listId}/settings$`));
  await expect(page.getByRole('heading', { name: /Доступ по ключам/ })).toBeVisible();
  await page.getByRole('button', { name: 'Показать', exact: true }).first().click();
  await page.getByRole('button', { name: 'Показать', exact: true }).first().click();
  const keyCodes = page.locator('section[aria-labelledby^="key-title-"] code');
  await expect(keyCodes.nth(0)).toHaveText(/^pk_[A-Za-z0-9_-]{43}$/);
  await expect(keyCodes.nth(1)).toHaveText(/^sk_[A-Za-z0-9_-]{43}$/);
  const parentKey = (await keyCodes.nth(0).textContent())!.trim();
  const shareKey = (await keyCodes.nth(1).textContent())!.trim();

  // 6. Второй пользователь подключается по Share Key и получает только чтение.
  const viewerContext = await browser.newContext({ baseURL, locale: 'ru-RU' });
  try {
    const viewerPage = await viewerContext.newPage();
    await register(viewerPage, viewerEmail);
    await viewerPage.goto('/access');
    await viewerPage.getByLabel('Ключ доступа').fill(shareKey);
    await viewerPage.getByRole('button', { name: 'Открыть список', exact: true }).click();
    await expect(viewerPage).toHaveURL(new RegExp(`/lists/${listId}$`));
    await expect(viewerPage.getByRole('heading', { name: 'Проект «Атлас»', exact: true })).toBeVisible();
    await expect(viewerPage.getByText('Режим просмотра.', { exact: true })).toBeVisible();
    await expect(viewerPage.getByRole('button', { name: 'Новая задача', exact: true })).toHaveCount(0);
    await expect(viewerPage.getByRole('checkbox')).toHaveCount(0);
    await expect(viewerPage.getByRole('link', { name: 'Настройки и ключи', exact: true })).toHaveCount(0);
    await expect(viewerPage.locator('ul[aria-label="Задачи списка"] > li')).toHaveCount(4);

    // Даже прямой переход к настройкам не даёт viewer управлять ключами.
    await viewerPage.goto(`/lists/${listId}/settings`);
    await expect(viewerPage.getByRole('heading', { name: 'Настройки недоступны' })).toBeVisible();

    // 6.1. Владелец видит подключение по Share Key, отключает и возвращает пользователя.
    await page.reload();
    const connectionsSection = page.locator('section[aria-labelledby="connections-heading"]');
    await expect(connectionsSection).toContainText(viewerEmail);
    await expect(connectionsSection).toContainText('Share Key · просмотр');
    await expect(connectionsSection.getByRole('button', { name: 'Отключить', exact: true })).toBeVisible();
    await connectionsSection.getByRole('button', { name: 'Отключить', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText(viewerEmail);
    await page.getByRole('button', { name: 'Отключить доступ', exact: true }).click();
    await expect(connectionsSection.getByRole('button', { name: 'Вернуть доступ', exact: true })).toBeVisible();
    await expect(connectionsSection).toContainText('Отключённые');

    await viewerPage.reload();
    await expect(viewerPage.getByRole('heading', { name: 'Список недоступен' })).toBeVisible();
    await viewerPage.goto('/access');
    await viewerPage.getByLabel('Ключ доступа').fill(shareKey);
    await viewerPage.getByRole('button', { name: 'Открыть список', exact: true }).click();
    await expect(viewerPage.getByText(/Владелец отключил ваш доступ/)).toBeVisible();

    await connectionsSection.getByRole('button', { name: 'Вернуть доступ', exact: true }).click();
    await expect(connectionsSection.getByRole('button', { name: 'Вернуть доступ', exact: true })).toHaveCount(0);
    await viewerPage.goto(`/lists/${listId}`);
    await expect(viewerPage.getByRole('heading', { name: 'Проект «Атлас»', exact: true })).toBeVisible();
    await expect(viewerPage.getByText('Режим просмотра.', { exact: true })).toBeVisible();
  } finally {
    await viewerContext.close();
  }

  // 7. Третий пользователь подключается по Parent Key, редактирует задачи,
  //    но не получает прав владельца на настройки.
  const editorContext = await browser.newContext({ baseURL, locale: 'ru-RU' });
  try {
    const editorPage = await editorContext.newPage();
    await register(editorPage, editorEmail);
    await editorPage.goto('/access');
    await editorPage.getByLabel('Ключ доступа').fill(parentKey);
    await editorPage.getByRole('button', { name: 'Открыть список', exact: true }).click();
    await expect(editorPage).toHaveURL(new RegExp(`/lists/${listId}$`));
    await expect(editorPage.getByText('Редактор', { exact: true })).toBeVisible();
    await expect(editorPage.getByText('Parent Key', { exact: true })).toBeVisible();
    await expect(editorPage.getByRole('button', { name: 'Новая задача', exact: true })).toBeVisible();
    await expect(editorPage.getByRole('link', { name: 'Настройки и ключи', exact: true })).toHaveCount(0);
    await expect(editorPage.getByRole('checkbox')).toHaveCount(4);
    await createTask(editorPage, {
      title: 'Задача от редактора',
      description: 'Добавлена по Parent Key.',
    });
    await expect(editorPage.locator('ul[aria-label="Задачи списка"] > li')).toHaveCount(5);

    // Владелец видит оба активных подключения и ключ, по которому подключён каждый пользователь.
    await page.reload();
    const connectionsSection = page.locator('section[aria-labelledby="connections-heading"]');
    await expect(connectionsSection).toContainText(viewerEmail);
    await expect(connectionsSection).toContainText('Share Key · просмотр');
    await expect(connectionsSection).toContainText(editorEmail);
    await expect(connectionsSection).toContainText('Parent Key · редактор');
  } finally {
    await editorContext.close();
  }
});
