import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  File as FileIcon,
  FileCode2,
  Folder,
  FolderOpen,
  FolderGit2,
  Search,
  Wand2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { queryKeys } from '@/app/query';
import { useActiveProject } from '@/hooks/queries';
import { PageHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button, LinkButton } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { EmptyState, ErrorState, LoadingBlock, Spinner } from '@/components/ui/feedback';
import { ProjectPicker } from '@/components/shared/ProjectPicker';
import { CodeEditor } from '@/components/shared/CodeEditor';
import { copyToClipboard, fileLanguageFromPath, formatBytes, formatNumber } from '@/lib/utils';
import { toast } from '@/stores/ui';
import { useTranslation } from '@/i18n';
import type { FlatFile, TreeNode } from '@/types';

function flatten(nodes: TreeNode[], acc: FlatFile[] = []): FlatFile[] {
  for (const node of nodes) {
    if (node.type === 'file') {
      acc.push({ path: node.path, size: node.size ?? 0, language: node.language ?? null, is_binary: Boolean(node.is_binary) });
    } else if (node.children) {
      flatten(node.children, acc);
    }
  }
  return acc;
}

function TreeRow({
  node,
  depth,
  selected,
  onSelect,
}: {
  node: TreeNode;
  depth: number;
  selected: string | null;
  onSelect: (node: TreeNode) => void;
}) {
  const [open, setOpen] = useState(depth < 1);
  const isDir = node.type === 'dir';
  const active = selected === node.path;
  return (
    <div>
      <button
        type="button"
        onClick={() => (isDir ? setOpen((o) => !o) : onSelect(node))}
        className={`flex w-full items-center gap-1.5 rounded px-1.5 py-[3px] text-left text-[11.5px] transition-colors ${
          active ? 'bg-primary/15 text-foreground ring-1 ring-inset ring-primary/25' : 'text-foreground/80 hover:bg-secondary/60'
        } ${node.is_binary ? 'opacity-60' : ''}`}
        style={{ paddingLeft: `${depth * 12 + 6}px` }}
        title={node.path}
      >
        {isDir ? (
          <>
            {open ? <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" /> : <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" />}
            {open ? <FolderOpen className="h-3.5 w-3.5 shrink-0 text-warning" /> : <Folder className="h-3.5 w-3.5 shrink-0 text-warning" />}
          </>
        ) : (
          <>
            <span className="w-3 shrink-0" />
            <FileIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          </>
        )}
        <span className="truncate">{node.name}</span>
      </button>
      {isDir && open && node.children?.map((child) => (
        <TreeRow key={child.path} node={child} depth={depth + 1} selected={selected} onSelect={onSelect} />
      ))}
    </div>
  );
}

