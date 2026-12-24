import type { ImportStats } from '@/types';

/** True when an import finished with missing files or a truncated tree. */
export function importHasIssues(stats: ImportStats | null | undefined): boolean {
  if (!stats) return false;
  return Boolean(
    stats.partial || stats.truncated || (stats.failure_count ?? 0) > 0 || (stats.failures?.length ?? 0) > 0,
  );
}
