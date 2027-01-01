import { ArrowLeft, KeyRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import { buttonClasses } from '../components/Button';
import { Logo } from '../components/Logo';
import { ThemeToggle } from '../components/ThemeToggle';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

export function NotFoundPage() {
  useDocumentTitle('Страница не найдена');
  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center px-5 py-10 text-center">
      <div className="absolute right-4 top-4 sm:right-6 sm:top-6">
        <ThemeToggle />
      </div>
      <Logo />
      <p className="mt-12 select-none text-[96px] font-extrabold leading-none tracking-[-0.07em] text-forest/15 sm:text-[128px]">
        404
      </p>
      <h1 className="-mt-3 text-[30px] font-extrabold tracking-[-0.04em] text-ink sm:text-[38px]">
        Страница не найдена
      </h1>
      <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-ink-soft">
        Возможно, адрес изменился или в ссылке опечатка. Вернитесь к своим спискам или откройте
        доступ по ключу.
      </p>
      <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
        <Link to="/" className={buttonClasses('primary', 'md')}>
          <ArrowLeft size={16} aria-hidden="true" />
          К моим спискам
        </Link>
        <Link to="/access" className={buttonClasses('secondary', 'md')}>
          <KeyRound size={16} aria-hidden="true" />
          Ввести ключ
        </Link>
      </div>
    </div>
  );
}
