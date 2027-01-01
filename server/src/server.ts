import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createSmtpMailer } from './mailer.js';

loadEnv({ quiet: true });

const config = loadConfig();
const mailer = config.smtp ? createSmtpMailer(config.smtp) : null;
const staticDir = existsSync(join(process.cwd(), 'dist', 'index.html'))
  ? join(process.cwd(), 'dist')
  : null;

if (config.nodeEnv === 'production' && !mailer) {
  console.warn('SMTP не настроен: восстановление пароля по email недоступно.');
}
if (config.nodeEnv === 'production' && !staticDir) {
  console.warn('Папка dist не найдена: выполните npm run build перед запуском production-сервера.');
}

const instance = createApp({
  dbPath: config.dbPath,
  appSecret: config.appSecret,
  nodeEnv: config.nodeEnv,
  appUrl: config.appUrl,
  cookieSecure: config.cookieSecure,
  trustProxy: config.trustProxy,
  mailer,
  staticDir,
});

const server = instance.app.listen(config.port, config.host, () => {
  console.log(`Taskey API и веб-интерфейс: http://${config.host}:${config.port}`);
  console.log(`База данных: ${config.dbPath}`);
  if (!staticDir) {
    console.log('Режим разработки: интерфейс открывается на http://localhost:5173');
  }
});

server.on('error', (error) => {
  console.error('Не удалось запустить сервер:', error);
  instance.close();
  process.exitCode = 1;
});

let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\nПолучен ${signal}, завершаем работу...`);
  const forceTimer = setTimeout(() => process.exit(1), 5000);
  forceTimer.unref();
  server.close(() => {
    instance.close();
    clearTimeout(forceTimer);
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
