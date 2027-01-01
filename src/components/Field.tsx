import { useState } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '../lib/utils';

export const inputClass =
  'h-12 w-full rounded-xl border border-line bg-surface px-4 text-[15px] text-ink shadow-[0_1px_2px_rgba(23,35,29,0.03)] outline-none transition-all duration-200 placeholder:text-ink-faint/70 hover:border-line-strong focus:border-forest/50 focus:ring-4 focus:ring-forest/[0.08] disabled:cursor-not-allowed disabled:bg-paper disabled:text-ink-faint aria-[invalid=true]:border-danger/60 aria-[invalid=true]:focus:ring-danger/10';

export const textareaClass =
  'min-h-[116px] w-full resize-y rounded-xl border border-line bg-surface px-4 py-3 text-[15px] leading-relaxed text-ink shadow-[0_1px_2px_rgba(23,35,29,0.03)] outline-none transition-all duration-200 placeholder:text-ink-faint/70 hover:border-line-strong focus:border-forest/50 focus:ring-4 focus:ring-forest/[0.08]';

export const selectClass =
  'h-11 w-full rounded-xl border border-line bg-surface pl-3 pr-8 text-sm font-medium text-ink outline-none transition-all duration-200 hover:border-line-strong focus:border-forest/50 focus:ring-4 focus:ring-forest/[0.08]';

export function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
  className,
  labelAction,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: string;
  children: ReactNode;
  className?: string;
  labelAction?: ReactNode;
}) {
  return (
    <div className={className}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <label htmlFor={htmlFor} className="text-[13px] font-semibold text-ink">
          {label}
        </label>
        {labelAction}
      </div>
      {children}
      {error ? (
        <p className="mt-1.5 text-[13px] text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-xs leading-relaxed text-ink-faint">{hint}</p>
      ) : null}
    </div>
  );
}

interface PasswordInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  wrapperClassName?: string;
}

export function PasswordInput({ className, wrapperClassName, ...props }: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  return (
    <div className={cn('relative', wrapperClassName)}>
      <input {...props} type={visible ? 'text' : 'password'} className={cn(inputClass, 'pr-12', className)} />
      <button
        type="button"
        onClick={() => setVisible((current) => !current)}
        className="absolute right-1.5 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-ink-faint transition-colors hover:bg-paper hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/30"
        aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
        title={visible ? 'Скрыть пароль' : 'Показать пароль'}
      >
        {visible ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  );
}
