import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  accent,
  className,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: LucideIcon;
  accent?: 'primary' | 'accent' | 'success' | 'warning';
  className?: string;
}) {
  const accentClass =
    accent === 'accent'
      ? 'text-accent border-accent/25 bg-accent/10'
      : accent === 'success'
        ? 'text-success border-success/25 bg-success/10'
        : accent === 'warning'
          ? 'text-warning border-warning/25 bg-warning/10'
          : 'text-primary border-primary/25 bg-primary/10';
  return (
    <div className={cn('flex items-start justify-between gap-3 rounded-lg border border-border bg-panel px-4 py-3.5', className)}>
      <div className="min-w-0">
        <p className="mono-label">{label}</p>
        <p className="mt-1.5 text-2xl font-semibold leading-none tabular-nums tracking-tight">{value}</p>
        {hint && <p className="mt-1.5 truncate text-[11.5px] text-muted-foreground">{hint}</p>}
      </div>
      {Icon && (
        <div className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-md border', accentClass)}>
          <Icon className="h-4 w-4" />
        </div>
      )}
    </div>
  );
}

export function KeyValue({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border/60 py-1.5 last:border-0">
      <span className="shrink-0 text-[11.5px] text-muted-foreground">{label}</span>
      <span className="min-w-0 truncate text-right text-[12px] font-medium">{value}</span>
    </div>
  );
}
