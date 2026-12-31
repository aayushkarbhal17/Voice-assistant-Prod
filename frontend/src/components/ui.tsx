import type { ButtonHTMLAttributes, ReactNode } from 'react';

export interface PageHeaderProps {
  eyebrow: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}

export function PageHeader({ eyebrow, title, description, actions }: PageHeaderProps) {
  return (
    <header className="flex flex-col gap-4 border-b border-[#DDD1C2] pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="font-mono text-[11px] font-medium uppercase tracking-[0.16em] text-[#A34B3D]">
          {eyebrow}
        </p>
        <h1 className="mt-1 font-serif text-2xl font-semibold tracking-tight text-[#24221F] sm:text-3xl">
          {title}
        </h1>
        {description && (
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[#5E5C54]">{description}</p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2.5 sm:shrink-0">{actions}</div>
      )}
    </header>
  );
}

type ButtonVariant = 'primary' | 'accent' | 'secondary' | 'danger' | 'ghost';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'border border-[#24221F] bg-[#24221F] text-[#F1EDE5] hover:bg-[#3A3732] hover:border-[#3A3732]',
  accent:
    'border border-[#A34B3D] bg-[#A34B3D] text-[#FFFFFF] hover:bg-[#8C3D31] hover:border-[#8C3D31]',
  secondary:
    'border border-[#DDD1C2] bg-[#FFFFFF] text-[#24221F] hover:border-[#24221F] hover:bg-[#F7F4EE]',
  danger:
    'border border-[#A34B3D]/45 bg-[#FFFFFF] text-[#A34B3D] hover:bg-[#A34B3D] hover:text-[#FFFFFF] hover:border-[#A34B3D]',
  ghost:
    'border border-transparent bg-transparent text-[#5E5C54] hover:bg-[#F7F4EE] hover:text-[#24221F]',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'min-h-[34px] px-3 py-1.5 text-xs',
  md: 'min-h-[38px] px-3.5 py-2 text-xs',
  lg: 'min-h-[44px] px-5 py-2.5 text-sm',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  fullWidth = false,
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-[4px] font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45 ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...props}
    />
  );
}

export function Panel({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-[6px] border border-[#DDD1C2] bg-[#FFFFFF] shadow-[0_1px_2px_rgba(36,34,31,0.04)] ${className}`}
    >
      {children}
    </section>
  );
}

export function AlertBanner({
  tone = 'info',
  children,
  onDismiss,
}: {
  tone?: 'info' | 'success' | 'error' | 'warning';
  children: ReactNode;
  onDismiss?: () => void;
}) {
  const styles =
    tone === 'error'
      ? 'border-[#A34B3D]/60 bg-[#A34B3D]/8 text-[#8C3D31]'
      : tone === 'warning'
        ? 'border-[#C9B9A5] bg-[#F7F4EE] text-[#24221F]'
        : tone === 'success'
          ? 'border-[#24221F]/30 bg-[#FFFFFF] text-[#24221F]'
          : 'border-[#DDD1C2] bg-[#FFFFFF] text-[#24221F]';

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex items-start justify-between gap-3 rounded-[6px] border px-4 py-3 text-xs leading-relaxed shadow-[0_1px_2px_rgba(36,34,31,0.03)] ${styles}`}
    >
      <div className="min-w-0 flex-1">{children}</div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="shrink-0 font-mono text-[10px] uppercase tracking-wider opacity-70 hover:opacity-100"
        >
          Dismiss
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[6px] border border-dashed border-[#C9B9A5] bg-[#F7F4EE]/70 px-6 py-12 text-center">
      {icon && <div className="mb-3 text-[#76736A]">{icon}</div>}
      <p className="font-serif text-xl font-semibold text-[#24221F]">{title}</p>
      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#5E5C54]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export const INPUT_CLASS =
  'w-full min-h-[38px] rounded-[4px] border border-[#DDD1C2] bg-[#FFFFFF] px-3 py-2 text-sm sm:text-xs text-[#24221F] placeholder:text-[#76736A] transition-colors duration-150 focus:border-[#24221F] focus:outline-none disabled:bg-[#F7F4EE] disabled:opacity-60';

export const SELECT_CLASS =
  'w-full min-h-[38px] rounded-[4px] border border-[#DDD1C2] bg-[#FFFFFF] px-3 py-2 text-sm sm:text-xs text-[#24221F] transition-colors duration-150 focus:border-[#24221F] focus:outline-none disabled:bg-[#F7F4EE] disabled:opacity-60';

export const LABEL_CLASS =
  'block font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-[#5E5C54]';
