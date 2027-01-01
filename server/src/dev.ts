import { config as loadEnv } from 'dotenv';
import { createServer as createViteServer } from 'vite';
import type { ViteDevServer } from 'vite';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createSmtpMailer } from './mailer.js';

loadEnv({ quiet: true });

const config = loadConfig();
const mailer = config.smtp ? createSmtpMailer(config.smtp) : null;
const vitePort = Number(process.env.VITE_PORT?.trim() || 5173);
const apiHostForProxy =
  config.host === '0.0.0.0' || config.host === '::' ? '127.0.0.1' : config.host;

const instance = createApp({
  dbPath: config.dbPath,
  appSecret: config.appSecret,
  nodeEnv: config.nodeEnv,
  appUrl: config.appUrl,
  cookieSecure: config.cookieSecure,
  trustProxy: config.trustProxy,
  mailer,
  staticDir: null,
});

const apiServer = instance.app.listen(config.port, config.host, () => {
  console.log(`Taskey API: http://${config.host}:${config.port}`);
  console.log(`База данных: ${config.dbPath}`);
});

let viteServer: ViteDevServer | null = null;
let shuttingDown = false;

async function shutdown(signal: string, exitCode = 0): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\nПолучен ${signal}, завершаем работу...`);
  const forceTimer = setTimeout(() => process.exit(1), 5000);
  forceTimer.unref();
  try {
    if (viteServer) await viteServer.close();
  } catch {
    // Vite уже мог быть остановлен при ошибке старта.
  }
  apiServer.close(() => {
    try {
      instance.close();
    } catch {
      // Соединение с БД уже закрыто.
    }
    clearTimeout(forceTimer);
    process.exit(exitCode);
  });
}

apiServer.on('error', (error) => {
  console.error('Не удалось запустить API:', error);
  void shutdown('ERROR', 1);
});

try {
  viteServer = await createViteServer({
    server: {
      host: '127.0.0.1',
      port: vitePort,
      strictPort: true,
      proxy: {
        '/api': {
          target: `http://${apiHostForProxy}:${config.port}`,
          changeOrigin: false,
        },
      },
    },
  });
  await viteServer.listen();
  console.log(`Taskey Web: http://localhost:${vitePort}`);
  console.log('Режим разработки: Vite HMR + API в одном процессе.');
} catch (error) {
  console.error('Не удалось запустить Vite dev server:', error);
  await shutdown('ERROR', 1);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
