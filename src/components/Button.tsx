import type { ButtonHTMLAttributes } from 'react';
import { LoaderCircle } from 'lucide-react';
import { cn } from '../lib/utils';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'danger'
  | 'soft'
  | 'lime'
  | 'glass'
  | 'danger-ghost';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

const base =
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl font-semibold transition-all duration-200 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-surface';

const variants: Record<ButtonVariant, string> = {
  primary:
    'bg-brand text-white shadow-[0_12px_24px_-14px_rgba(28,91,70,0.9)] hover:bg-brand-dark focus-visible:ring-forest/40',
  secondary:
    'border border-line bg-surface text-ink hover:border-forest/25 hover:bg-forest-soft/40 focus-visible:ring-forest/30',
  ghost: 'text-ink-soft hover:bg-ink/[0.06] hover:text-ink focus-visible:ring-forest/30',
  danger: 'bg-danger-solid text-white hover:bg-danger-solid/90 focus-visible:ring-danger/30',
  soft: 'bg-forest-soft text-forest hover:bg-forest/15 focus-visible:ring-forest/30',
  lime: 'bg-lime text-on-lime shadow-[0_16px_32px_-18px_rgba(217,242,124,0.8)] hover:bg-[#e6fa97] focus-visible:ring-lime/70 focus-visible:ring-offset-brand',
  glass:
    'border border-white/15 bg-white/[0.07] text-white hover:bg-white/[0.13] focus-visible:ring-lime/60 focus-visible:ring-offset-brand',
  'danger-ghost': 'text-danger hover:bg-danger-soft focus-visible:ring-danger/30',
};

const sizes: Record<ButtonSize, string> = {
  sm: 'h-9 gap-1.5 rounded-[10px] px-3 text-[13px]',
  md: 'h-11 px-4 text-sm',
  lg: 'h-12 px-5 text-[15px]',
  icon: 'h-10 w-10 p-0',
};

export function buttonClasses(
  variant: ButtonVariant = 'primary',
  size: ButtonSize = 'md',
  className?: string,
): string {
  return cn(base, variants[variant], sizes[size], className);
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  className,
  children,
  disabled,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClasses(variant, size, className)}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}
