import { Link } from 'react-router-dom';
import { FolderGit2, Plus } from 'lucide-react';
import { useActiveProject } from '@/hooks/queries';
import { Select } from '@/components/ui/input';
import { Spinner } from '@/components/ui/feedback';
import { useUiStore } from '@/stores/ui';
import { useTranslation } from '@/i18n';

/**
 * Selects the globally active project. Pages that operate on a repository use
 * this so the choice persists across Explorer, Studio and Auditor.
 */
export function ProjectPicker({ compact = false }: { compact?: boolean }) {
  const { projects, projectId, isLoading } = useActiveProject();
  const setActive = useUiStore((s) => s.setActiveProjectId);
  const { t } = useTranslation();

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
        <Spinner /> {t('common.loadingProjects')}
      </div>
    );
  }

  if (!projects.length) {
    return (
      <Link
        to="/projects?import=1"
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-[12px] font-medium text-foreground transition-colors hover:bg-secondary/70"
      >
        <Plus className="h-3.5 w-3.5" /> {t('common.importProject')}
      </Link>
    );
  }

  return (
    <div className={compact ? 'flex w-[240px] items-center gap-2' : 'flex flex-wrap items-center gap-2'}>
      <FolderGit2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <Select
        aria-label={t('common.activeProject')}
        className={compact ? '' : 'w-[280px]'}
        value={projectId ?? ''}
        onChange={(event) => setActive(event.target.value || null)}
      >
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </Select>
    </div>
  );
}
