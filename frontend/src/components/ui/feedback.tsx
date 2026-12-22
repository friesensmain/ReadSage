import * as React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Loader2, XCircle, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useUiStore, type ToastVariant } from '@/stores/ui';
import { useTranslation } from '@/i18n';
import { Button } from './button';

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('h-4 w-4 animate-spin text-muted-foreground', className)} aria-hidden />;
}

export function LoadingBlock({ label, className }: { label?: string; className?: string }) {
  const { t } = useTranslation();
  return (
    <div className={cn('flex items-center justify-center gap-2 py-10 text-[12.5px] text-muted-foreground', className)} role="status">
      <Spinner />
      {label ?? t('common.loading')}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 px-6 py-10 text-center', className)}>
      {Icon && (
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-panel text-muted-foreground">
          <Icon className="h-5 w-5" />
        </div>
      )}
      <p className="text-[13.5px] font-medium">{title}</p>
      {description && <p className="mt-1 max-w-md text-[12px] text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-[12.5px]" role="alert">
      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-destructive">{t('common.somethingWentWrong')}</p>
        <p className="mt-0.5 break-words text-foreground/90">{message}</p>
      </div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      )}
    </div>
  );
}

type AlertVariant = 'info' | 'success' | 'warning' | 'danger';
const alertStyles: Record<AlertVariant, { box: string; icon: string; Icon: LucideIcon }> = {
  info: { box: 'border-info/30 bg-info/10', icon: 'text-info', Icon: Info },
  success: { box: 'border-success/30 bg-success/10', icon: 'text-success', Icon: CheckCircle2 },
  warning: { box: 'border-warning/30 bg-warning/10', icon: 'text-warning', Icon: AlertTriangle },
  danger: { box: 'border-destructive/30 bg-destructive/10', icon: 'text-destructive', Icon: AlertCircle },
};

export function Alert({
  variant = 'info',
  title,
  children,
  className,
}: {
  variant?: AlertVariant;
  title?: string;
  children?: React.ReactNode;
  className?: string;
}) {
  const style = alertStyles[variant];
  return (
    <div className={cn('flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-[12.5px]', style.box, className)} role="note">
      <style.Icon className={cn('mt-0.5 h-4 w-4 shrink-0', style.icon)} />
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className={cn('text-foreground/85', title && 'mt-0.5')}>{children}</div>}
      </div>
    </div>
  );
}

export function Progress({ value, className, indicatorClassName }: { value: number; className?: string; indicatorClassName?: string }) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-muted', className)} role="progressbar" aria-valuenow={Math.round(clamped)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn('h-full rounded-full bg-primary transition-[width] duration-300', indicatorClassName)} style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function ScoreRing({ score, size = 84, label }: { score: number; size?: number; label?: string }) {
  const radius = (size - 10) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const offset = circumference * (1 - clamped / 100);
  const stroke = clamped >= 85 ? 'hsl(var(--success))' : clamped >= 65 ? 'hsl(var(--warning))' : 'hsl(var(--destructive))';
  const { t } = useTranslation();
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }} role="img" aria-label={t('common.qualityScore', { score: clamped })}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="hsl(var(--muted))" strokeWidth={7} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={stroke}
          strokeWidth={7}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 500ms ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-xl font-semibold leading-none tabular-nums">{Math.round(clamped)}</span>
        {label && <span className="mt-1 text-[10px] uppercase tracking-wide text-muted-foreground">{label}</span>}
      </div>
    </div>
  );
}

export function Separator({ className }: { className?: string }) {
  return <div className={cn('h-px w-full bg-border', className)} role="separator" />;
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground">{children}</kbd>;
}

const toastStyles: Record<ToastVariant, { border: string; Icon: LucideIcon; icon: string }> = {
  default: { border: 'border-border', Icon: Info, icon: 'text-muted-foreground' },
  success: { border: 'border-success/40', Icon: CheckCircle2, icon: 'text-success' },
  error: { border: 'border-destructive/50', Icon: XCircle, icon: 'text-destructive' },
  warning: { border: 'border-warning/40', Icon: AlertTriangle, icon: 'text-warning' },
  info: { border: 'border-info/40', Icon: Info, icon: 'text-info' },
};

export function Toaster() {
  const toasts = useUiStore((s) => s.toasts);
  const dismiss = useUiStore((s) => s.dismissToast);
  const { t } = useTranslation();
  if (!toasts.length) return null;
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[70] flex w-[min(380px,92vw)] flex-col gap-2" aria-live="polite">
      {toasts.map((toast) => {
        const style = toastStyles[toast.variant];
        return (
          <div
            key={toast.id}
            role={toast.variant === 'error' ? 'alert' : 'status'}
            className={cn('pointer-events-auto flex items-start gap-2.5 rounded-lg border bg-panel px-3.5 py-3 text-[12.5px] shadow-xl animate-slide-in', style.border)}
          >
            <style.Icon className={cn('mt-0.5 h-4 w-4 shrink-0', style.icon)} />
            <div className="min-w-0 flex-1">
              <p className="font-medium leading-snug">{toast.title}</p>
              {toast.description && <p className="mt-0.5 break-words text-[12px] text-muted-foreground">{toast.description}</p>}
            </div>
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground"
              onClick={() => dismiss(toast.id)}
              aria-label={t('common.dismissNotification')}
            >
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}
