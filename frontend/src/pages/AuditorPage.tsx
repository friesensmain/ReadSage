import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  Filter,
  Info,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wand2,
  XCircle,
} from 'lucide-react';
import { api } from '@/lib/api';
import { queryKeys } from '@/app/query';
import { useActiveProject, useDocTypesQuery, useTemplatesQuery } from '@/hooks/queries';
import { PageHeader, Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button, LinkButton } from '@/components/ui/button';
import { Label, Select, Textarea } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Alert, EmptyState, ErrorState, LoadingBlock, ScoreRing } from '@/components/ui/feedback';
import { Dialog } from '@/components/ui/dialog';
import { ProjectPicker } from '@/components/shared/ProjectPicker';
import { MarkdownPreview } from '@/components/shared/MarkdownPreview';
import { StatusBadge, SeverityBadge } from '@/components/shared/StatusBadge';
import { copyToClipboard, downloadText, formatNumber, timeAgo, truncate } from '@/lib/utils';
import { toast, toastError } from '@/stores/ui';
import { useTranslation, type TranslationKey } from '@/i18n';
import type { AuditFinding, AuditResult, DocType, GenerationResult, VerificationStatus } from '@/types';

const SEVERITIES = ['all', 'error', 'warning', 'info'] as const;

const SEVERITY_LABEL_KEYS: Record<(typeof SEVERITIES)[number], TranslationKey> = {
  all: 'auditor.severity.all',
  error: 'auditor.severity.error',
  warning: 'auditor.severity.warning',
  info: 'auditor.severity.info',
};

