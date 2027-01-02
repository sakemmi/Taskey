import { useState } from 'react';
import { LayoutGrid, LogOut } from 'lucide-react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { cn, getInitial } from '../lib/utils';
import { Logo } from './Logo';
import { ThemeToggle } from './ThemeToggle';

function navLinkClass({ isActive }: { isActive: boolean }): string {
  return cn(
    'inline-flex h-9 items-center gap-2 rounded-full px-4 text-[13px] font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30',
    isActive ? 'bg-ink text-paper shadow-sm' : 'text-ink-soft hover:bg-paper hover:text-ink',
  );
}

export function AppHeader() {
  const { user, logout } = useAuth();
  const { info } = useToast();
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logout();
      info('Вы вышли из аккаунта');
      navigate('/login', { replace: true });
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b border-line/70 bg-paper/85 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <Logo />

        <nav className="hidden items-center gap-1 rounded-full border border-line/80 bg-surface/80 p-1 md:flex" aria-label="Основная навигация">
          <NavLink to="/" end className={navLinkClass}>
            <LayoutGrid size={16} aria-hidden="true" />
            Мои списки
          </NavLink>
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2.5">
          <div className="hidden items-center gap-2.5 lg:flex">
            <span
              className="grid h-8 w-8 place-items-center rounded-full bg-forest-soft text-xs font-extrabold text-forest"
              aria-hidden="true"
            >
              {getInitial(user?.email ?? '')}
            </span>
            <span className="max-w-[210px] truncate text-[13px] font-medium text-ink-soft" title={user?.email}>
              {user?.email}
            </span>
          </div>
          <ThemeToggle />
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="inline-flex h-10 items-center gap-2 rounded-xl px-2.5 text-[13px] font-semibold text-ink-soft transition-colors hover:bg-surface hover:text-ink disabled:opacity-50 sm:px-3"
            aria-label="Выйти из аккаунта"
            title="Выйти из аккаунта"
          >
            <LogOut size={18} aria-hidden="true" className={loggingOut ? 'animate-pulse' : undefined} />
            <span className="hidden sm:inline">Выйти</span>
          </button>
        </div>
      </div>
    </header>
  );
}

export function AppLayout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main-content"
        className="sr-only z-[80] rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-paper focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Перейти к содержимому
      </a>
      <AppHeader />
      <main id="main-content" className="mx-auto w-full max-w-7xl flex-1 px-4 pb-14 pt-6 sm:px-6 sm:pt-8 lg:px-8">
        <Outlet />
      </main>
    </div>
  );
}
