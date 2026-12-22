import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  Download,
  Eye,
  FileClock,
  History,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { queryKeys } from '@/app/query';
import { useDocTypesQuery, useProjectsQuery } from '@/hooks/queries';
import { PageHeader, Card, CardContent } from '@/components/ui/card';
import { Button, LinkButton } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { Dialog, ConfirmDialog } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Alert, EmptyState, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { MarkdownPreview } from '@/components/shared/MarkdownPreview';
import { CodeEditor } from '@/components/shared/CodeEditor';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { copyToClipboard, formatDate, formatDuration, formatNumber, timeAgo, truncate } from '@/lib/utils';
import { toast, toastError } from '@/stores/ui';
import { useTranslation } from '@/i18n';
import type { HistoryItem } from '@/types';

const PAGE_SIZE = 20;

export function HistoryPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { t } = useTranslation();
  const projects = useProjectsQuery();
  const docTypes = useDocTypesQuery();
  const queryClient = useQueryClient();
  const [projectFilter, setProjectFilter] = useState('');
  const [docTypeFilter, setDocTypeFilter] = useState('');
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<HistoryItem | null>(null);
  const [detailTab, setDetailTab] = useState('preview');
  const [pendingDelete, setPendingDelete] = useState<HistoryItem | null>(null);
  const [restored, setRestored] = useState<{ documentId: string; projectId: string } | null>(null);

  const historyQuery = useQuery({
    queryKey: queryKeys.history({ projectFilter, docTypeFilter, offset }),
    queryFn: () =>
      api.history({
        project_id: projectFilter || undefined,
        doc_type: docTypeFilter || undefined,
        limit: PAGE_SIZE,
        offset,
      }),
  });

  const detailQuery = useQuery({
    queryKey: ['history-item', selected?.id],
    queryFn: () => api.historyItem(selected?.id ?? ''),
    enabled: Boolean(selected?.id),
  });

  const restoreMutation = useMutation({
    mutationFn: (id: string) => api.restoreHistory(id),
    onSuccess: (data) => {
      setRestored({ documentId: data.document_id, projectId: data.project_id });
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
      void queryClient.invalidateQueries({ queryKey: ['history'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.projectDocuments(data.project_id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
      toast({
        title: t('history.toast.restoredTitle', { filename: data.document.filename }),
        description: t('history.toast.restoredDescription', { version: data.document.version }),
        variant: 'success',
      });
    },
    onError: (error) => toastError(error, t('history.toast.restoreFailed')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteHistory(id),
    onSuccess: () => {
      setPendingDelete(null);
      setSelected(null);
      void queryClient.invalidateQueries({ queryKey: ['history'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
      toast({ title: t('history.toast.deletedTitle'), variant: 'success' });
    },
    onError: (error) => toastError(error, t('history.toast.deleteFailed')),
  });

  const items = historyQuery.data?.items ?? [];
  const total = historyQuery.data?.total ?? 0;
  const page = Math.floor(offset / PAGE_SIZE) + 1;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const detail = detailQuery.data?.generation ?? null;

  const projectOptions = useMemo(() => projects.data?.projects ?? [], [projects.data]);

  return (
    <div className={embedded ? '' : 'pb-10'}>
      {!embedded && (
        <PageHeader
          icon={FileClock}
          title={t('history.title')}
          description={t('history.description')}
          actions={
            <Button variant="outline" size="sm" onClick={() => void historyQuery.refetch()} loading={historyQuery.isFetching}>
              <RefreshCw /> {t('history.refresh')}
            </Button>
          }
        />
      )}

      <div className="space-y-4 px-6 py-4">
        <Card>
          <CardContent className="flex flex-wrap items-end gap-3 px-4 py-3">
            <div className="min-w-[220px] space-y-1">
              <label className="text-[11.5px] text-muted-foreground" htmlFor="history-project">
                {t('history.filters.project')}
              </label>
              <Select
                id="history-project"
                value={projectFilter}
                onChange={(e) => {
                  setProjectFilter(e.target.value);
                  setOffset(0);
                }}
              >
                <option value="">{t('history.filters.allProjects')}</option>
                {projectOptions.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="min-w-[180px] space-y-1">
              <label className="text-[11.5px] text-muted-foreground" htmlFor="history-doc-type">
                {t('history.filters.docType')}
              </label>
              <Select
                id="history-doc-type"
                value={docTypeFilter}
                onChange={(e) => {
                  setDocTypeFilter(e.target.value);
                  setOffset(0);
                }}
              >
                <option value="">{t('history.filters.allTypes')}</option>
                {(docTypes.data?.doc_types ?? []).map((info) => (
                  <option key={info.id} value={info.id}>
                    {info.label}
                  </option>
                ))}
              </Select>
            </div>
            <span className="ml-auto text-[11px] text-muted-foreground">
              {t(total === 1 ? 'history.countOne' : 'history.countMany', { count: formatNumber(total) })}
            </span>
          </CardContent>
        </Card>

        {historyQuery.isLoading && <LoadingBlock label={t('history.loading')} />}
        {historyQuery.isError && <ErrorState message={(historyQuery.error as Error).message} onRetry={() => void historyQuery.refetch()} />}
        {historyQuery.data && items.length === 0 && (
          <EmptyState icon={History} title={t('history.empty.title')} description={t('history.empty.description')} />
        )}

        {items.length > 0 && (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-[11.5px]">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                    <th className="px-3 py-2 font-medium">{t('history.table.when')}</th>
                    <th className="px-3 py-2 font-medium">{t('history.table.project')}</th>
                    <th className="px-3 py-2 font-medium">{t('history.table.document')}</th>
                    <th className="px-3 py-2 font-medium">{t('history.table.providerModel')}</th>
                    <th className="px-3 py-2 font-medium">{t('history.table.status')}</th>
                    <th className="px-3 py-2 text-right font-medium">{t('history.table.chars')}</th>
                    <th className="px-3 py-2 font-medium">{t('history.table.verification')}</th>
                    <th className="px-3 py-2 text-right font-medium">{t('history.table.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id} className="border-b border-border/60 last:border-0 hover:bg-secondary/30">
                      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground" title={formatDate(item.created_at)}>
                        {timeAgo(item.created_at)}
                      </td>
                      <td className="max-w-[180px] px-3 py-2">
                        <span className="block truncate">{item.project_name ?? item.project_id}</span>
                      </td>
                      <td className="max-w-[220px] px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <Badge variant="outline">{item.doc_type_label}</Badge>
                          {item.template_name && <span className="truncate text-[10px] text-muted-foreground">{item.template_name}</span>}
                        </div>
                        <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground">{truncate(item.content_preview, 100)}</p>
                      </td>
                      <td className="max-w-[190px] px-3 py-2">
                        <span className="block truncate font-mono text-[10.5px]">{item.provider}</span>
                        <span className="block truncate font-mono text-[10px] text-muted-foreground">{item.model}</span>
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant={item.status === 'completed' ? 'success' : item.status === 'failed' ? 'danger' : 'outline'}>{item.status}</Badge>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatNumber(item.content_length)}</td>
                      <td className="px-3 py-2">
                        {item.verification_summary ? (
                          <span className="text-[10px] text-muted-foreground">
                            {t('history.row.verificationSummary', {
                              verified: formatNumber(item.verification_summary.verified ?? 0),
                              contradicted: formatNumber(item.verification_summary.contradicted ?? 0),
                            })}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center justify-end gap-0.5">
                          <Button variant="ghost" size="icon-sm" title={t('history.actions.view')} onClick={() => { setSelected(item); setDetailTab('preview'); setRestored(null); }}>
                            <Eye />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title={t('history.actions.restore')}
                            onClick={() => restoreMutation.mutate(item.id)}
                            loading={restoreMutation.isPending && restoreMutation.variables === item.id}
                          >
                            <RotateCcw />
                          </Button>
                          <a
                            href={api.exportHistoryUrl(item.id)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-foreground hover:bg-secondary/70"
                            title={t('history.actions.downloadMarkdown')}
                          >
                            <Download className="h-3.5 w-3.5" />
                          </a>
                          <Button variant="ghost" size="icon-sm" title={t('history.actions.delete')} onClick={() => setPendingDelete(item)}>
                            <Trash2 className="text-destructive" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
              <span>
                {t('history.pagination.summary', { page, pages, records: formatNumber(total) })}
              </span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>
                  {t('history.pagination.previous')}
                </Button>
                <Button variant="outline" size="sm" disabled={offset + PAGE_SIZE >= total} onClick={() => setOffset(offset + PAGE_SIZE)}>
                  {t('history.pagination.next')}
                </Button>
              </div>
            </div>
          </Card>
        )}

        {restored && (
          <Alert variant="success" title={t('history.restored.title')}>
            <LinkButton size="sm" variant="outline" to={`/studio?project=${restored.projectId}&document=${restored.documentId}`}>
              {t('history.restored.open')}
            </LinkButton>
          </Alert>
        )}
      </div>

      <Dialog
        open={Boolean(selected)}
        onOpenChange={(open) => !open && setSelected(null)}
        title={
          selected
            ? t('history.dialog.title', {
                docType: selected.doc_type_label,
                project: selected.project_name ?? selected.project_id,
              })
            : t('history.dialog.fallbackTitle')
        }
        description={selected ? `${formatDate(selected.created_at)} · ${selected.provider}/${selected.model}` : ''}
        size="xl"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSelected(null)}>
              {t('history.dialog.close')}
            </Button>
            {detail && (
              <Button
                variant="outline"
                onClick={() => {
                  const ok = copyToClipboard(detail.content ?? '');
                  void ok.then((copied) =>
                    toast({
                      title: copied ? t('history.toast.markdownCopied') : t('history.toast.copyFailed'),
                      variant: copied ? 'success' : 'error',
                    }),
                  );
                }}
              >
                <Copy /> {t('history.dialog.copyMarkdown')}
              </Button>
            )}
            {selected && (
              <a
                href={api.exportHistoryUrl(selected.id)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-[12.5px] font-medium hover:bg-secondary/70"
              >
                <Download className="h-4 w-4" /> {t('history.dialog.download')}
              </a>
            )}
            {selected && (
              <Button onClick={() => restoreMutation.mutate(selected.id)} loading={restoreMutation.isPending}>
                <RotateCcw /> {t('history.dialog.restore')}
              </Button>
            )}
          </>
        }
      >
        {detailQuery.isLoading && <LoadingBlock label={t('history.detail.loading')} />}
        {detailQuery.isError && <ErrorState message={(detailQuery.error as Error).message} />}
        {detail && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={detail.status === 'completed' ? 'success' : detail.status === 'failed' ? 'danger' : 'outline'}>{detail.status}</Badge>
              <Badge variant="outline">{detail.doc_type_label}</Badge>
              {detail.template_name && <Badge variant="secondary">{detail.template_name}</Badge>}
              <span className="text-[10.5px] text-muted-foreground">
                {t('history.detail.tokens', {
                  prompt: formatNumber(detail.tokens.prompt ?? 0),
                  completion: formatNumber(detail.tokens.completion ?? 0),
                })}
              </span>
              <span className="ml-auto text-[10.5px] text-muted-foreground">
                {t('history.detail.chars', { count: formatNumber(detail.content_length) })}
              </span>
            </div>

            {detail.error && <Alert variant="danger" title={t('history.detail.generationFailed')}>{detail.error}</Alert>}

            {detail.verification && (
              <div className="flex flex-wrap gap-1.5">
                {(['verified', 'partially_verified', 'unverified', 'contradicted'] as const).map((status) => (
                  <span key={status} className="inline-flex items-center gap-1">
                    <StatusBadge status={status} />
                    <span className="text-[10.5px] text-muted-foreground">{detail.verification?.summary[status] ?? 0}</span>
                  </span>
                ))}
              </div>
            )}

            <Tabs value={detailTab} onValueChange={setDetailTab}>
              <TabsList>
                <TabsTrigger value="preview">
                  <Eye className="h-3.5 w-3.5" /> {t('history.detail.tab.preview')}
                </TabsTrigger>
                <TabsTrigger value="source">{t('history.detail.tab.markdown')}</TabsTrigger>
                <TabsTrigger value="stages">{t('history.detail.tab.stages')}</TabsTrigger>
                <TabsTrigger value="verification">{t('history.detail.tab.claims')}</TabsTrigger>
              </TabsList>
              <TabsContent value="preview">
                <div className="max-h-[52vh] overflow-y-auto rounded-md border border-border px-4 py-3">
                  <MarkdownPreview markdown={detail.content ?? ''} emptyText={t('history.detail.previewEmpty')} />
                </div>
              </TabsContent>
              <TabsContent value="source">
                <div className="h-[52vh] overflow-hidden rounded-md border border-border">
                  <CodeEditor
                    value={detail.content ?? ''}
                    language="markdown"
                    readOnly
                    height="52vh"
                    aria-label={t('history.detail.markdownAria')}
                  />
                </div>
              </TabsContent>
              <TabsContent value="stages">
                <div className="max-h-[52vh] space-y-3 overflow-y-auto">
                  <div>
                    <p className="mono-label mb-1">{t('history.detail.executedStages')}</p>
                    <div className="space-y-1">
                      {detail.stages.map((stage) => (
                        <div key={stage.key} className="flex items-center gap-2 rounded border border-border/70 px-2.5 py-1.5 text-[11.5px]">
                          <span className="min-w-0 flex-1 truncate">{stage.name}</span>
                          <Badge variant={stage.status === 'completed' ? 'success' : stage.status === 'failed' ? 'danger' : 'outline'}>{stage.status}</Badge>
                          <span className="text-[10px] text-muted-foreground">{stage.duration_ms ? formatDuration(stage.duration_ms) : '—'}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  {detail.specialists.length > 0 && (
                    <div>
                      <p className="mono-label mb-1">{t('history.detail.specialists')}</p>
                      <div className="flex flex-wrap gap-1">
                        {detail.specialists.map((specialist) => (
                          <Badge key={specialist} variant="secondary" className="normal-case">
                            {specialist}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}
                  {detail.skill_plan && (
                    <div>
                      <p className="mono-label mb-1">{t('history.detail.planContext')}</p>
                      <p className="text-[11.5px] text-muted-foreground">{detail.skill_plan.execution_model.description}</p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {detail.skill_plan.stages.map((stage) => (
                          <Badge key={stage.key} variant="outline" className="normal-case">
                            {stage.name}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}
                  {Object.keys(detail.analysis_meta).length > 0 && (
                    <div>
                      <p className="mono-label mb-1">{t('history.detail.analysisMeta')}</p>
                      <pre className="max-h-40 overflow-auto rounded bg-muted p-2 font-mono text-[10px]">{JSON.stringify(detail.analysis_meta, null, 2)}</pre>
                    </div>
                  )}
                </div>
              </TabsContent>
              <TabsContent value="verification">
                <div className="max-h-[52vh] space-y-1 overflow-y-auto">
                  {!detail.verification?.claims.length && <p className="py-4 text-center text-[12px] text-muted-foreground">{t('history.detail.noClaims')}</p>}
                  {detail.verification?.claims.map((claim) => (
                    <div key={claim.id} className="rounded border border-border/70 px-2.5 py-1.5">
                      <div className="flex items-center gap-1.5">
                        <StatusBadge status={claim.status} />
                        <span className="text-[11px]">{claim.claim}</span>
                      </div>
                      <p className="mt-0.5 text-[10.5px] text-muted-foreground">{claim.evidence}</p>
                    </div>
                  ))}
                </div>
              </TabsContent>
            </Tabs>
          </div>
        )}
      </Dialog>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title={t('history.delete.title')}
        description={t('history.delete.description')}
        confirmLabel={t('history.delete.confirm')}
        destructive
        loading={deleteMutation.isPending}
        onConfirm={() => pendingDelete && deleteMutation.mutate(pendingDelete.id)}
      />
    </div>
  );
}