export function ExplorerPage() {
  const { t } = useTranslation();
  const { project, projectId, isLoading } = useActiveProject();
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // A selected file path or search from one repository must not carry over to
  // another repository when the active project changes.
  useEffect(() => {
    setSelectedPath(null);
    setSearch('');
  }, [projectId]);

  const treeQuery = useQuery({
    queryKey: queryKeys.tree(projectId ?? '', false),
    queryFn: () => api.tree(projectId ?? ''),
    enabled: Boolean(projectId),
  });

  const flat = useMemo(() => (treeQuery.data?.tree ? flatten(treeQuery.data.tree) : []), [treeQuery.data]);
  const activePath = useMemo(
    () => (selectedPath && flat.some((file) => file.path === selectedPath) ? selectedPath : null),
    [flat, selectedPath],
  );

  const fileQuery = useQuery({
    queryKey: queryKeys.file(projectId ?? '', activePath ?? ''),
    queryFn: () => api.file(projectId ?? '', activePath ?? ''),
    enabled: Boolean(projectId && activePath),
  });
  const searchResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return flat.filter((file) => file.path.toLowerCase().includes(q)).slice(0, 120);
  }, [flat, search]);

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        icon={FolderGit2}
        title={t('explorer.title')}
        description={t('explorer.description')}
        actions={
          <>
            <ProjectPicker />
            {projectId && (
              <LinkButton variant="outline" size="sm" to="/studio">
                <Wand2 /> {t('explorer.actions.generateDocs')}
              </LinkButton>
            )}
          </>
        }
      />

      {isLoading && <LoadingBlock label={t('explorer.loadingWorkspace')} />}
      {!isLoading && !projectId && (
        <div className="p-6">
          <EmptyState icon={FolderGit2} title={t('explorer.empty.title')} description={t('explorer.empty.description')} />
        </div>
      )}

      {projectId && (
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)]">
          <div className="flex min-h-0 flex-col border-b border-border lg:border-b-0 lg:border-r">
            <div className="border-b border-border p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('explorer.search.placeholder')} className="pl-8" aria-label={t('explorer.search.ariaLabel')} />
              </div>
              <p className="mt-1.5 text-[10.5px] text-muted-foreground">
                {treeQuery.data ? t('explorer.indexedFiles', { count: formatNumber(flat.length) }) : treeQuery.isLoading ? t('explorer.indexing') : '—'}
              </p>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
              {treeQuery.isLoading && <LoadingBlock label={t('explorer.buildingTree')} />}
              {treeQuery.isError && <div className="p-2"><ErrorState message={(treeQuery.error as Error).message} onRetry={() => void treeQuery.refetch()} /></div>}
              {search.trim() ? (
                searchResults.length === 0 ? (
                  <p className="px-2 py-4 text-center text-[11.5px] text-muted-foreground">{t('explorer.noMatches', { query: search })}</p>
                ) : (
                  searchResults.map((file) => (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => setSelectedPath(file.path)}
                      className={`flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-[11px] ${
                        activePath === file.path ? 'bg-primary/15 text-foreground' : 'text-foreground/80 hover:bg-secondary/60'
                      }`}
                    >
                      <FileCode2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <span className="truncate font-mono">{file.path}</span>
                    </button>
                  ))
                )
              ) : (
                treeQuery.data?.tree?.map((node) => (
                  <TreeRow
                    key={node.path}
                    node={node}
                    depth={0}
                    selected={activePath}
                    onSelect={(selected) => setSelectedPath(selected.path)}
                  />
                ))
              )}
            </div>
          </div>

          <div className="flex min-h-0 flex-col">
            {!activePath && (
              <div className="flex flex-1 items-center justify-center p-6">
                <EmptyState icon={FileCode2} title={t('explorer.selectFile.title')} description={t('explorer.selectFile.description')} className="max-w-lg" />
              </div>
            )}
            {activePath && (
              <>
                <div className="flex flex-wrap items-center gap-2 border-b border-border bg-panel/50 px-4 py-2">
                  <code className="min-w-0 flex-1 truncate font-mono text-[11.5px]">{activePath}</code>
                  {fileQuery.data && (
                    <>
                      <Badge variant="outline">{fileQuery.data.language ?? fileLanguageFromPath(activePath)}</Badge>
                      <span className="text-[10.5px] text-muted-foreground">{formatBytes(fileQuery.data.size)}</span>
                    </>
                  )}
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title={t('explorer.copyPath')}
                    onClick={async () => {
                      const ok = await copyToClipboard(activePath);
                      toast({ title: ok ? t('explorer.toast.copied') : t('explorer.toast.copyFailed'), variant: ok ? 'success' : 'error' });
                    }}
                  >
                    <Copy />
                  </Button>
                  <Link to="/studio" className="text-[11px] text-accent hover:underline">
                    {t('explorer.useInStudio')}
                  </Link>
                </div>
                <div className="min-h-[360px] flex-1">
                  {fileQuery.isLoading && (
                    <div className="flex h-full items-center justify-center gap-2 text-[12px] text-muted-foreground">
                      <Spinner /> {t('explorer.readingFile')}
                    </div>
                  )}
                  {fileQuery.isError && <div className="p-4"><ErrorState message={(fileQuery.error as Error).message} /></div>}
                  {fileQuery.data && (
                    <CodeEditor
                      value={fileQuery.data.content}
                      language={fileQuery.data.language ?? fileLanguageFromPath(activePath)}
                      readOnly
                      height="100%"
                      aria-label={t('explorer.contentsAriaLabel', { path: activePath })}
                    />
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {treeQuery.data?.truncated && <p className="px-4 py-2 text-[11px] text-warning">{t('explorer.truncated')}</p>}
      {project && (
        <div className="border-t border-border px-4 py-1.5 text-[10.5px] text-muted-foreground">
          {t('explorer.footer', { name: project.name, date: project.created_at ? new Date(project.created_at).toLocaleDateString() : '—' })}
        </div>
      )}
    </div>
  );
}
