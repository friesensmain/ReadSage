import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Download,
  Eye,
  FileDown,
  FileText,
  History,
  ListTree,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { api, streamGeneration, type StreamEvent } from '@/lib/api';
import { queryKeys } from '@/app/query';
import { useActiveProject, useDocTypesQuery, useProvidersQuery, useSettingsQuery, useTemplatesQuery } from '@/hooks/queries';
import { useUiStore, toast, toastError } from '@/stores/ui';
import { PageHeader, Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, Select } from '@/components/ui/input';
import { Dialog } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Alert, EmptyState, ErrorState, LoadingBlock, Progress, ScoreRing, Spinner } from '@/components/ui/feedback';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ProjectPicker } from '@/components/shared/ProjectPicker';
import { MarkdownPreview } from '@/components/shared/MarkdownPreview';
import { CodeEditor } from '@/components/shared/CodeEditor';
import { LineDiffView } from '@/components/shared/DiffView';
import { StatusBadge } from '@/components/shared/StatusBadge';
import {
  copyToClipboard,
  downloadText,
  formatDuration,
  formatNumber,
  plainTextPreview,
  timeAgo,
} from '@/lib/utils';
import { parseMarkdown, reorderSections, removeSection, estimateTokens } from '@/lib/markdown';
import type {
  AuditResult,
  DocType,
  GenerationResult,
  SkillPlan,
  TransmissionPreview,
  VerificationResult,
} from '@/types';

interface StageProgress {
  key: string;
  name: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
  duration_ms?: number | null;
  error?: string | null;
}

const EMPTY_STAGES: StageProgress[] = [];

