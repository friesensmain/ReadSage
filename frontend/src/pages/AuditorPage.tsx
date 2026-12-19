import { useEffect, useMemo, useState } from 'react';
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
import type { AuditFinding, AuditResult, DocType, GenerationResult, VerificationStatus } from '@/types';

const SEVERITIES = ['all', 'error', 'warning', 'info'] as const;

export function AuditorPage() {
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
    enabled: Boolean(documentId),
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
        title: `Audit complete · ${Math.round(data.audit.score)} / 100`,
        description: `${data.audit.summary.errors} errors · ${data.audit.summary.warnings} warnings · ${data.audit.summary.recommendations} recommendations`,
        variant: data.audit.summary.errors ? 'warning' : 'success',
      });
    },
    onError: (error) => toastError(error, 'Audit failed'),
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
      toast({ title: 'Improved draft generated', description: `${data.result.filename} · v${data.result.document_version}`, variant: 'success' });
    },
    onError: (error) => toastError(error, 'Could not improve the draft'),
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
        title="Documentation Auditor"
        description="Evidence-based scoring across structure, accuracy, completeness, commands and safety. A score is a heuristic signal, not a guarantee."
        actions={
          <>
            <ProjectPicker compact />
            <Button size="sm" onClick={() => auditMutation.mutate()} loading={auditMutation.isPending} disabled={!projectId || !content.trim()}>
              <ClipboardCheck /> Run audit
            </Button>
          </>
        }
      />

      <div className="space-y-4 px-6 py-4">
        {projectsLoading && <LoadingBlock label="Loading projects…" />}
        {!projectsLoading && !projectId && (
          <EmptyState icon={ShieldCheck} title="No project selected" description="Import a repository, then audit a generated or pasted document against its evidence." />
        )}

        {projectId && (
          <>
            <Card>
              <CardContent className="grid gap-3 px-4 py-3 md:grid-cols-2 xl:grid-cols-4">
                <div className="space-y-1">
                  <Label htmlFor="audit-document">Saved document</Label>
                  <Select
                    id="audit-document"
                    value={documentId}
                    onChange={(e) => {
                      setDocumentId(e.target.value);
                      setAudit(null);
                      if (!e.target.value) setContent('');
                    }}
                  >
                    <option value="">Paste or type content below</option>
                    {documents.map((doc) => (
                      <option key={doc.id} value={doc.id}>
                        {doc.filename} · v{doc.version}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="audit-doc-type">Document type</Label>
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
                  <Label htmlFor="audit-template">Template</Label>
                  <Select id="audit-template" value={template} onChange={(e) => setTemplate(e.target.value)}>
                    <option value="">Auto / none</option>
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
                    <RefreshCw /> Reload saved content
                  </Button>
                </div>
                <div className="space-y-1 md:col-span-2 xl:col-span-4">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="audit-content">Markdown to audit</Label>
                    <span className="text-[10.5px] text-muted-foreground">
                      {formatNumber(content.length)} chars · {formatNumber(content.trim().split(/\s+/).filter(Boolean).length)} words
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
                    placeholder="Select a saved document above, or paste Markdown here…"
                    className="font-mono text-[11.5px]"
                  />
                </div>
              </CardContent>
            </Card>

            {auditMutation.isPending && <LoadingBlock label="Auditing structure, claims, commands and safety…" />}
            {auditMutation.isError && <ErrorState message={(auditMutation.error as Error).message} onRetry={() => auditMutation.mutate()} />}

            {audit && (
              <>
                <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
                  <Card>
                    <CardContent className="flex flex-col items-center gap-3 px-4 py-5">
                      <ScoreRing score={audit.score} size={110} label="Quality" />
                      <div className="text-center">
                        <p className="text-[12.5px] font-medium">{audit.summary.total} findings</p>
                        <p className="text-[11px] text-muted-foreground">
                          {audit.summary.errors} errors · {audit.summary.warnings} warnings · {audit.summary.recommendations} recommendations
                        </p>
                      </div>
                      <div className="flex w-full flex-col gap-1.5">
                        <Button size="sm" onClick={() => improveMutation.mutate()} loading={improveMutation.isPending} disabled={!canImprove}>
                          <Sparkles /> Improve with AI
                        </Button>
                        {!canImprove && <p className="text-center text-[10px] text-muted-foreground">Select a saved document to let AI improve it.</p>}
                      </div>
                      <div className="w-full border-t border-border pt-2 text-[10.5px] text-muted-foreground">
                        Audited {timeAgo(audit.audited_at)} · {audit.doc_type}
                        {audit.document_filename ? ` · ${audit.document_filename}` : ''}
                      </div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle>Category scores</CardTitle>
                      <CardDescription>Weighted by applicability to this document type.</CardDescription>
                    </CardHeader>
                    <CardContent className="grid gap-2 sm:grid-cols-2">
                      {audit.categories.map((cat) => (
                        <div key={cat.id} className={`rounded-md border px-3 py-2 ${cat.applicable ? 'border-border/70' : 'border-border/40 opacity-60'}`}>
                          <div className="flex items-center gap-2">
                            <p className="text-[11.5px] font-medium">{cat.name}</p>
                            <span className="ml-auto font-mono text-[11px] tabular-nums">{cat.applicable ? Math.round(cat.score) : 'n/a'}</span>
                          </div>
                          <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
                            <div
                              className={`h-full rounded-full ${cat.score >= 85 ? 'bg-success' : cat.score >= 65 ? 'bg-warning' : 'bg-destructive'}`}
                              style={{ width: `${cat.applicable ? Math.max(cat.score, 2) : 0}%` }}
                            />
                          </div>
                          <p className="mt-1 text-[10.5px] text-muted-foreground">
                            {cat.finding_count} findings · weight {cat.weight}
                          </p>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                </div>

                <Card>
                  <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle>Findings</CardTitle>
                      <CardDescription>Verified errors, potential issues and recommendations are labelled separately.</CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1.5">
                        <Filter className="h-3.5 w-3.5 text-muted-foreground" />
                        <Select value={severity} onChange={(e) => setSeverity(e.target.value as (typeof SEVERITIES)[number])} className="h-7 w-[110px] text-[11px]">
                          {SEVERITIES.map((s) => (
                            <option key={s} value={s}>
                              {s === 'all' ? 'All severities' : s}
                            </option>
                          ))}
                        </Select>
                        <Select value={category} onChange={(e) => setCategory(e.target.value)} className="h-7 w-[150px] text-[11px]">
                          <option value="all">All categories</option>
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
                    {findings.length === 0 && <p className="py-6 text-center text-[12px] text-muted-foreground">No findings match these filters.</p>}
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
                      <CardTitle>Claim verification</CardTitle>
                      <CardDescription>Static checks against repository evidence.</CardDescription>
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
                        {audit.verification.claims.length === 0 && <p className="text-[11.5px] text-muted-foreground">No checkable claims were found.</p>}
                      </div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle>Disclaimer</CardTitle>
                      <CardDescription>Read this before acting on the score.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <Alert variant="warning" title="Heuristic, evidence-limited audit">
                        {audit.disclaimer}
                      </Alert>
                      <p className="text-[11px] text-muted-foreground">
                        ReadSage does not execute project commands, install dependencies or call live APIs. Claims that depend on runtime behaviour cannot be fully
                        verified and are reported as unverified rather than assumed correct.
                      </p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={async () => {
                            const ok = await copyToClipboard(content);
                            toast({ title: ok ? 'Markdown copied' : 'Could not copy', variant: ok ? 'success' : 'error' });
                          }}
                        >
                          <Copy /> Copy content
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => downloadText(audit.document_filename ?? `${audit.doc_type}.md`, content)}>
                          <Download /> Download
                        </Button>
                        <LinkButton variant="outline" size="sm" to={`/studio?project=${projectId}&doc=${docType}`}>
                          <Wand2 /> Open in Studio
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
                    <p className="mt-2 text-[13px] font-medium">Ready to audit {project?.name ?? 'this project'}</p>
                    <p className="mt-1 text-[11.5px] text-muted-foreground">
                      Select a saved document or paste Markdown, then run the audit. Findings are classified as verified errors, potential issues or recommendations.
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
        title="Improved draft"
        description={improved ? `${improved.filename} · version ${improved.document_version} · ${improved.provider}/${improved.model}` : ''}
        size="xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setImprovedOpen(false)}>
              Close
            </Button>
            <Button
              onClick={() => {
                if (!improved) return;
                const ok = copyToClipboard(improved.content);
                void ok.then((copied) => toast({ title: copied ? 'Improved Markdown copied' : 'Could not copy', variant: copied ? 'success' : 'error' }));
              }}
            >
              <Copy /> Copy Markdown
            </Button>
            {improved && (
              <LinkButton to={`/studio?project=${projectId}&document=${improved.document_id}`} onClick={() => setImprovedOpen(false)}>
                <Wand2 /> Open in Studio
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
              <Alert variant="warning" title="Warnings">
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
