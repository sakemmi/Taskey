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

async function createTask(page: Page, title: string, description?: string): Promise<void> {
  await page.getByRole('button', { name: 'Новая задача', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByLabel('Название задачи').fill(title);
  if (description) await page.getByLabel('Описание').fill(description);
  await page.getByRole('button', { name: 'Создать задачу', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.locator('ul[aria-label="Задачи списка"]')).toContainText(title);
}

test('переключатель темы сохраняет выбор после перезагрузки', async ({ page }) => {
  await page.goto('/login');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'Переключить на тёмную тему', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Переключить на светлую тему', exact: true })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem('taski-theme')))
    .toBe('dark');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Переключить на светлую тему', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem('taski-theme')))
    .toBe('light');
});

test('Taski: гостевые и родительские ссылки, права и отключение пользователя', async ({ browser, page }) => {
  test.setTimeout(180_000);
  const ownerEmail = `owner.${runId}@example.test`;
  const parentEmail = `parent.${runId}@example.test`;
  const baseURL = test.info().project.use.baseURL ?? 'http://127.0.0.1:4300';

  // 1. Владелец создаёт список, задачи и обе ссылки.
  await register(page, ownerEmail);
  await page.getByRole('button', { name: 'Новый список', exact: true }).first().click();
  await page.getByLabel('Название списка').fill('Проект «Атлас»');
  await page.getByRole('button', { name: 'Создать список', exact: true }).click();
  await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/);
  const listId = new URL(page.url()).pathname.split('/').pop()!;
  await expect(page.getByRole('heading', { name: 'Проект «Атлас»', exact: true })).toBeVisible();

  await createTask(page, 'Подготовить презентацию', 'Собрать слайды для защиты проекта.');
  await createTask(page, 'Купить продукты', 'Молоко, хлеб, фрукты и кофе.');
  await expect(page.locator('ul[aria-label="Задачи списка"] > li')).toHaveCount(2);

  await page.getByRole('link', { name: 'Настройки и ссылки', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/lists/${listId}/settings$`));
  await expect(page.getByRole('heading', { name: /Доступ по ссылке/ })).toBeVisible();

  await page.getByRole('button', { name: 'Создать гостевую', exact: true }).click();
  const inviteItems = page.locator('ul[aria-label="Ссылки-приглашения"] > li');
  await expect(inviteItems).toHaveCount(1);
  await page.getByRole('button', { name: 'Создать ссылку родителя', exact: true }).click();
  await expect(inviteItems).toHaveCount(2);
  const guestItem = inviteItems.filter({ hasText: 'Гостевая ссылка' });
  const parentItem = inviteItems.filter({ hasText: 'Ссылка родителя' });
  await expect(guestItem).toHaveCount(1);
  await expect(parentItem).toHaveCount(1);
  const guestUrl = (await guestItem.locator('code').textContent())!.trim();
  const parentUrl = (await parentItem.locator('code').textContent())!.trim();
  await expect(guestUrl).toMatch(/\/invite\/[A-Za-z0-9_-]{43}$/);
  await expect(parentUrl).toMatch(/\/invite\/[A-Za-z0-9_-]{43}$/);

  // 2. Гостевая ссылка открывает доску в другом браузере без входа и без права изменений.
  const guestContext = await browser.newContext({ baseURL, locale: 'ru-RU' });
  try {
    const guestPage = await guestContext.newPage();
    await guestPage.goto(guestUrl);
    await expect(guestPage.getByRole('heading', { name: 'Проект «Атлас»', exact: true })).toBeVisible();
    await expect(guestPage.getByText('Режим просмотра.', { exact: true })).toBeVisible();
    await expect(guestPage.getByRole('button', { name: 'Новая задача', exact: true })).toHaveCount(0);
    await expect(guestPage.getByRole('checkbox')).toHaveCount(0);
    await expect(guestPage.getByRole('link', { name: 'Настройки и ссылки', exact: true })).toHaveCount(0);
    await expect(guestPage.locator('ul[aria-label="Задачи списка"] > li')).toHaveCount(2);
    await expect(guestPage.getByRole('link', { name: 'Войти', exact: true })).toBeVisible();
    await expect(
      guestPage.getByRole('link', { name: 'Taski — на главную', exact: true }),
    ).toBeVisible();
  } finally {
    await guestContext.close();
  }

  // 3. Ссылка родителя после входа даёт редактирование, но не настройки владельца.
  const parentContext = await browser.newContext({ baseURL, locale: 'ru-RU' });
  try {
    const parentPage = await parentContext.newPage();
    await register(parentPage, parentEmail);
    await parentPage.goto(parentUrl);
    await expect(parentPage).toHaveURL(new RegExp(`/lists/${listId}$`));
    await expect(parentPage.getByRole('heading', { name: 'Проект «Атлас»', exact: true })).toBeVisible();
    await expect(parentPage.getByText('Родитель', { exact: true })).toBeVisible();
    await expect(parentPage.getByRole('button', { name: 'Пригласить гостя', exact: true })).toBeVisible();
    await expect(parentPage.getByRole('link', { name: 'Настройки и ссылки', exact: true })).toHaveCount(0);
    await expect(parentPage.getByRole('checkbox')).toHaveCount(2);

    await createTask(parentPage, 'Задача от родителя', 'Создана по ссылке родителя.');
    await expect(parentPage.locator('ul[aria-label="Задачи списка"] > li')).toHaveCount(3);

    // Родитель тоже может создать гостевую ссылку.
    await parentPage.getByRole('button', { name: 'Пригласить гостя', exact: true }).click();
    const inviteDialog = parentPage.getByRole('dialog');
    await expect(inviteDialog).toBeVisible();
    await inviteDialog.getByRole('button', { name: 'Создать гостевую ссылку', exact: true }).click();
    await expect(inviteDialog.locator('ul[aria-label="Гостевые ссылки"] > li')).toHaveCount(1);
    await expect(inviteDialog.locator('code')).toHaveText(/\/invite\/[A-Za-z0-9_-]{43}$/);
    await inviteDialog.getByRole('button', { name: 'Закрыть', exact: true }).click();
    await expect(inviteDialog).toBeHidden();

    // 4. Владелец видит пользователя с правами родителя и может отключить или вернуть доступ.
    await page.reload();
    const connectionsSection = page.locator('section[aria-labelledby="connections-heading"]');
    await expect(connectionsSection).toContainText(parentEmail);
    await expect(connectionsSection).toContainText('Права родителя');
    await connectionsSection.getByRole('button', { name: 'Отключить', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText(parentEmail);
    await page.getByRole('button', { name: 'Отключить доступ', exact: true }).click();
    await expect(connectionsSection.getByRole('button', { name: 'Вернуть доступ', exact: true })).toBeVisible();
    await expect(connectionsSection).toContainText('Отключённые');

    await parentPage.reload();
    await expect(parentPage.getByRole('heading', { name: 'Список недоступен' })).toBeVisible();
    await parentPage.goto(parentUrl);
    await expect(parentPage.getByRole('heading', { name: 'Не удалось открыть список' })).toBeVisible();
    await expect(parentPage.getByText(/Владелец отключил ваш доступ/)).toBeVisible();

    await connectionsSection.getByRole('button', { name: 'Вернуть доступ', exact: true }).click();
    await expect(connectionsSection.getByRole('button', { name: 'Вернуть доступ', exact: true })).toHaveCount(0);
    await parentPage.goto(`/lists/${listId}`);
    await expect(parentPage.getByRole('heading', { name: 'Проект «Атлас»', exact: true })).toBeVisible();
    await expect(parentPage.getByRole('button', { name: 'Новая задача', exact: true })).toBeVisible();
  } finally {
    await parentContext.close();
  }
});

test('ссылка родителя без сессии сначала отправляет на вход', async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL ?? 'http://127.0.0.1:4300';
  const ownerContext = await browser.newContext({ baseURL, locale: 'ru-RU' });
  const guestContext = await browser.newContext({ baseURL, locale: 'ru-RU' });
  try {
    const ownerPage = await ownerContext.newPage();
    await register(ownerPage, `redirect-owner.${runId}@example.test`);
    await ownerPage.getByRole('button', { name: 'Новый список', exact: true }).first().click();
    await ownerPage.getByLabel('Название списка').fill('Только после входа');
    await ownerPage.getByRole('button', { name: 'Создать список', exact: true }).click();
    const listId = new URL(ownerPage.url()).pathname.split('/').pop()!;
    await ownerPage.getByRole('link', { name: 'Настройки и ссылки', exact: true }).click();
    await ownerPage.getByRole('button', { name: 'Создать ссылку родителя', exact: true }).click();
    const parentUrl = (
      await ownerPage.locator('ul[aria-label="Ссылки-приглашения"] > li').filter({ hasText: 'Ссылка родителя' }).locator('code').textContent()
    )!.trim();

    const anonymousPage = await guestContext.newPage();
    await anonymousPage.goto(parentUrl);
    await expect(anonymousPage).toHaveURL(/\/login$/);
    await expect(anonymousPage.getByRole('heading', { name: /С возвращением/ })).toBeVisible();
    await expect(anonymousPage.getByText('Только после входа')).toHaveCount(0);
    const invitePath = new URL(parentUrl).pathname;
    await anonymousPage.goto(invitePath);
    await expect(anonymousPage).toHaveURL(/\/login$/);
    await expect(anonymousPage).not.toHaveURL(new RegExp(`/lists/${listId}$`));
  } finally {
    await ownerContext.close();
    await guestContext.close();
  }
});
