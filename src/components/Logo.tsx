import { KeyRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import { cn } from '../lib/utils';

export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'relative inline-grid h-10 w-10 shrink-0 place-items-center rounded-[14px] bg-brand text-lime shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_8px_20px_-10px_rgba(28,91,70,0.8)]',
        className,
      )}
      aria-hidden="true"
    >
      <KeyRound size={20} strokeWidth={2.5} />
      <span className="absolute right-[7px] top-[7px] h-1.5 w-1.5 rounded-full bg-lime ring-2 ring-brand" />
    </span>
  );
}

export function Logo({
  variant = 'dark',
  className,
  to = '/',
}: {
  variant?: 'dark' | 'light';
  className?: string;
  to?: string;
}) {
  return (
    <Link
      to={to}
      className={cn(
        'inline-flex items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/40 focus-visible:ring-offset-2',
        variant === 'light' && 'focus-visible:ring-lime/60 focus-visible:ring-offset-brand',
        className,
      )}
      aria-label="Taskey — на главную"
    >
      <LogoMark />
      <span
        className={cn(
          'text-[21px] font-extrabold tracking-[-0.045em]',
          variant === 'light' ? 'text-white' : 'text-ink',
        )}
      >
        Taskey<span className="text-forest">.</span>
      </span>
    </Link>
  );
}
