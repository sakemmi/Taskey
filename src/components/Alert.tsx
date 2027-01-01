import type { ReactNode } from 'react';
import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import { cn } from '../lib/utils';

type AlertTone = 'error' | 'info' | 'success' | 'warning';

const tones: Record<AlertTone, string> = {
  error: 'border-danger/20 bg-danger-soft text-danger',
  info: 'border-blue/15 bg-blue-soft text-blue',
  success: 'border-forest/15 bg-forest-soft text-forest-dark',
  warning: 'border-sun/30 bg-sun-soft text-sun-strong',
};

const icons: Record<AlertTone, typeof Info> = {
  error: CircleAlert,
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
};

export function Alert({
  tone = 'error',
  children,
  className,
}: {
  tone?: AlertTone;
  children: ReactNode;
  className?: string;
}) {
  const Icon = icons[tone];
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-[13px] font-medium leading-relaxed',
        tones[tone],
        className,
      )}
    >
      <Icon size={17} strokeWidth={2.2} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
