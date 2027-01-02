import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { buttonClasses } from './Button';
import { Logo } from './Logo';
import { ThemeToggle } from './ThemeToggle';

export function PublicShell({
  children,
  backTo,
}: {
  children: ReactNode;
  backTo?: string;
}) {
  const { user } = useAuth();
  const location = useLocation();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-paper/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <Logo />
          <div className="flex items-center gap-2">
            <ThemeToggle />
            {user ? (
              <Link to="/" className={buttonClasses('secondary', 'sm')}>
                Мои списки
              </Link>
            ) : (
              <Link
                to="/login"
                state={{ from: backTo ?? location.pathname }}
                className={buttonClasses('primary', 'sm')}
              >
                Войти
              </Link>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-14 pt-6 sm:px-6 sm:pt-8">{children}</main>
      <footer className="px-4 pb-6 text-center text-xs text-ink-faint">
        © {new Date().getFullYear()} Taski. Задачи по ссылке.
      </footer>
    </div>
  );
}
