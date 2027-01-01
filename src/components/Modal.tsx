import { useEffect, useId, useRef } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '../lib/utils';

type ModalSize = 'sm' | 'md' | 'lg';

const sizeClasses: Record<ModalSize, string> = {
  sm: 'modal--sm',
  md: 'modal--md',
  lg: 'modal--lg',
};

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: ModalSize;
  preventClose?: boolean;
  children?: ReactNode;
  footer?: ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  description,
  size = 'md',
  preventClose = false,
  children,
  footer,
}: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  const handleCancel = (event: React.SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    if (!preventClose) onClose();
  };

  const handleBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget && !preventClose) onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className={cn('modal', sizeClasses[size])}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={handleCancel}
      onClick={handleBackdropClick}
    >
      <div className="flex items-start justify-between gap-4 px-6 pb-2 pt-6 sm:px-7 sm:pt-7">
        <div className="min-w-0">
          <h2 id={titleId} className="text-xl font-extrabold tracking-[-0.025em] text-ink">
            {title}
          </h2>
          {description && (
            <p id={descriptionId} className="mt-2 text-sm leading-relaxed text-ink-soft">
              {description}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => !preventClose && onClose()}
          disabled={preventClose}
          className="-mr-1 -mt-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-ink-faint transition-colors hover:bg-paper hover:text-ink disabled:pointer-events-none disabled:opacity-40"
          aria-label="Закрыть окно"
        >
          <X size={19} />
        </button>
      </div>
      {children !== undefined && children !== null && (
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4 sm:px-7">{children}</div>
      )}
      {footer && (
        <div className="flex flex-col-reverse gap-2 border-t border-line/70 bg-paper/50 px-6 py-4 sm:flex-row sm:justify-end sm:px-7">
          {footer}
        </div>
      )}
    </dialog>
  );
}
