import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  FileArchive,
  FileText,
  FolderGit2,
  FolderOpen,
  Github,
  Plus,
  Search,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { queryKeys } from '@/app/query';
import { useProjectsQuery } from '@/hooks/queries';
import { useUiStore, toast, toastError } from '@/stores/ui';
import { PageHeader, Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Dialog, ConfirmDialog } from '@/components/ui/dialog';
import { Alert, EmptyState, ErrorState, LoadingBlock, Spinner } from '@/components/ui/feedback';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { ScoreBadge } from '@/components/shared/StatusBadge';
import { importHasIssues } from '@/lib/importIssues';
import { formatBytes, formatNumber, sourceTypeLabel, timeAgo } from '@/lib/utils';
import { useTranslation } from '@/i18n';
import type { ProjectDetail, ProjectSummary } from '@/types';

type ImportTab = 'zip' | 'folder' | 'files' | 'github';

function SourceIcon({ source }: { source: ProjectSummary['source_type'] }) {
  if (source === 'github') return <Github className="h-4 w-4" />;
  if (source === 'zip') return <FileArchive className="h-4 w-4" />;
  if (source === 'folder') return <FolderOpen className="h-4 w-4" />;
  return <FileText className="h-4 w-4" />;
}

export function ProjectsPage() {
  const projects = useProjectsQuery();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [importOpen, setImportOpen] = useState(params.get('import') === '1');
  const [search, setSearch] = useState('');
  const [pendingDelete, setPendingDelete] = useState<ProjectSummary | null>(null);
  const setActiveProject = useUiStore((s) => s.setActiveProjectId);
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  useEffect(() => {
    if (params.get('import') === '1') {
      setImportOpen(true);
      params.delete('import');
      setParams(params, { replace: true });
    }
  }, [params, setParams]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = projects.data?.projects ?? [];
    if (!q) return list;
    return list.filter((p) => `${p.name} ${p.description ?? ''} ${p.primary_language ?? ''} ${p.source_url ?? ''}`.toLowerCase().includes(q));
  }, [projects.data, search]);

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteProject(id),
    onSuccess: (_data, id) => {
      toast({ title: t('projects.toast.deletedTitle'), description: t('projects.toast.deletedDescription'), variant: 'success' });
      if (useUiStore.getState().activeProjectId === id) setActiveProject(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
      setPendingDelete(null);
    },
    onError: (error) => toastError(error, t('projects.toast.deleteFailed')),
  });

  return (
    <div className="pb-10">
      <PageHeader
        icon={FolderGit2}
        title={t('nav.projects')}
        description={t('projects.description')}
        actions={
          <Button size="sm" onClick={() => setImportOpen(true)}>
            <Plus /> {t('projects.importProject')}
          </Button>
        }
      />
      <div className="space-y-4 px-6 py-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('projects.searchPlaceholder')} className="pl-8" />
          </div>
          <span className="text-[11.5px] text-muted-foreground">
            {projects.data
              ? t('projects.count', { shown: formatNumber(filtered.length), total: formatNumber(projects.data.projects.length) })
              : ''}
          </span>
        </div>

        {projects.isLoading && <LoadingBlock label={t('common.loadingProjects')} />}
        {projects.isError && <ErrorState message={(projects.error as Error).message} onRetry={() => void projects.refetch()} />}

        {projects.data && projects.data.projects.length === 0 && (
          <EmptyState
            icon={FolderGit2}
            title={t('projects.empty.title')}
            description={t('projects.empty.description')}
            action={
              <Button onClick={() => setImportOpen(true)}>
                <Plus /> {t('common.importProject')}
              </Button>
            }
          />
        )}

        {filtered.length > 0 && (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] border-collapse text-[12px]">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-left text-[10.5px] uppercase tracking-wide text-muted-foreground">
                    <th className="px-4 py-2 font-medium">{t('projects.table.project')}</th>
                    <th className="px-3 py-2 font-medium">{t('projects.table.source')}</th>
                    <th className="px-3 py-2 font-medium">{t('projects.table.language')}</th>
                    <th className="px-3 py-2 text-right font-medium">{t('projects.table.files')}</th>
                    <th className="px-3 py-2 text-right font-medium">{t('projects.table.docs')}</th>
                    <th className="px-3 py-2 text-right font-medium">{t('projects.table.audit')}</th>
                    <th className="px-3 py-2 font-medium">{t('projects.table.updated')}</th>
                    <th className="px-3 py-2 text-right font-medium">{t('projects.table.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((project) => (
                    <tr key={project.id} className="group border-b border-border/60 last:border-0 hover:bg-secondary/30">
                      <td className="max-w-[320px] px-4 py-2.5">
                        <button
                          type="button"
                          className="block w-full text-left"
                          onClick={() => {
                            setActiveProject(project.id);
                            navigate(`/projects/${project.id}`);
                          }}
                        >
                          <span className="flex items-center gap-1.5 truncate font-medium text-foreground group-hover:text-primary">
                            <span className="truncate">{project.name}</span>
                            {importHasIssues(project.import_stats) && (
                              <AlertTriangle
                                className="h-3.5 w-3.5 shrink-0 text-warning"
                                role="img"
                                aria-label={t('importWarnings.badge')}
                              />
                            )}
                          </span>
                          <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                            {project.description || project.analysis_summary || t('projects.noDescription')}
                          </span>
                        </button>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                          <SourceIcon source={project.source_type} />
                          {sourceTypeLabel(project.source_type)}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        {project.primary_language ? <Badge variant="secondary">{project.primary_language}</Badge> : <span className="text-muted-foreground">—</span>}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{formatNumber(project.file_count)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{formatNumber(project.document_count)}</td>
                      <td className="px-3 py-2.5 text-right">
                        <ScoreBadge score={project.latest_audit_score} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">{timeAgo(project.updated_at)}</td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title={t('projects.openProject')}
                            onClick={() => {
                              setActiveProject(project.id);
                              navigate(`/projects/${project.id}`);
                            }}
                          >
                            <ArrowRight />
                          </Button>
                          <Button variant="ghost" size="icon-sm" title={t('projects.deleteProject')} onClick={() => setPendingDelete(project)}>
                            <Trash2 className="text-destructive" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>

      <ImportProjectDialog open={importOpen} onOpenChange={setImportOpen} />

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title={t('projects.delete.title', { name: pendingDelete?.name ?? '' })}
        description={t('projects.delete.description')}
        confirmLabel={t('projects.deleteProject')}
        destructive
        loading={deleteMutation.isPending}
        onConfirm={() => pendingDelete && deleteMutation.mutate(pendingDelete.id)}
      />
    </div>
  );
}

function ImportProjectDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [tab, setTab] = useState<ImportTab>('zip');
  const [name, setName] = useState('');
  const [zipFile, setZipFile] = useState<File | null>(null);
  const [folderFiles, setFolderFiles] = useState<File[]>([]);
  const [looseFiles, setLooseFiles] = useState<File[]>([]);
  const [githubUrl, setGithubUrl] = useState('');
  const [branch, setBranch] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setActiveProject = useUiStore((s) => s.setActiveProjectId);
  const { t } = useTranslation();

  useEffect(() => {
    if (!open) return;
    setName('');
    setZipFile(null);
    setFolderFiles([]);
    setLooseFiles([]);
    setGithubUrl('');
    setBranch('');
  }, [open]);

  const mutation = useMutation({
    mutationFn: async (): Promise<ProjectDetail> => {
      if (tab === 'zip') {
        if (!zipFile) throw new ApiError(t('projects.importDialog.errors.chooseZip'), 'validation_error', 400);
        return (await api.importZip(zipFile, name.trim() || undefined)).project;
      }
      if (tab === 'folder') {
        if (!folderFiles.length) throw new ApiError(t('projects.importDialog.errors.chooseFolder'), 'validation_error', 400);
        const uploads = folderFiles.map((file) => ({ file, path: file.webkitRelativePath || file.name }));
        return (await api.importUploads(uploads, 'folder', name.trim() || undefined)).project;
      }
      if (tab === 'files') {
        if (!looseFiles.length) throw new ApiError(t('projects.importDialog.errors.chooseFiles'), 'validation_error', 400);
        const uploads = looseFiles.map((file) => ({ file, path: file.name }));
        return (await api.importUploads(uploads, 'files', name.trim() || undefined)).project;
      }
      if (!githubUrl.trim()) throw new ApiError(t('projects.importDialog.errors.enterGithubUrl'), 'validation_error', 400);
      return (await api.importGithub(githubUrl.trim(), branch.trim() || undefined)).project;
    },
    onSuccess: (project) => {
      toast({
        title: t('projects.toast.importedTitle'),
        description: t('projects.toast.importedDescription', {
          name: project.name,
          files: formatNumber(project.file_count),
          size: formatBytes(project.analysis?.repo.total_bytes ?? 0),
        }),
        variant: 'success',
      });
      setActiveProject(project.id);
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
      onOpenChange(false);
      navigate(`/projects/${project.id}`);
    },
    onError: (error) => toastError(error, t('projects.importFailed')),
  });

  const fileCount = tab === 'zip' ? (zipFile ? 1 : 0) : tab === 'folder' ? folderFiles.length : tab === 'files' ? looseFiles.length : githubUrl ? 1 : 0;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('projects.importDialog.title')}
      description={t('projects.importDialog.description')}
      size="lg"
      dismissible={!mutation.isPending}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={mutation.isPending}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => mutation.mutate()} loading={mutation.isPending} disabled={fileCount === 0}>
            <UploadCloud /> {mutation.isPending ? t('projects.importing') : t('projects.importProject')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-2 sm:grid-cols-[1fr_240px]">
          <div className="space-y-1.5">
            <Label htmlFor="import-name">{t('projects.importDialog.nameLabel')}</Label>
            <Input id="import-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('projects.importDialog.namePlaceholder')} />
          </div>
          <div className="space-y-1.5">
            <Label>{t('projects.importDialog.sourceLabel')}</Label>
            <div className="flex h-8 items-center gap-1.5 rounded-md border border-border bg-muted/40 px-2.5 text-[12px] text-muted-foreground">
              {tab === 'zip' && <FileArchive className="h-3.5 w-3.5" />}
              {tab === 'folder' && <FolderOpen className="h-3.5 w-3.5" />}
              {tab === 'files' && <FileText className="h-3.5 w-3.5" />}
              {tab === 'github' && <Github className="h-3.5 w-3.5" />}
              {tab === 'zip'
                ? t('source.zip')
                : tab === 'folder'
                  ? t('source.folder')
                  : tab === 'files'
                    ? t('projects.importDialog.source.selectedFiles')
                    : t('projects.importDialog.source.githubRepo')}
            </div>
          </div>
        </div>

        <Tabs value={tab} onValueChange={(v) => setTab(v as ImportTab)}>
          <TabsList>
            <TabsTrigger value="zip">
              <FileArchive className="h-3.5 w-3.5" /> {t('projects.importDialog.tab.zip')}
            </TabsTrigger>
            <TabsTrigger value="folder">
              <FolderOpen className="h-3.5 w-3.5" /> {t('projects.importDialog.tab.folder')}
            </TabsTrigger>
            <TabsTrigger value="files">
              <FileText className="h-3.5 w-3.5" /> {t('projects.importDialog.tab.files')}
            </TabsTrigger>
            <TabsTrigger value="github">
              <Github className="h-3.5 w-3.5" /> {t('projects.importDialog.tab.github')}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="zip" className="mt-3 space-y-2">
            <label
              className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/20 px-4 py-8 text-center transition-colors hover:border-primary/40 hover:bg-primary/5"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = Array.from(e.dataTransfer.files).find((f) => f.name.toLowerCase().endsWith('.zip'));
                if (file) setZipFile(file);
              }}
            >
              <UploadCloud className="h-7 w-7 text-muted-foreground" />
              <span className="text-[12.5px] font-medium">{zipFile ? zipFile.name : t('projects.importDialog.zip.choose')}</span>
              <span className="text-[11px] text-muted-foreground">
                {zipFile ? formatBytes(zipFile.size) : t('projects.importDialog.zip.hint')}
              </span>
              <input
                type="file"
                accept=".zip,application/zip"
                className="hidden"
                onChange={(e) => setZipFile(e.target.files?.[0] ?? null)}
              />
            </label>
          </TabsContent>

          <TabsContent value="folder" className="mt-3 space-y-2">
            <div className="rounded-lg border border-dashed border-border bg-muted/20 px-4 py-6 text-center">
              <FolderOpen className="mx-auto h-7 w-7 text-muted-foreground" />
              <p className="mt-2 text-[12.5px] font-medium">
                {folderFiles.length ? t('projects.importDialog.filesSelected', { count: formatNumber(folderFiles.length) }) : t('projects.importDialog.folder.choose')}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{t('projects.importDialog.folder.hint')}</p>
              <input
                ref={(element) => {
                  if (element) {
                    element.setAttribute('webkitdirectory', '');
                    element.setAttribute('directory', '');
                  }
                }}
                type="file"
                multiple
                className="mt-3 block w-full text-[11.5px] text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-[11.5px] file:text-foreground hover:file:bg-secondary/80"
                onChange={(e) => setFolderFiles(Array.from(e.target.files ?? []))}
              />
            </div>
          </TabsContent>

          <TabsContent value="files" className="mt-3">
            <div
              className={`rounded-lg border border-dashed px-4 py-8 text-center transition-colors ${
                dragActive ? 'border-primary/60 bg-primary/10' : 'border-border bg-muted/20'
              }`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                setLooseFiles(Array.from(e.dataTransfer.files));
              }}
            >
              <FileText className="mx-auto h-7 w-7 text-muted-foreground" />
              <p className="mt-2 text-[12.5px] font-medium">
                {looseFiles.length ? t('projects.importDialog.filesSelected', { count: formatNumber(looseFiles.length) }) : t('projects.importDialog.files.drop')}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{t('projects.importDialog.files.hint')}</p>
              <input
                type="file"
                multiple
                className="mt-3 block w-full text-[11.5px] text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-[11.5px] file:text-foreground hover:file:bg-secondary/80"
                onChange={(e) => setLooseFiles(Array.from(e.target.files ?? []))}
              />
            </div>
          </TabsContent>

          <TabsContent value="github" className="mt-3 space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="github-url">{t('projects.importDialog.github.urlLabel')}</Label>
              <Input
                id="github-url"
                value={githubUrl}
                onChange={(e) => setGithubUrl(e.target.value)}
                placeholder="https://github.com/owner/repository"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="github-branch">{t('projects.importDialog.github.branchLabel')}</Label>
              <Input
                id="github-branch"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder={t('projects.importDialog.github.branchPlaceholder')}
              />
            </div>
            <Alert variant="info" title={t('projects.importDialog.github.alertTitle')}>
              {t('projects.importDialog.github.alertBody')}
            </Alert>
          </TabsContent>
        </Tabs>

        {mutation.isError && <Alert variant="danger" title={t('projects.importFailed')}>{(mutation.error as Error).message}</Alert>}
        {mutation.isPending && (
          <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
            <Spinner /> {t('projects.importDialog.extracting')}
          </div>
        )}
      </div>
    </Dialog>
  );
}