export function StudioPage() {
  const { project, projectId, isLoading: projectsLoading } = useActiveProject();
  const [params] = useSearchParams();
  const queryClient = useQueryClient();
  const setActiveProject = useUiStore((s) => s.setActiveProjectId);

  const docTypesQuery = useDocTypesQuery();
  const templatesQuery = useTemplatesQuery();
  const providersQuery = useProvidersQuery();
  const settingsQuery = useSettingsQuery();

  const [docType, setDocType] = useState<DocType>((params.get('doc') as DocType | null) ?? 'readme');
  const [template, setTemplate] = useState(params.get('template') ?? '');
  const [provider, setProvider] = useState('');
  const [model, setModel] = useState('');
  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(params.get('document'));
  const [loadedDocId, setLoadedDocId] = useState<string | null>(null);
  const [content, setContent] = useState('');
  const [baseline, setBaseline] = useState('');
  const [view, setView] = useState('edit');
  const [plan, setPlan] = useState<SkillPlan | null>(null);
  const [preview, setPreview] = useState<TransmissionPreview | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewConfirmed, setPreviewConfirmed] = useState(false);
  const [result, setResult] = useState<GenerationResult | null>(null);
  const [verification, setVerification] = useState<VerificationResult | null>(null);
  const [audit, setAudit] = useState<AuditResult | null>(null);
  const [auditId, setAuditId] = useState<string | null>(null);
  const [stages, setStages] = useState<StageProgress[]>(EMPTY_STAGES);
  const [streamingText, setStreamingText] = useState('');
  const [generating, setGenerating] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [versionId, setVersionId] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const initializedRef = useRef(false);

  useEffect(() => {
    const requested = params.get('project');
    if (requested) setActiveProject(requested);
  }, [params, setActiveProject]);

  useEffect(() => {
    if (!template && settingsQuery.data) setTemplate(settingsQuery.data.preferences.default_template);
  }, [settingsQuery.data, template]);

  const documentsQuery = useQuery({
    queryKey: queryKeys.projectDocuments(projectId ?? ''),
    queryFn: () => api.projectDocuments(projectId ?? ''),
    enabled: Boolean(projectId),
  });
  const documents = useMemo(() => documentsQuery.data?.documents ?? [], [documentsQuery.data]);

  const documentQuery = useQuery({
    queryKey: queryKeys.document(selectedDocumentId ?? ''),
    queryFn: () => api.document(selectedDocumentId ?? ''),
    enabled: Boolean(selectedDocumentId),
  });

  const versionQuery = useQuery({
    queryKey: ['document-version', selectedDocumentId, versionId],
    queryFn: () => api.documentVersion(selectedDocumentId ?? '', versionId ?? 0),
    enabled: Boolean(selectedDocumentId && versionId),
  });

  // Load a saved document into the editor exactly once per document selection.
  useEffect(() => {
    const doc = documentQuery.data?.document;
    if (!doc || doc.id === loadedDocId) return;
    setContent(doc.content);
    setBaseline(doc.content);
    setLoadedDocId(doc.id);
    setDocType(doc.doc_type);
    if (doc.template) setTemplate(doc.template);
  }, [documentQuery.data, loadedDocId]);

  // First-load convenience: open an existing document of the active type.
  useEffect(() => {
    if (initializedRef.current || !documents.length) return;
    initializedRef.current = true;
    if (selectedDocumentId) return;
    const match = documents.find((d) => d.doc_type === docType);
    if (match) setSelectedDocumentId(match.id);
  }, [documents, docType, selectedDocumentId]);

  useEffect(() => {
    setVersionId(null);
  }, [selectedDocumentId]);

  const docTypeInfo = docTypesQuery.data?.doc_types.find((d) => d.id === docType);
  const templates = templatesQuery.data?.templates ?? [];
  const providers = providersQuery.data?.providers ?? [];
  const configuredProviders = providers.filter((p) => p.configured);
  const dirty = content !== baseline;
  const wordCount = useMemo(() => content.trim().split(/\s+/).filter(Boolean).length, [content]);
  const parsed = useMemo(() => parseMarkdown(content), [content]);
  const filename = documents.find((d) => d.id === selectedDocumentId)?.filename ?? docTypeInfo?.filename ?? `${docType}.md`;

  const invalidateAfterGeneration = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.projectDocuments(projectId ?? '') });
    void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
    void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
    void queryClient.invalidateQueries({ queryKey: queryKeys.history({}) });
    if (projectId) void queryClient.invalidateQueries({ queryKey: queryKeys.project(projectId) });
  };

  const applyResult = (next: GenerationResult, options: { toastTitle: string }) => {
    setResult(next);
    setContent(next.content);
    setBaseline(next.content);
    setSelectedDocumentId(next.document_id);
    setLoadedDocId(next.document_id);
    setVerification(next.verification);
    setPlan(next.skill_plan);
    if (next.template) setTemplate(next.template);
    setStages(
      next.stages.map((stage) => ({
        key: stage.key,
        name: stage.name,
        status: stage.status,
        duration_ms: stage.duration_ms,
        error: stage.error,
      })),
    );
    setAudit(null);
    invalidateAfterGeneration();
    toast({ title: options.toastTitle, description: `${next.filename} · v${next.document_version}`, variant: 'success' });
  };

  const planMutation = useMutation({
    mutationFn: () =>
      api.skillPlan(projectId ?? '', {
        doc_type: docType,
        template: template || undefined,
        provider: provider || undefined,
        model: model || undefined,
      }),
    onSuccess: (data) => {
      setPlan(data.plan);
      setPreview(null);
      toast({ title: 'Skill plan ready', description: `${data.plan.selected_specialists.length} specialists selected from repository evidence.`, variant: 'success' });
    },
    onError: (error) => toastError(error, 'Could not build the skill plan'),
  });

  const previewMutation = useMutation({
    mutationFn: () =>
      api.previewTransmission(projectId ?? '', {
        doc_type: docType,
        template: template || undefined,
        provider: provider || undefined,
        model: model || undefined,
      }),
    onSuccess: (data) => {
      setPreview(data);
      setPreviewConfirmed(false);
      setPreviewOpen(true);
    },
    onError: (error) => toastError(error, 'Could not preview the transmission'),
  });

  const saveMutation = useMutation({
    mutationFn: () => api.updateDocument(selectedDocumentId ?? '', content),
    onSuccess: (data) => {
      setBaseline(content);
      toast({
        title: data.unchanged ? 'No changes to save' : `Saved version ${data.document.version}`,
        variant: data.unchanged ? 'default' : 'success',
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.document(selectedDocumentId ?? '') });
      void queryClient.invalidateQueries({ queryKey: queryKeys.projectDocuments(projectId ?? '') });
    },
    onError: (error) => toastError(error, 'Could not save the document'),
  });

  const saveToProjectMutation = useMutation({
    mutationFn: () => api.saveToProject(selectedDocumentId ?? ''),
    onSuccess: (data) => toast({ title: `Saved to project as ${data.filename}`, description: data.location, variant: 'success' }),
    onError: (error) => toastError(error, 'Could not write the file into the project'),
  });

  const verifyMutation = useMutation({
    mutationFn: () => api.verify(projectId ?? '', { content, doc_type: docType }),
    onSuccess: (data) => {
      setVerification(data.verification);
      setView('verification');
      toast({ title: 'Verification complete', description: `${data.verification.summary.verified ?? 0} verified · ${data.verification.summary.contradicted ?? 0} contradicted`, variant: 'success' });
    },
    onError: (error) => toastError(error, 'Verification failed'),
  });

  const auditMutation = useMutation({
    mutationFn: () => api.audit(projectId ?? '', { content, doc_type: docType, template: template || undefined }),
    onSuccess: (data) => {
      setAudit(data.audit);
      setAuditId(data.id);
      setView('audit');
      toast({ title: `Audit score ${Math.round(data.audit.score)} / 100`, description: `${data.audit.summary.errors} errors · ${data.audit.summary.warnings} warnings`, variant: data.audit.summary.errors ? 'warning' : 'success' });
    },
    onError: (error) => toastError(error, 'Audit failed'),
  });

  const improveMutation = useMutation({
    mutationFn: () =>
      api.improve(projectId ?? '', {
        doc_type: docType,
        template: template || undefined,
        provider: provider || undefined,
        model: model || undefined,
        audit_id: auditId ?? undefined,
      }),
    onSuccess: (data) => applyResult(data.result, { toastTitle: 'Draft improved with audit findings' }),
    onError: (error) => toastError(error, 'Could not improve the draft'),
  });

  const regenerateMutation = useMutation({
    mutationFn: (sectionTitle: string) =>
      api.regenerateSection(projectId ?? '', {
        doc_type: docType,
        section: sectionTitle,
        template: template || undefined,
        provider: provider || undefined,
        model: model || undefined,
      }),
    onSuccess: (data) => applyResult(data.result, { toastTitle: 'Section regenerated' }),
    onError: (error) => toastError(error, 'Section regeneration failed'),
  });

  const restoreMutation = useMutation({
    mutationFn: (id: number) => api.restoreVersion(selectedDocumentId ?? '', id),
    onSuccess: (data) => {
      setContent(data.document.content);
      setBaseline(data.document.content);
      setLoadedDocId(data.document.id);
      setVersionId(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.document(selectedDocumentId ?? '') });
      toast({ title: `Restored version ${data.restored_from.version}`, variant: 'success' });
    },
    onError: (error) => toastError(error, 'Could not restore the version'),
  });

  async function runGeneration() {
    if (!projectId) return;
    setPreviewOpen(false);
    setGenerating(true);
    setGenerationError(null);
    setStreamingText('');
    setStages(EMPTY_STAGES);
    setResult(null);
    setVerification(null);
    setAudit(null);
    const controller = new AbortController();
    abortRef.current = controller;

    const handleEvent = (event: StreamEvent) => {
      switch (event.type) {
        case 'stage_start':
          setStages((prev) => [
            ...prev.filter((s) => s.key !== event.stage),
            { key: event.stage, name: event.name, status: 'running' },
          ]);
          break;
        case 'delta':
          setStreamingText((prev) => prev + event.text);
          break;
        case 'stage_complete':
          setStages((prev) =>
            prev.map((s) =>
              s.key === event.stage ? { ...s, status: event.status, duration_ms: event.duration_ms ?? null, error: event.error ?? null } : s,
            ),
          );
          break;
        case 'warning':
          toast({ title: 'Generation warning', description: event.message, variant: 'warning' });
          break;
        case 'complete':
          setStreamingText(event.content);
          break;
        case 'result':
          applyResult(event.result, { toastTitle: 'Document generated' });
          break;
        case 'error':
          setGenerationError(event.error.message);
          toast({ title: 'Generation failed', description: event.error.message, variant: 'error' });
          break;
        default:
          break;
      }
    };

    try {
      await streamGeneration(
        projectId,
        {
          doc_type: docType,
          template: template || undefined,
          provider: provider || undefined,
          model: model || undefined,
        },
        handleEvent,
        controller.signal,
      );
    } catch (error) {
      if ((error as Error).name !== 'AbortError') {
        setGenerationError((error as Error).message);
        toastError(error, 'Generation failed');
      }
    } finally {
      setGenerating(false);
      abortRef.current = null;
    }
  }

  function selectDocument(id: string) {
    setSelectedDocumentId(id);
    setLoadedDocId(null);
    setPlan(null);
    setPreview(null);
    setResult(null);
    setVerification(null);
    setAudit(null);
    setVersionId(null);
  }

  function changeDocType(next: DocType) {
    setDocType(next);
    setPlan(null);
    setPreview(null);
    setVerification(null);
    setAudit(null);
    const match = documents.find((d) => d.doc_type === next);
    if (match) {
      selectDocument(match.id);
    } else {
      setSelectedDocumentId(null);
      setLoadedDocId(null);
      setContent('');
      setBaseline('');
      setResult(null);
    }
  }

  function newDraft() {
    setSelectedDocumentId(null);
    setLoadedDocId(null);
    setContent('');
    setBaseline('');
    setPlan(null);
    setPreview(null);
    setResult(null);
    setVerification(null);
    setAudit(null);
    setStages(EMPTY_STAGES);
    setStreamingText('');
    setGenerationError(null);
  }

  if (projectsLoading) return <LoadingBlock label="Loading workspace…" />;
  if (!projectId) {
    return (
      <div>
        <PageHeader icon={Wand2} title="Documentation Studio" description="Generate and edit evidence-grounded documentation." />
        <div className="p-6">
          <EmptyState icon={Wand2} title="Import a project first" description="The Studio reads a local repository snapshot to build evidence and plan specialist work." />
        </div>
      </div>
    );
  }

  const stageDone = stages.filter((s) => s.status === 'completed' || s.status === 'skipped').length;
  const progressValue = stages.length ? (stageDone / stages.length) * 100 : generating ? 8 : 0;
  const streamingChars = streamingText.length;

  return (
    <div className="pb-10">
      <PageHeader
        icon={Wand2}
        title="Documentation Studio"
        description={`Generate, edit and verify documentation for ${project?.name ?? 'the active project'}. The pipeline is sequential — not parallel agents.`}
        actions={
          <>
            <ProjectPicker compact />
            <Button variant="outline" size="sm" onClick={() => saveMutation.mutate()} disabled={!selectedDocumentId || !dirty} loading={saveMutation.isPending}>
              <Save /> Save
            </Button>
            <Button size="sm" onClick={() => previewMutation.mutate()} loading={previewMutation.isPending} disabled={generating}>
              <Sparkles /> Generate
            </Button>
          </>
        }
      />

      <div className="space-y-4 px-6 py-4">
        {providersQuery.data && configuredProviders.length === 0 && (
          <Alert variant="warning" title="No AI provider configured">
            You can build skill plans, preview the evidence package and edit Markdown. Generation requires a provider key.{' '}
            <Link to="/providers" className="font-medium text-accent hover:underline">
              Configure a provider
            </Link>
            .
          </Alert>
        )}

        <Card>
          <CardContent className="grid gap-3 px-4 py-3 md:grid-cols-2 xl:grid-cols-6">
            <div className="space-y-1">
              <Label htmlFor="studio-doc-type">Document type</Label>
              <Select id="studio-doc-type" value={docType} onChange={(e) => changeDocType(e.target.value as DocType)}>
                {(docTypesQuery.data?.doc_types ?? []).map((info) => (
                  <option key={info.id} value={info.id}>
                    {info.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="studio-template">Template</Label>
              <Select id="studio-template" value={template} onChange={(e) => setTemplate(e.target.value)}>
                <option value="">Auto / default</option>
                {templates.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="studio-document">Saved document</Label>
              <Select
                id="studio-document"
                value={selectedDocumentId ?? ''}
                onChange={(e) => (e.target.value ? selectDocument(e.target.value) : newDraft())}
              >
                <option value="">New unsaved draft</option>
                {documents.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.filename} · v{doc.version}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="studio-provider">Provider</Label>
              <Select id="studio-provider" value={provider} onChange={(e) => setProvider(e.target.value)}>
                <option value="">Default provider</option>
                {configuredProviders.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                    {p.is_default ? ' (default)' : ''}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="studio-model">Model override</Label>
              <Input id="studio-model" value={model} onChange={(e) => setModel(e.target.value)} placeholder="Provider default" />
            </div>
            <div className="flex items-end gap-2">
              <Button variant="outline" className="flex-1" onClick={() => planMutation.mutate()} loading={planMutation.isPending}>
                <ClipboardCheck /> Plan
              </Button>
              <Button variant="ghost" size="icon" title="New unsaved draft" onClick={newDraft}>
                <Plus />
              </Button>
            </div>
          </CardContent>
        </Card>

        {generating && (
          <Card className="border-primary/30">
            <CardContent className="space-y-3 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Spinner />
                <span className="text-[12.5px] font-medium">Generating {docTypeInfo?.label ?? docType}…</span>
                <span className="text-[11px] text-muted-foreground">
                  {formatNumber(streamingChars)} characters streamed · sequential pipeline
                </span>
                <Button
                  variant="destructive-outline"
                  size="sm"
                  className="ml-auto"
                  onClick={() => abortRef.current?.abort()}
                >
                  <Square /> Stop
                </Button>
              </div>
              <Progress value={progressValue} />
              <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                {stages.map((stage) => (
                  <div key={stage.key} className="flex items-center gap-2 rounded border border-border/60 px-2 py-1 text-[11px]">
                    {stage.status === 'completed' && <CheckCircle2 className="h-3.5 w-3.5 text-success" />}
                    {stage.status === 'running' && <Spinner className="h-3.5 w-3.5" />}
                    {stage.status === 'failed' && <X className="h-3.5 w-3.5 text-destructive" />}
                    {stage.status === 'skipped' && <X className="h-3.5 w-3.5 text-muted-foreground" />}
                    {stage.status === 'pending' && <span className="h-3.5 w-3.5 rounded-full border border-border" />}
                    <span className="min-w-0 flex-1 truncate">{stage.name}</span>
                    <span className="text-[10px] text-muted-foreground">{stage.duration_ms ? formatDuration(stage.duration_ms) : stage.status}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {generationError && (
          <Alert variant="danger" title="Generation failed">
            {generationError}
          </Alert>
        )}

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <Card className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
              <Tabs value={view} onValueChange={setView}>
                <TabsList>
                  <TabsTrigger value="edit">
                    <Pencil className="h-3.5 w-3.5" /> Editor
                  </TabsTrigger>
                  <TabsTrigger value="preview">
                    <Eye className="h-3.5 w-3.5" /> Preview
                  </TabsTrigger>
                  <TabsTrigger value="sections">
                    <ListTree className="h-3.5 w-3.5" /> Sections
                  </TabsTrigger>
                  <TabsTrigger value="versions">
                    <History className="h-3.5 w-3.5" /> Versions
                  </TabsTrigger>
                  <TabsTrigger value="verification">
                    <ShieldCheck className="h-3.5 w-3.5" /> Verification
                  </TabsTrigger>
                  <TabsTrigger value="audit">
                    <ClipboardCheck className="h-3.5 w-3.5" /> Audit
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              <div className="ml-auto flex items-center gap-1">
                {dirty && <Badge variant="warning">Unsaved changes</Badge>}
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title="Copy Markdown"
                  onClick={async () => {
                    const ok = await copyToClipboard(content);
                    toast({ title: ok ? 'Markdown copied' : 'Could not copy', variant: ok ? 'success' : 'error' });
                  }}
                  disabled={!content}
                >
                  <Copy />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title="Download Markdown"
                  onClick={() => downloadText(filename, content)}
                  disabled={!content}
                >
                  <Download />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title="Write into the project's generated/ folder"
                  onClick={() => saveToProjectMutation.mutate()}
                  disabled={!selectedDocumentId}
                >
                  <FileDown />
                </Button>
              </div>
            </div>

            <div className="min-h-[520px]">
              <Tabs value={view} onValueChange={setView}>
                <TabsContent value="edit">
                  {generating && streamingText ? (
                    <div className="h-[520px]">
                      <CodeEditor value={streamingText} language="markdown" readOnly height="520px" aria-label="Streaming generated Markdown" />
                    </div>
                  ) : content ? (
                    <CodeEditor value={content} onChange={setContent} language="markdown" height="520px" aria-label="Document Markdown editor" />
                  ) : (
                    <div className="flex h-[520px] items-center justify-center p-6">
                      <EmptyState
                        icon={FileText}
                        title="Nothing in the editor yet"
                        description="Generate a document, load a saved one, or start typing. Saving an unsaved draft requires generation first."
                        action={
                          <Button size="sm" onClick={() => previewMutation.mutate()}>
                            <Sparkles /> Prepare generation
                          </Button>
                        }
                      />
                    </div>
                  )}
                </TabsContent>

                <TabsContent value="preview">
                  <div className="max-h-[620px] overflow-y-auto px-6 py-5">
                    <MarkdownPreview markdown={content} emptyText="Generate or load a document to preview it." />
                  </div>
                </TabsContent>

                <TabsContent value="sections">
                  <div className="max-h-[620px] overflow-y-auto px-4 py-3">
                    {parsed.sections.length === 0 && (
                      <p className="py-8 text-center text-[12px] text-muted-foreground">No level-2 sections detected yet. Generate a draft to see its outline.</p>
                    )}
                    <div className="space-y-1.5">
                      {parsed.sections.map((section, index) => (
                        <div key={section.id} className="flex items-center gap-2 rounded-md border border-border/70 px-2.5 py-2">
                          <span className="w-5 text-right font-mono text-[10.5px] text-muted-foreground">{index + 1}</span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[12px] font-medium">{section.title}</p>
                            <p className="truncate text-[10.5px] text-muted-foreground">{plainTextPreview(section.body, 110) || 'Empty section'}</p>
                          </div>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="Move up"
                            disabled={index === 0}
                            onClick={() => setContent(reorderSections(content, moveId(parsed.sections.map((s) => s.id), index, -1)))}
                          >
                            <ArrowUp />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="Move down"
                            disabled={index === parsed.sections.length - 1}
                            onClick={() => setContent(reorderSections(content, moveId(parsed.sections.map((s) => s.id), index, 1)))}
                          >
                            <ArrowDown />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="Regenerate this section"
                            disabled={generating || regenerateMutation.isPending}
                            onClick={() => regenerateMutation.mutate(section.title)}
                          >
                            {regenerateMutation.isPending && regenerateMutation.variables === section.title ? <Spinner className="h-3.5 w-3.5" /> : <RefreshCw />}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="Remove section"
                            onClick={() => setContent(removeSection(content, section.id))}
                          >
                            <Trash2 className="text-destructive" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="versions">
                  <div className="max-h-[620px] overflow-y-auto px-4 py-3">
                    {!selectedDocumentId && <p className="py-8 text-center text-[12px] text-muted-foreground">Versions appear after a generated document is saved.</p>}
                    {documentQuery.isLoading && <LoadingBlock label="Loading versions…" />}
                    {documentQuery.data && (
                      <div className="grid gap-3 lg:grid-cols-[240px_minmax(0,1fr)]">
                        <div className="space-y-1">
                          <button
                            type="button"
                            onClick={() => setVersionId(null)}
                            className={`w-full rounded border px-2 py-1.5 text-left text-[11.5px] ${
                              versionId === null ? 'border-primary/40 bg-primary/10' : 'border-border/70 hover:bg-secondary/40'
                            }`}
                          >
                            Current draft · {formatNumber(wordCount)} words
                          </button>
                          {documentQuery.data.document.versions.map((version) => (
                            <button
                              key={version.id}
                              type="button"
                              onClick={() => setVersionId(version.id)}
                              className={`w-full rounded border px-2 py-1.5 text-left text-[11.5px] ${
                                versionId === version.id ? 'border-primary/40 bg-primary/10' : 'border-border/70 hover:bg-secondary/40'
                              }`}
                            >
                              <span className="flex items-center justify-between gap-2">
                                <span className="font-medium">v{version.version}</span>
                                <span className="text-[10px] text-muted-foreground">{timeAgo(version.created_at)}</span>
                              </span>
                              <span className="mt-0.5 block truncate text-[10.5px] text-muted-foreground">
                                {version.label} · {formatNumber(version.content_length)} chars
                              </span>
                            </button>
                          ))}
                        </div>
                        <div className="min-w-0">
                          {versionId === null && (
                            <div className="rounded-md border border-border bg-muted/20 px-3 py-6 text-center text-[12px] text-muted-foreground">
                              Select a saved version to compare it with the current draft and restore it.
                            </div>
                          )}
                          {versionQuery.isLoading && <LoadingBlock label="Loading version…" />}
                          {versionQuery.data && (
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge variant="secondary">v{versionQuery.data.version.version}</Badge>
                                <span className="text-[11px] text-muted-foreground">{versionQuery.data.version.label}</span>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="ml-auto"
                                  onClick={() => restoreMutation.mutate(versionQuery.data.version.id)}
                                  loading={restoreMutation.isPending}
                                >
                                  <History /> Restore this version
                                </Button>
                              </div>
                              <p className="mono-label">Diff · saved version → current draft</p>
                              <LineDiffView oldText={versionQuery.data.version.content} newText={content} className="max-h-[420px]" />
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </TabsContent>

                <TabsContent value="verification">
                  <div className="max-h-[620px] overflow-y-auto px-4 py-3">
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <Button size="sm" variant="outline" onClick={() => verifyMutation.mutate()} loading={verifyMutation.isPending} disabled={!content}>
                        <ShieldCheck /> Verify current content
                      </Button>
                      {verification && (
                        <div className="flex flex-wrap gap-1.5">
                          {(['verified', 'partially_verified', 'unverified', 'contradicted'] as const).map((status) => (
                            <span key={status} className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                              <StatusBadge status={status} /> {verification.summary[status] ?? 0}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    {!verification && <p className="py-8 text-center text-[12px] text-muted-foreground">Run static verification to compare commands, paths and claims against the repository evidence.</p>}
                    {verification && (
                      <div className="space-y-1.5">
                        {verification.claims.length === 0 && <p className="py-4 text-center text-[12px] text-muted-foreground">No checkable claims were found.</p>}
                        {verification.claims.map((claim) => (
                          <div key={claim.id} className="rounded-md border border-border/70 px-3 py-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusBadge status={claim.status} />
                              <Badge variant="outline">{claim.type}</Badge>
                              <span className="ml-auto text-[10.5px] text-muted-foreground">
                                {claim.section || '—'} {claim.line ? `· line ${claim.line}` : ''}
                              </span>
                            </div>
                            <p className="mt-1 text-[12px] font-medium">{claim.claim}</p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">{claim.evidence}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </TabsContent>

                <TabsContent value="audit">
                  <div className="max-h-[620px] overflow-y-auto px-4 py-3">
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <Button size="sm" variant="outline" onClick={() => auditMutation.mutate()} loading={auditMutation.isPending} disabled={!content}>
                        <ClipboardCheck /> Audit current content
                      </Button>
                      {audit && selectedDocumentId && (
                        <Button size="sm" onClick={() => improveMutation.mutate()} loading={improveMutation.isPending}>
                          <Sparkles /> Improve with audit findings
                        </Button>
                      )}
                      {audit && !selectedDocumentId && <span className="text-[11px] text-muted-foreground">Save or generate the document before improving it.</span>}
                    </div>
                    {!audit && <p className="py-8 text-center text-[12px] text-muted-foreground">Run an evidence-based audit to score the draft and surface concrete issues.</p>}
                    {audit && (
                      <div className="space-y-3">
                        <div className="flex items-center gap-4">
                          <ScoreRing score={audit.score} label="Score" />
                          <div className="text-[11.5px]">
                            <p className="font-medium">{audit.summary.total} findings</p>
                            <p className="text-muted-foreground">
                              {audit.summary.errors} errors · {audit.summary.warnings} warnings · {audit.summary.recommendations} recommendations
                            </p>
                            <p className="mt-1 max-w-xl text-[10.5px] text-muted-foreground">{audit.disclaimer}</p>
                          </div>
                        </div>
                        <div className="space-y-1.5">
                          {audit.findings.slice(0, 40).map((finding) => (
                            <div key={finding.id} className="rounded-md border border-border/70 px-3 py-2">
                              <div className="flex items-center gap-2">
                                <Badge variant={finding.severity === 'error' ? 'danger' : finding.severity === 'warning' ? 'warning' : 'info'}>
                                  {finding.severity}
                                </Badge>
                                <span className="text-[11px] text-muted-foreground">{finding.category}</span>
                                <span className="ml-auto text-[10px] text-muted-foreground">{finding.location}</span>
                              </div>
                              <p className="mt-1 text-[12px] font-medium">{finding.title}</p>
                              <p className="mt-0.5 text-[11px] text-muted-foreground">{finding.description}</p>
                              {finding.suggestion && <p className="mt-1 text-[11px] text-accent">{finding.suggestion}</p>}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </TabsContent>
              </Tabs>
            </div>
          </Card>

          <div className="space-y-4">
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <CardTitle>Skill plan</CardTitle>
                  <CardDescription>Specialists selected from evidence.</CardDescription>
                </div>
                <Button variant="ghost" size="icon-sm" onClick={() => planMutation.mutate()} loading={planMutation.isPending} title="Build plan">
                  <RefreshCw />
                </Button>
              </CardHeader>
              <CardContent>
                {!plan && (
                  <p className="text-[11.5px] text-muted-foreground">
                    Build a plan to see which of the ten built-in specialists apply, why they were selected and the sequential stages that will run.
                  </p>
                )}
                {plan && (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="accent">{plan.template_name}</Badge>
                      <Badge variant="outline">{plan.execution_model.stage_count} stages</Badge>
                    </div>
                    <p className="text-[10.5px] text-muted-foreground">{plan.execution_model.description}</p>
                    <div className="space-y-1">
                      {plan.selected_specialists.map((specialist) => (
                        <div key={specialist.id} className="rounded border border-border/70 px-2 py-1.5">
                          <p className="text-[11.5px] font-medium">{specialist.name}</p>
                          <p className="text-[10.5px] text-muted-foreground">{specialist.reason}</p>
                        </div>
                      ))}
                    </div>
                    <Link to="/skills" className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline">
                      Inspect full plan <ArrowUp className="h-3 w-3 rotate-45" />
                    </Link>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Evidence transmission</CardTitle>
                <CardDescription>Exactly what will be sent to the provider.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <Button variant="outline" size="sm" className="w-full" onClick={() => previewMutation.mutate()} loading={previewMutation.isPending}>
                  <Eye /> Preview evidence package
                </Button>
                {preview && (
                  <div className="space-y-1 text-[11px] text-muted-foreground">
                    <p>
                      <span className="text-foreground">{preview.provider_label}</span> · {preview.model}
                    </p>
                    <p>
                      {preview.files.length} files · {formatNumber(preview.total_chars)} characters · {formatNumber(preview.redactions)} redactions
                    </p>
                    {preview.excluded_by_user.length > 0 && <p>{preview.excluded_by_user.length} paths excluded by your settings.</p>}
                    <p className="text-[10.5px]">{preview.notice}</p>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Draft status</CardTitle>
                <CardDescription>Local metadata for the current editor content.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-1 text-[11px]">
                <Row label="Document" value={filename} />
                <Row label="Words" value={formatNumber(wordCount)} />
                <Row label="Characters" value={formatNumber(content.length)} />
                <Row label="Est. tokens" value={formatNumber(estimateTokens(content))} />
                <Row label="Sections" value={String(parsed.sections.length)} />
                <Row label="Provider" value={result ? `${result.provider} · ${result.model}` : provider || 'default'} />
                <Row label="Status" value={dirty ? 'Unsaved changes' : selectedDocumentId ? 'Saved' : 'Not saved'} />
                {result && <Row label="Evidence" value={`${result.evidence_paths.length} files · ${result.evidence_redactions} redactions`} />}
              </CardContent>
            </Card>

            {verification && (
              <Card>
                <CardHeader className="flex-row items-center justify-between">
                  <CardTitle>Verification</CardTitle>
                  <Button variant="ghost" size="icon-sm" onClick={() => setView('verification')} title="Open verification">
                    <ShieldCheck />
                  </Button>
                </CardHeader>
                <CardContent className="space-y-1.5">
                  {(['verified', 'partially_verified', 'unverified', 'contradicted'] as const).map((status) => (
                    <div key={status} className="flex items-center justify-between text-[11px]">
                      <StatusBadge status={status} />
                      <span className="tabular-nums text-muted-foreground">{verification.summary[status] ?? 0}</span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            {result?.warnings && result.warnings.length > 0 && (
              <Alert variant="warning" title="Generation warnings">
                <ul className="list-disc space-y-0.5 pl-4">
                  {result.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </Alert>
            )}
          </div>
        </div>

        {result && result.stages.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Executed pipeline</CardTitle>
              <CardDescription>
                {result.provider} · {result.model} · {formatNumber(result.usage.prompt_tokens)} prompt / {formatNumber(result.usage.completion_tokens)} completion tokens
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
              {result.stages.map((stage) => (
                <div key={stage.index} className="rounded-md border border-border/70 px-2.5 py-2">
                  <div className="flex items-center gap-1.5">
                    {stage.status === 'completed' ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                    ) : stage.status === 'failed' ? (
                      <AlertTriangle className="h-3.5 w-3.5 text-destructive" />
                    ) : (
                      <span className="h-3.5 w-3.5 rounded-full border border-border" />
                    )}
                    <span className="truncate text-[11.5px] font-medium">{stage.name}</span>
                    <span className="ml-auto text-[10px] text-muted-foreground">{stage.duration_ms ? formatDuration(stage.duration_ms) : stage.status}</span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[10.5px] text-muted-foreground">{stage.specialist_names.join(', ') || 'Core stage'}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {planMutation.isError && <ErrorState message={(planMutation.error as Error).message} onRetry={() => planMutation.mutate()} />}
        {regenerateMutation.isPending && (
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Spinner /> Regenerating “{regenerateMutation.variables}” and merging it into the document…
          </p>
        )}
      </div>

      <Dialog
        open={previewOpen}
        onOpenChange={(open) => setPreviewOpen(open)}
        title="Confirm evidence transmission"
        description="Review exactly which repository evidence will be sent. Nothing has been sent yet."
        size="xl"
        dismissible={!generating}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPreviewOpen(false)} disabled={generating}>
              Cancel
            </Button>
            <Button onClick={() => void runGeneration()} disabled={!previewConfirmed} loading={generating}>
              <Play /> Send evidence & generate
            </Button>
          </>
        }
      >
        {preview && (
          <div className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-3">
              <InfoBox label="Provider" value={preview.provider_label} />
              <InfoBox label="Model" value={preview.model} />
              <InfoBox label="Template" value={preview.template_name} />
            </div>
            <Alert variant="info" title="Transmission notice">
              {preview.notice}
            </Alert>
            <div className="grid gap-2 sm:grid-cols-4">
              <InfoBox label="Files" value={formatNumber(preview.files.length)} />
              <InfoBox label="Characters" value={formatNumber(preview.total_chars)} />
              <InfoBox label="Redactions" value={formatNumber(preview.redactions)} />
              <InfoBox label="User exclusions" value={formatNumber(preview.excluded_by_user.length)} />
            </div>

            <div>
              <p className="mono-label mb-1.5">Sequential stages</p>
              <div className="flex flex-wrap gap-1.5">
                {preview.stages.map((stage) => (
                  <Badge key={stage.key} variant="secondary" className="normal-case">
                    {stage.name}
                    {stage.specialists.length > 0 ? ` · ${stage.specialists.length} specialists` : ''}
                  </Badge>
                ))}
              </div>
            </div>

            <div>
              <p className="mono-label mb-1.5">Files in the evidence package</p>
              <div className="max-h-[240px] overflow-y-auto rounded-md border border-border">
                <table className="w-full text-[11px]">
                  <thead className="sticky top-0 bg-muted">
                    <tr className="text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                      <th className="px-2 py-1.5 font-medium">Path</th>
                      <th className="px-2 py-1.5 text-right font-medium">Chars</th>
                      <th className="px-2 py-1.5 text-right font-medium">Redactions</th>
                      <th className="px-2 py-1.5 text-right font-medium">Flags</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.files.map((file) => (
                      <tr key={file.path} className="border-t border-border/60">
                        <td className="px-2 py-1 font-mono">{file.path}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{formatNumber(file.chars)}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{file.redactions}</td>
                        <td className="px-2 py-1 text-right text-[10px] text-muted-foreground">
                          {file.truncated ? 'truncated ' : ''}
                          {file.injection_lines_removed ? `${file.injection_lines_removed} injection ` : ''}
                          {file.had_secret_findings ? 'secrets' : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {preview.excluded_by_user.length > 0 && (
              <div>
                <p className="mono-label mb-1">Excluded by your settings</p>
                <div className="flex flex-wrap gap-1">
                  {preview.excluded_by_user.map((path) => (
                    <Badge key={path} variant="outline" className="normal-case">
                      {path}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            <label className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-[12px]">
              <input
                type="checkbox"
                checked={previewConfirmed}
                onChange={(e) => setPreviewConfirmed(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[hsl(var(--warning))]"
              />
              <span>
                I understand that the files listed above will be sent to <strong>{preview.provider_label}</strong> using the model{' '}
                <strong>{preview.model}</strong>. ReadSage never sends API keys or files excluded by your settings.
              </span>
            </label>
          </div>
        )}
      </Dialog>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border/50 py-0.5 last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 truncate text-right font-medium">{value}</span>
    </div>
  );
}

function InfoBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border bg-muted/20 px-2.5 py-1.5">
      <p className="mono-label">{label}</p>
      <p className="mt-0.5 truncate text-[12px] font-medium">{value}</p>
    </div>
  );
}

function moveId(ids: string[], index: number, delta: number): string[] {
  const next = [...ids];
  const target = index + delta;
  if (target < 0 || target >= next.length) return ids;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

// Re-exported here to keep the Studio's import list small and explicit.
