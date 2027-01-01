import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['server/tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30000,
    hookTimeout: 30000,
    fileParallelism: false,
    // В ограниченных окружениях spawn дочерних процессов может быть запрещён —
    // worker threads работают без него и не требуют внешних сервисов.
    pool: 'threads',
  },
});