export function AuditorPage() {
  const { t } = useTranslation();
  const { projectId, project, isLoading: projectsLoading } = useActiveProject();
  const docTypes = useDocTypesQuery();
  const templates = useTemplatesQuery();
  const queryClient = useQueryClient();

  const [docType, setDocType] = useState<DocType>('readme');
  const [template, setTemplate] = useState('');
  const [documentId, setDocumentId] = useState('');
  const [content, setContent] = useState('');
  const [audit, setAudit] = useState<AuditResult | null>(null);
  const [auditId, setAuditId] = useState<string | null>(null);
  const [severity, setSeverity] = useState<(typeof SEVERITIES)[number]>('all');
  const [category, setCategory] = useState('all');
  const [improved, setImproved] = useState<GenerationResult | null>(null);
  const [improvedOpen, setImprovedOpen] = useState(false);
  const previousProjectRef = useRef<string | null | undefined>(undefined);

  // Clear document, audit and improvement state when the active project changes.
  useEffect(() => {
    const previous = previousProjectRef.current;
    previousProjectRef.current = projectId;
    if (previous === undefined || (previous === null && projectId !== null)) return;
    if (previous === projectId) return;
    setDocType('readme');
    setDocumentId('');
    setContent('');
    setAudit(null);
    setAuditId(null);
    setSeverity('all');
    setCategory('all');
    setImproved(null);
    setImprovedOpen(false);
  }, [projectId]);

  useEffect(() => {
    if (!template && templates.data?.templates.length) setTemplate(templates.data.templates[0].id);
  }, [templates.data, template]);

  const documentsQuery = useQuery({
    queryKey: queryKeys.projectDocuments(projectId ?? ''),
    queryFn: () => api.projectDocuments(projectId ?? ''),
    enabled: Boolean(projectId),
  });
  const documents = documentsQuery.data?.documents ?? [];

  const documentQuery = useQuery({
    queryKey: queryKeys.document(documentId),
    queryFn: () => api.document(documentId),
    enabled: Boolean(documentId) && documents.some((d) => d.id === documentId),
  });

  useEffect(() => {
    const doc = documentQuery.data?.document;
    if (!doc) return;
    setContent(doc.content);
    setDocType(doc.doc_type);
    if (doc.template) setTemplate(doc.template);
  }, [documentQuery.data]);

  const auditMutation = useMutation({
    mutationFn: () =>
      api.audit(projectId ?? '', {
        content,
        doc_type: docType,
        template: template || undefined,
      }),
    onSuccess: (data) => {
      setAudit(data.audit);
      setAuditId(data.id);
      setCategory('all');
      setSeverity('all');
      void queryClient.invalidateQueries({ queryKey: queryKeys.audits(projectId ?? '') });
      void queryClient.invalidateQueries({ queryKey: queryKeys.project(projectId ?? '') });
      toast({
        title: t('auditor.toast.auditComplete', { score: Math.round(data.audit.score) }),
        description: t('auditor.summaryCounts', {
          errors: data.audit.summary.errors,
          warnings: data.audit.summary.warnings,
          recommendations: data.audit.summary.recommendations,
        }),
        variant: data.audit.summary.errors ? 'warning' : 'success',
      });
    },
    onError: (error) => toastError(error, t('auditor.toast.auditFailed')),
  });

  const improveMutation = useMutation({
    mutationFn: () =>
      api.improve(projectId ?? '', {
        doc_type: docType,
        template: template || undefined,
        audit_id: auditId ?? undefined,
      }),
    onSuccess: (data) => {
      setImproved(data.result);
      setImprovedOpen(true);
      void queryClient.invalidateQueries({ queryKey: queryKeys.projectDocuments(projectId ?? '') });
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
      toast({
        title: t('auditor.toast.improvedTitle'),
        description: t('auditor.toast.improvedDescription', { filename: data.result.filename, version: data.result.document_version }),
        variant: 'success',
      });
    },
    onError: (error) => toastError(error, t('auditor.toast.improveFailed')),
  });

  const findings = useMemo(() => {
    if (!audit) return [];
    return audit.findings.filter((finding) => {
      if (severity !== 'all' && finding.severity !== severity) return false;
      if (category !== 'all' && finding.category !== category) return false;
      return true;
    });
  }, [audit, severity, category]);

  const selectedDocument = documents.find((d) => d.id === documentId);
  const canImprove = Boolean(audit && selectedDocument);

  return (
    <div className="pb-10">
      <PageHeader
        icon={ShieldCheck}
        title={t('auditor.title')}
        description={t('auditor.description')}
        actions={
          <>
            <ProjectPicker compact />
            <Button size="sm" onClick={() => auditMutation.mutate()} loading={auditMutation.isPending} disabled={!projectId || !content.trim()}>
              <ClipboardCheck /> {t('auditor.runAudit')}
            </Button>
          </>
        }
      />

      <div className="space-y-4 px-6 py-4">
        {projectsLoading && <LoadingBlock label={t('common.loadingProjects')} />}
        {!projectsLoading && !projectId && (
          <EmptyState icon={ShieldCheck} title={t('auditor.noProjectTitle')} description={t('auditor.noProjectDescription')} />
        )}

        {projectId && (
          <>
            <Card>
              <CardContent className="grid gap-3 px-4 py-3 md:grid-cols-2 xl:grid-cols-4">
                <div className="space-y-1">
                  <Label htmlFor="audit-document">{t('auditor.savedDocument')}</Label>
                  <Select
                    id="audit-document"
                    value={documentId}
                    onChange={(e) => {
                      setDocumentId(e.target.value);
                      setAudit(null);
                      if (!e.target.value) setContent('');
                    }}
                  >
                    <option value="">{t('auditor.pasteOption')}</option>
                    {documents.map((doc) => (
                      <option key={doc.id} value={doc.id}>
                        {t('auditor.documentOption', { filename: doc.filename, version: doc.version })}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="audit-doc-type">{t('auditor.docType')}</Label>
                  <Select
                    id="audit-doc-type"
                    value={docType}
                    onChange={(e) => {
                      setDocType(e.target.value as DocType);
                      setAudit(null);
                    }}
                  >
                    {(docTypes.data?.doc_types ?? []).map((info) => (
                      <option key={info.id} value={info.id}>
                        {info.label}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="audit-template">{t('auditor.template')}</Label>
                  <Select id="audit-template" value={template} onChange={(e) => setTemplate(e.target.value)}>
                    <option value="">{t('auditor.templateAuto')}</option>
                    {(templates.data?.templates ?? []).map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="flex items-end">
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => documentId && documentQuery.refetch()}
                    disabled={!documentId}
                    loading={documentQuery.isFetching}
                  >
                    <RefreshCw /> {t('auditor.reloadSaved')}
                  </Button>
                </div>
                <div className="space-y-1 md:col-span-2 xl:col-span-4">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="audit-content">{t('auditor.markdownToAudit')}</Label>
                    <span className="text-[10.5px] text-muted-foreground">
                      {t('auditor.stats', {
                        chars: formatNumber(content.length),
                        words: formatNumber(content.trim().split(/\s+/).filter(Boolean).length),
                      })}
                    </span>
                  </div>
                  <Textarea
                    id="audit-content"
                    value={content}
                    onChange={(e) => {
                      setContent(e.target.value);
                      setAudit(null);
                    }}
                    rows={9}
                    placeholder={t('auditor.contentPlaceholder')}
                    className="font-mono text-[11.5px]"
                  />
                </div>
              </CardContent>
            </Card>

            {auditMutation.isPending && <LoadingBlock label={t('auditor.auditing')} />}
            {auditMutation.isError && <ErrorState message={(auditMutation.error as Error).message} onRetry={() => auditMutation.mutate()} />}

            {audit && (
              <>
                <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
                  <Card>
                    <CardContent className="flex flex-col items-center gap-3 px-4 py-5">
                      <ScoreRing score={audit.score} size={110} label={t('auditor.quality')} />
                      <div className="text-center">
                        <p className="text-[12.5px] font-medium">{t('auditor.findingsCount', { count: audit.summary.total })}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {t('auditor.summaryCounts', {
                            errors: audit.summary.errors,
                            warnings: audit.summary.warnings,
                            recommendations: audit.summary.recommendations,
                          })}
                        </p>
                      </div>
                      <div className="flex w-full flex-col gap-1.5">
                        <Button size="sm" onClick={() => improveMutation.mutate()} loading={improveMutation.isPending} disabled={!canImprove}>
                          <Sparkles /> {t('auditor.improveWithAi')}
                        </Button>
                        {!canImprove && <p className="text-center text-[10px] text-muted-foreground">{t('auditor.improveHint')}</p>}
                      </div>
                      <div className="w-full border-t border-border pt-2 text-[10.5px] text-muted-foreground">
                        {audit.document_filename
                          ? t('auditor.auditedWithFile', {
                              time: timeAgo(audit.audited_at),
                              docType: audit.doc_type,
                              filename: audit.document_filename,
                            })
                          : t('auditor.audited', { time: timeAgo(audit.audited_at), docType: audit.doc_type })}
                      </div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle>{t('auditor.categories.title')}</CardTitle>
                      <CardDescription>{t('auditor.categories.description')}</CardDescription>
                    </CardHeader>
                    <CardContent className="grid gap-2 sm:grid-cols-2">
                      {audit.categories.map((cat) => (
                        <div key={cat.id} className={`rounded-md border px-3 py-2 ${cat.applicable ? 'border-border/70' : 'border-border/40 opacity-60'}`}>
                          <div className="flex items-center gap-2">
                            <p className="text-[11.5px] font-medium">{cat.name}</p>
                            <span className="ml-auto font-mono text-[11px] tabular-nums">
                              {cat.applicable ? Math.round(cat.score) : t('auditor.categories.notApplicable')}
                            </span>
                          </div>
                          <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
                            <div
                              className={`h-full rounded-full ${cat.score >= 85 ? 'bg-success' : cat.score >= 65 ? 'bg-warning' : 'bg-destructive'}`}
                              style={{ width: `${cat.applicable ? Math.max(cat.score, 2) : 0}%` }}
                            />
                          </div>
                          <p className="mt-1 text-[10.5px] text-muted-foreground">
                            {t('auditor.categories.findingCountWeight', { count: cat.finding_count, weight: cat.weight })}
                          </p>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                </div>

                <Card>
                  <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle>{t('auditor.findings.title')}</CardTitle>
                      <CardDescription>{t('auditor.findings.description')}</CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1.5">
                        <Filter className="h-3.5 w-3.5 text-muted-foreground" />
                        <Select value={severity} onChange={(e) => setSeverity(e.target.value as (typeof SEVERITIES)[number])} className="h-7 w-[110px] text-[11px]">
                          {SEVERITIES.map((s) => (
                            <option key={s} value={s}>
                              {t(SEVERITY_LABEL_KEYS[s])}
                            </option>
                          ))}
                        </Select>
                        <Select value={category} onChange={(e) => setCategory(e.target.value)} className="h-7 w-[150px] text-[11px]">
                          <option value="all">{t('auditor.allCategories')}</option>
                          {audit.categories.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.name}
                            </option>
                          ))}
                        </Select>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {findings.length === 0 && <p className="py-6 text-center text-[12px] text-muted-foreground">{t('auditor.findings.noMatches')}</p>}
                    <div className="space-y-2">
                      {findings.map((finding) => (
                        <FindingRow key={finding.id} finding={finding} />
                      ))}
                    </div>
                  </CardContent>
                </Card>

                <div className="grid gap-4 xl:grid-cols-2">
                  <Card>
                    <CardHeader>
                      <CardTitle>{t('auditor.verification.title')}</CardTitle>
                      <CardDescription>{t('auditor.verification.description')}</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="mb-2 flex flex-wrap gap-1.5">
                        {(['verified', 'partially_verified', 'unverified', 'contradicted'] as VerificationStatus[]).map((status) => (
                          <span key={status} className="inline-flex items-center gap-1">
                            <StatusBadge status={status} />
                            <span className="text-[10.5px] text-muted-foreground">{audit.verification.summary[status] ?? 0}</span>
                          </span>
                        ))}
                      </div>
                      <div className="max-h-[260px] space-y-1 overflow-y-auto">
                        {audit.verification.claims.slice(0, 60).map((claim) => (
                          <div key={claim.id} className="rounded border border-border/60 px-2 py-1.5">
                            <div className="flex items-center gap-1.5">
                              <StatusBadge status={claim.status} />
                              <span className="truncate text-[11px]">{claim.claim}</span>
                            </div>
                            <p className="mt-0.5 text-[10.5px] text-muted-foreground">{claim.evidence}</p>
                          </div>
                        ))}
                        {audit.verification.claims.length === 0 && <p className="text-[11.5px] text-muted-foreground">{t('auditor.verification.empty')}</p>}
                      </div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle>{t('auditor.disclaimer.title')}</CardTitle>
                      <CardDescription>{t('auditor.disclaimer.description')}</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <Alert variant="warning" title={t('auditor.disclaimer.alertTitle')}>
                        {audit.disclaimer}
                      </Alert>
                      <p className="text-[11px] text-muted-foreground">
                        {t('auditor.disclaimer.body')}
                      </p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={async () => {
                            const ok = await copyToClipboard(content);
                            toast({ title: ok ? t('auditor.toast.markdownCopied') : t('auditor.toast.copyFailed'), variant: ok ? 'success' : 'error' });
                          }}
                        >
                          <Copy /> {t('auditor.copyContent')}
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => downloadText(audit.document_filename ?? `${audit.doc_type}.md`, content)}>
                          <Download /> {t('auditor.download')}
                        </Button>
                        <LinkButton variant="outline" size="sm" to={`/studio?project=${projectId}&doc=${docType}`}>
                          <Wand2 /> {t('auditor.openInStudio')}
                        </LinkButton>
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </>
            )}

            {!audit && !auditMutation.isPending && (
              <Card>
                <CardContent className="py-8">
                  <div className="mx-auto max-w-lg text-center">
                    <ShieldCheck className="mx-auto h-8 w-8 text-muted-foreground" />
                    <p className="mt-2 text-[13px] font-medium">{t('auditor.readyTitle', { name: project?.name ?? t('auditor.thisProject') })}</p>
                    <p className="mt-1 text-[11.5px] text-muted-foreground">
                      {t('auditor.readyDescription')}
                    </p>
                  </div>
                </CardContent>
              </Card>
            )}
          </>
        )}
      </div>

      <Dialog
        open={improvedOpen}
        onOpenChange={setImprovedOpen}
        title={t('auditor.improved.title')}
        description={
          improved
            ? t('auditor.improved.description', {
                filename: improved.filename,
                version: improved.document_version,
                provider: improved.provider,
                model: improved.model,
              })
            : ''
        }
        size="xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setImprovedOpen(false)}>
              {t('auditor.close')}
            </Button>
            <Button
              onClick={() => {
                if (!improved) return;
                const ok = copyToClipboard(improved.content);
                void ok.then((copied) => toast({ title: copied ? t('auditor.toast.improvedCopied') : t('auditor.toast.copyFailed'), variant: copied ? 'success' : 'error' }));
              }}
            >
              <Copy /> {t('auditor.copyMarkdown')}
            </Button>
            {improved && (
              <LinkButton to={`/studio?project=${projectId}&document=${improved.document_id}`} onClick={() => setImprovedOpen(false)}>
                <Wand2 /> {t('auditor.openInStudio')}
              </LinkButton>
            )}
          </>
        }
      >
        {improved && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {(['verified', 'partially_verified', 'unverified', 'contradicted'] as VerificationStatus[]).map((status) => (
                <span key={status} className="inline-flex items-center gap-1">
                  <StatusBadge status={status} />
                  <span className="text-[10.5px] text-muted-foreground">{improved.verification.summary[status] ?? 0}</span>
                </span>
              ))}
            </div>
            {improved.warnings.length > 0 && (
              <Alert variant="warning" title={t('auditor.improved.warnings')}>
                <ul className="list-disc space-y-0.5 pl-4">
                  {improved.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </Alert>
            )}
            <div className="max-h-[55vh] overflow-y-auto rounded-md border border-border bg-panel px-4 py-3">
              <MarkdownPreview markdown={improved.content} />
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

function FindingRow({ finding }: { finding: AuditFinding }) {
  const Icon = finding.severity === 'error' ? XCircle : finding.severity === 'warning' ? AlertTriangle : Info;
  const color = finding.severity === 'error' ? 'text-destructive' : finding.severity === 'warning' ? 'text-warning' : 'text-info';
  return (
    <div className="rounded-md border border-border/70 px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <Icon className={`h-3.5 w-3.5 ${color}`} />
        <SeverityBadge severity={finding.severity} />
        <Badge variant="outline">{finding.classification.replace(/_/g, ' ')}</Badge>
        <span className="text-[10.5px] text-muted-foreground">{finding.category}</span>
        <span className="ml-auto font-mono text-[10px] text-muted-foreground">{finding.location}</span>
      </div>
      <p className="mt-1 text-[12px] font-medium">{finding.title}</p>
      <p className="mt-0.5 text-[11px] text-muted-foreground">{finding.description}</p>
      {finding.evidence && <p className="mt-1 font-mono text-[10.5px] text-muted-foreground">{truncate(finding.evidence, 220)}</p>}
      {finding.suggestion && (
        <p className="mt-1 flex items-start gap-1 text-[11px] text-accent">
          <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0" /> {finding.suggestion}
        </p>
      )}
    </div>
  );
}
