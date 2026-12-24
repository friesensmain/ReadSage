import { Alert } from '@/components/ui/feedback';
import { useTranslation } from '@/i18n';
import { importHasIssues } from '@/lib/importIssues';
import { cn } from '@/lib/utils';
import type { ImportStats } from '@/types';

/**
 * Warns about partial repository imports (failed blob downloads, truncated
 * trees). Compact mode is used in lists; detailed mode adds fallback/skipped
 * context and the individual failure messages.
 */
export function ImportIssuesAlert({
  stats,
  detailed = false,
  className,
}: {
  stats: ImportStats | null | undefined;
  detailed?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  if (!importHasIssues(stats)) return null;
  const failureCount = stats?.failure_count ?? stats?.failures?.length ?? 0;
  const failures = stats?.failures ?? [];
  return (
    <Alert variant="warning" title={t('importWarnings.title')} className={cn(className)}>
      <div className="space-y-1">
        {failureCount > 0 && <p>{t('importWarnings.failedFiles', { count: failureCount })}</p>}
        {stats?.truncated && <p>{t('importWarnings.truncated')}</p>}
        {detailed && stats?.import_method === 'blobs' && stats.fallback_reason && (
          <p>{t('importWarnings.fallback', { reason: stats.fallback_reason })}</p>
        )}
        {detailed && (stats?.skipped ?? 0) > 0 && (
          <p>{t('importWarnings.skipped', { count: stats?.skipped ?? 0 })}</p>
        )}
        {detailed && failures.length > 0 && (
          <ul className="list-disc space-y-0.5 pl-4 font-mono text-[11px]">
            {failures.slice(0, 5).map((failure) => (
              <li key={failure}>{failure}</li>
            ))}
          </ul>
        )}
      </div>
    </Alert>
  );
}
