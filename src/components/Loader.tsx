import { LoaderCircle } from 'lucide-react';
import { cn } from '../lib/utils';
import { LogoMark } from './Logo';

export function Spinner({ className, label }: { className?: string; label?: string }) {
  return (
    <span className={cn('inline-flex items-center justify-center', className)} role="status">
      <LoaderCircle className="animate-spin text-forest" size={22} aria-hidden="true" />
      {label ? <span className="sr-only">{label}</span> : null}
    </span>
  );
}

export function FullPageLoader({ label = 'Загружаем Taskey…' }: { label?: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-paper px-6" role="status">
      <LogoMark className="h-12 w-12 rounded-2xl" />
      <LoaderCircle className="animate-spin text-forest" size={24} aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </div>
  );
}
