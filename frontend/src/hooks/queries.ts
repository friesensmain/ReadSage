import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { queryKeys } from '@/app/query';
import { useUiStore } from '@/stores/ui';
import type { ProjectSummary } from '@/types';

export function useHealthQuery() {
  return useQuery({ queryKey: queryKeys.health, queryFn: api.health, refetchInterval: 30_000 });
}

export function useStatsQuery() {
  return useQuery({ queryKey: queryKeys.stats, queryFn: api.catalogStats });
}

export function useProjectsQuery() {
  return useQuery({ queryKey: queryKeys.projects, queryFn: api.projects });
}

export function useTemplatesQuery() {
  return useQuery({ queryKey: queryKeys.templates, queryFn: api.templates, staleTime: 5 * 60_000 });
}

export function useDocTypesQuery() {
  return useQuery({ queryKey: queryKeys.docTypes, queryFn: api.docTypes, staleTime: 5 * 60_000 });
}

export function useProvidersQuery() {
  return useQuery({ queryKey: queryKeys.providers, queryFn: api.providers });
}

export function useSettingsQuery() {
  return useQuery({ queryKey: queryKeys.settings, queryFn: api.settings });
}

export function useGithubStatus() {
  return useQuery({ queryKey: queryKeys.githubStatus, queryFn: api.githubStatus });
}

/**
 * Resolves the globally active project, falling back to the first project and
 * keeping the persisted selection in sync. Returns `null` when nothing is imported.
 */
export function useActiveProject(): {
  projects: ProjectSummary[];
  project: ProjectSummary | null;
  projectId: string | null;
  isLoading: boolean;
  error: Error | null;
  refetch: () => void;
} {
  const activeId = useUiStore((s) => s.activeProjectId);
  const setActive = useUiStore((s) => s.setActiveProjectId);
  const query = useProjectsQuery();
  const projects = query.data?.projects ?? [];
  const project = projects.find((p) => p.id === activeId) ?? projects[0] ?? null;

  useEffect(() => {
    if (project && project.id !== activeId) setActive(project.id);
  }, [project, activeId, setActive]);

  return {
    projects,
    project,
    projectId: project?.id ?? null,
    isLoading: query.isLoading,
    error: (query.error as Error | null) ?? null,
    refetch: () => {
      void query.refetch();
    },
  };
}
