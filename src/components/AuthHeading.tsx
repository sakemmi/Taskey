import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export function AuthHeading({
  icon: Icon,
  eyebrow,
  title,
  subtitle,
}: {
  icon: LucideIcon;
  eyebrow: string;
  title: ReactNode;
  subtitle: ReactNode;
}) {
  return (
    <div className="mb-8">
      <div className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-ink-soft shadow-[0_1px_2px_rgba(23,35,29,0.03)]">
        <Icon size={14} strokeWidth={2.4} className="text-forest" aria-hidden="true" />
        {eyebrow}
      </div>
      <h1 className="mt-5 text-[32px] font-extrabold leading-[1.1] tracking-[-0.04em] text-ink sm:text-[38px]">
        {title}
      </h1>
      <p className="mt-3.5 text-[15px] leading-relaxed text-ink-soft">{subtitle}</p>
    </div>
  );
}
