import { existsSync, rmSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';

const requested = process.argv[2] ?? 'data/todo.db';
const dataDir = resolve(process.cwd(), 'data');
const target = resolve(process.cwd(), requested);

if (target !== dataDir && !target.startsWith(`${dataDir}${sep}`)) {
  console.error('Сброс разрешён только для файлов внутри папки data/.');
  process.exit(1);
}

let removed = 0;
for (const suffix of ['', '-wal', '-shm']) {
  const file = `${target}${suffix}`;
  if (existsSync(file)) {
    rmSync(file, { force: true });
    removed += 1;
  }
}

console.log(
  removed > 0
    ? `Локальная база данных удалена: ${relative(process.cwd(), target)}. При следующем запуске она будет создана заново.`
    : `Файл базы данных не найден: ${relative(process.cwd(), target)}. Ничего удалять не пришлось.`,
);
