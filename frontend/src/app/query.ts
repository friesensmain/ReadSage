import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: (failureCount, error) => {
        const status = (error as { status?: number } | null)?.status;
        // Never retry client errors (validation, conflicts, missing config).
        if (typeof status === 'number' && status >= 400 && status < 500) return false;
        return failureCount < 2;
      },
      refetchOnWindowFocus: false,
    },
    mutations: {
      retry: false,
    },
  },
});

export const queryKeys = {
  health: ['health'] as const,
  stats: ['catalog-stats'] as const,
  templates: ['templates'] as const,
  docTypes: ['doc-types'] as const,
  providers: ['providers'] as const,
  projects: ['projects'] as const,
  project: (id: string) => ['projects', id] as const,
  tree: (id: string, flat: boolean) => ['projects', id, 'tree', flat] as const,
  file: (id: string, path: string) => ['projects', id, 'file', path] as const,
  analysis: (id: string) => ['projects', id, 'analysis'] as const,
  projectDocuments: (id: string) => ['projects', id, 'documents'] as const,
  audits: (id: string) => ['projects', id, 'audits'] as const,
  document: (id: string) => ['documents', id] as const,
  history: (params: Record<string, unknown>) => ['history', params] as const,
  githubStatus: ['github', 'status'] as const,
  githubRepos: ['github', 'repos'] as const,
  settings: ['settings'] as const,
};
