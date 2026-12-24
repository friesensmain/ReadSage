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
  LayoutTemplate,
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
import { HistoryPage } from '@/pages/HistoryPage';
import { SkillsPage } from '@/pages/SkillsPage';
import { TemplatesPage } from '@/pages/TemplatesPage';
import { useTranslation } from '@/i18n';
import { LANGUAGES, languageMeta } from '@/i18n/languages';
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
  DocLanguage,
  DocType,
  GenerationResult,
  SkillPlan,
  TransmissionPreview,
  VerificationResult,
} from '@/types';

type StudioTab = 'generate' | 'history' | 'skills' | 'templates';

interface StageProgress {
  key: string;
  name: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
  duration_ms?: number | null;
  error?: string | null;
}

const EMPTY_STAGES: StageProgress[] = [];

// Stand-ins used to keep the confirmation sentence as one translated string
// while rendering the provider and model names in bold.
const CONFIRM_PROVIDER_MARKER = '__STUDIO_PROVIDER__';
const CONFIRM_MODEL_MARKER = '__STUDIO_MODEL__';
const CONFIRM_MARKER_PATTERN = /(__STUDIO_PROVIDER__|__STUDIO_MODEL__)/;

function renderConfirmMessage(text: string, provider: string, model: string) {
  return text.split(CONFIRM_MARKER_PATTERN).map((part, index) => {
    if (part === CONFIRM_PROVIDER_MARKER) return <strong key={index}>{provider}</strong>;
    if (part === CONFIRM_MODEL_MARKER) return <strong key={index}>{model}</strong>;
    return part;
  });
}

export function StudioPage() {
  const { project, projectId, isLoading: projectsLoading } = useActiveProject();
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const setActiveProject = useUiStore((s) => s.setActiveProjectId);
  const { t } = useTranslation();

  const docTypesQuery = useDocTypesQuery();
  const templatesQuery = useTemplatesQuery();
  const providersQuery = useProvidersQuery();
  const settingsQuery = useSettingsQuery();

  const tabParam = params.get('tab');
  const tab: StudioTab = tabParam === 'history' || tabParam === 'skills' || tabParam === 'templates' ? tabParam : 'generate';
  const [docType, setDocType] = useState<DocType>((params.get('doc') as DocType | null) ?? 'readme');
  const [template, setTemplate] = useState(params.get('template') ?? '');
  const [provider, setProvider] = useState('');
  const [model, setModel] = useState('');
  // Explicit document language chosen for this Studio session. When empty the
  // backend falls back to the saved preference (new documents) or to the
  // existing document's language (improve / section regeneration).
  const [language, setLanguage] = useState<DocLanguage | ''>('');
  const defaultDocLanguage: DocLanguage = settingsQuery.data?.preferences.default_doc_language ?? 'en';
  const effectiveLanguage: DocLanguage = language || defaultDocLanguage;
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
  const previousProjectRef = useRef<string | null | undefined>(undefined);
  const resettingRef = useRef(false);
  const requestedProjectRef = useRef<string | null>(null);
  const [projectEpoch, setProjectEpoch] = useState(0);

  useEffect(() => {
    const requested = params.get('project');
    if (requested && requested !== requestedProjectRef.current) {
      requestedProjectRef.current = requested;
      setActiveProject(requested);
    }
  }, [params, setActiveProject]);

  // Reset all project-scoped state when the active project changes (e.g. via
  // the ProjectPicker on another tab) so a document, plan or stream from the
  // previous project never bleeds into the new one.
  useEffect(() => {
    const previous = previousProjectRef.current;
    previousProjectRef.current = projectId;
    if (previous === undefined || (previous === null && projectId !== null)) return;
    if (previous === projectId) return;
    abortRef.current?.abort();
    abortRef.current = null;
    initializedRef.current = false;
    resettingRef.current = true;
    setGenerating(false);
    setSelectedDocumentId(null);
    setLoadedDocId(null);
    setContent('');
    setBaseline('');
    setView('edit');
    setPlan(null);
    setPreview(null);
    setPreviewOpen(false);
    setPreviewConfirmed(false);
    setResult(null);
    setVerification(null);
    setAudit(null);
    setAuditId(null);
    setStages(EMPTY_STAGES);
    setStreamingText('');
    setGenerationError(null);
    setVersionId(null);
    setLanguage('');
    setProvider('');
    setModel('');
    setDocType('readme');
    setTemplate(settingsQuery.data?.preferences.default_template ?? '');
    setProjectEpoch((epoch) => epoch + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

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
    if (resettingRef.current) {
      resettingRef.current = false;
      return;
    }
    if (initializedRef.current || !documents.length) return;
    initializedRef.current = true;
    if (selectedDocumentId) return;
    const match = documents.find((d) => d.doc_type === docType);
    if (match) setSelectedDocumentId(match.id);
  }, [documents, docType, selectedDocumentId, projectEpoch]);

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
        language: language || undefined,
      }),
    onSuccess: (data) => {
      setPlan(data.plan);
      setPreview(null);
      toast({
        title: t('studio.toast.planReadyTitle'),
        description: t('studio.toast.planReadyDescription', { count: data.plan.selected_specialists.length }),
        variant: 'success',
      });
    },
    onError: (error) => toastError(error, t('studio.toast.planFailed')),
  });

  const previewMutation = useMutation({
    mutationFn: () =>
      api.previewTransmission(projectId ?? '', {
        doc_type: docType,
        template: template || undefined,
        provider: provider || undefined,
        model: model || undefined,
        language: language || undefined,
      }),
    onSuccess: (data) => {
      setPreview(data);
      setPreviewConfirmed(false);
      setPreviewOpen(true);
    },
    onError: (error) => toastError(error, t('studio.toast.previewFailed')),
  });

  const saveMutation = useMutation({
    mutationFn: () => api.updateDocument(selectedDocumentId ?? '', content),
    onSuccess: (data) => {
      setBaseline(content);
      toast({
        title: data.unchanged ? t('studio.toast.noChanges') : t('studio.toast.savedVersion', { version: data.document.version }),
        variant: data.unchanged ? 'default' : 'success',
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.document(selectedDocumentId ?? '') });
      void queryClient.invalidateQueries({ queryKey: queryKeys.projectDocuments(projectId ?? '') });
    },
    onError: (error) => toastError(error, t('studio.toast.saveFailed')),
  });

  const saveToProjectMutation = useMutation({
    mutationFn: () => api.saveToProject(selectedDocumentId ?? ''),
    onSuccess: (data) =>
      toast({ title: t('studio.toast.savedToProject', { filename: data.filename }), description: data.location, variant: 'success' }),
    onError: (error) => toastError(error, t('studio.toast.saveToProjectFailed')),
  });

  const verifyMutation = useMutation({
    mutationFn: () => api.verify(projectId ?? '', { content, doc_type: docType }),
    onSuccess: (data) => {
      setVerification(data.verification);
      setView('verification');
      toast({
        title: t('studio.verification.toastTitle'),
        description: t('studio.verification.toastDescription', {
          verified: data.verification.summary.verified ?? 0,
          contradicted: data.verification.summary.contradicted ?? 0,
        }),
        variant: 'success',
      });
    },
    onError: (error) => toastError(error, t('studio.verification.toastFailed')),
  });

  const auditMutation = useMutation({
    mutationFn: () => api.audit(projectId ?? '', { content, doc_type: docType, template: template || undefined }),
    onSuccess: (data) => {
      setAudit(data.audit);
      setAuditId(data.id);
      setView('audit');
      toast({
        title: t('studio.audit.toastTitle', { score: Math.round(data.audit.score) }),
        description: t('studio.audit.toastDescription', { errors: data.audit.summary.errors, warnings: data.audit.summary.warnings }),
        variant: data.audit.summary.errors ? 'warning' : 'success',
      });
    },
    onError: (error) => toastError(error, t('studio.audit.toastFailed')),
  });

  const improveMutation = useMutation({
    mutationFn: () =>
      api.improve(projectId ?? '', {
        doc_type: docType,
        template: template || undefined,
        provider: provider || undefined,
        model: model || undefined,
        audit_id: auditId ?? undefined,
        language: language || undefined,
      }),
    onSuccess: (data) => applyResult(data.result, { toastTitle: t('studio.toast.improved') }),
    onError: (error) => toastError(error, t('studio.toast.improveFailed')),
  });

  const regenerateMutation = useMutation({
    mutationFn: (sectionTitle: string) =>
      api.regenerateSection(projectId ?? '', {
        doc_type: docType,
        section: sectionTitle,
        template: template || undefined,
        provider: provider || undefined,
        model: model || undefined,
        language: language || undefined,
      }),
    onSuccess: (data) => applyResult(data.result, { toastTitle: t('studio.toast.sectionRegenerated') }),
    onError: (error) => toastError(error, t('studio.toast.regenerateFailed')),
  });

  const restoreMutation = useMutation({
    mutationFn: (id: number) => api.restoreVersion(selectedDocumentId ?? '', id),
    onSuccess: (data) => {
      setContent(data.document.content);
      setBaseline(data.document.content);
      setLoadedDocId(data.document.id);
      setVersionId(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.document(selectedDocumentId ?? '') });
      toast({ title: t('studio.toast.restoredVersion', { version: data.restored_from.version }), variant: 'success' });
    },
    onError: (error) => toastError(error, t('studio.toast.restoreFailed')),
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
          toast({ title: t('studio.toast.warningTitle'), description: event.message, variant: 'warning' });
          break;
        case 'complete':
          setStreamingText(event.content);
          break;
        case 'result':
          applyResult(event.result, { toastTitle: t('studio.toast.generated') });
          break;
        case 'error':
          setGenerationError(event.error.message);
          toast({ title: t('studio.error.generationFailed'), description: event.error.message, variant: 'error' });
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
          language: language || undefined,
        },
        handleEvent,
        controller.signal,
      );
    } catch (error) {
      if ((error as Error).name !== 'AbortError') {
        setGenerationError((error as Error).message);
        toastError(error, t('studio.error.generationFailed'));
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

  function changeTab(next: string) {
    const nextParams = new URLSearchParams(params);
    if (next === 'generate') nextParams.delete('tab');
    else nextParams.set('tab', next);
    setParams(nextParams, { replace: true });
  }

  const stageDone = stages.filter((s) => s.status === 'completed' || s.status === 'skipped').length;
  const progressValue = stages.length ? (stageDone / stages.length) * 100 : generating ? 8 : 0;
  const streamingChars = streamingText.length;

  return (
    <div className="pb-10">
      <PageHeader
        icon={Wand2}
        title={t('studio.title')}
        description={t('studio.description', { project: project?.name ?? t('studio.activeProjectFallback') })}
        actions={
          tab === 'generate' && projectId ? (
            <>
              <ProjectPicker compact />
              <Button variant="outline" size="sm" onClick={() => saveMutation.mutate()} disabled={!selectedDocumentId || !dirty} loading={saveMutation.isPending}>
                <Save /> {t('studio.actions.save')}
              </Button>
              <Button size="sm" onClick={() => previewMutation.mutate()} loading={previewMutation.isPending} disabled={generating}>
                <Sparkles /> {t('studio.actions.generate')}
              </Button>
            </>
          ) : undefined
        }
      />

      <div className="px-6 pt-3">
        <Tabs value={tab} onValueChange={changeTab}>
          <TabsList>
            <TabsTrigger value="generate">
              <Wand2 className="h-3.5 w-3.5" /> {t('studio.tab.generate')}
            </TabsTrigger>
            <TabsTrigger value="history">
              <History className="h-3.5 w-3.5" /> {t('studio.tab.history')}
            </TabsTrigger>
            <TabsTrigger value="skills">
              <Sparkles className="h-3.5 w-3.5" /> {t('studio.tab.skills')}
            </TabsTrigger>
            <TabsTrigger value="templates">
              <LayoutTemplate className="h-3.5 w-3.5" /> {t('studio.tab.templates')}
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {tab === 'history' && <HistoryPage embedded />}
      {tab === 'skills' && <SkillsPage embedded />}
      {tab === 'templates' && <TemplatesPage embedded />}

      {tab === 'generate' && (projectsLoading ? (
        <LoadingBlock label={t('studio.loadingWorkspace')} />
      ) : !projectId ? (
        <div className="p-6">
          <EmptyState icon={Wand2} title={t('studio.noProject.title')} description={t('studio.noProject.description')} />
        </div>
      ) : (
      <>
      <div className="space-y-4 px-6 py-4">
        {providersQuery.data && configuredProviders.length === 0 && (
          <Alert variant="warning" title={t('studio.noProvider.title')}>
            {t('studio.noProvider.body')}{' '}
            <Link to="/connections?tab=providers" className="font-medium text-accent hover:underline">
              {t('studio.noProvider.configure')}
            </Link>
            .
          </Alert>
        )}

        <Card>
          <CardContent className="grid gap-3 px-4 py-3 md:grid-cols-2 xl:grid-cols-4">
            <div className="space-y-1">
              <Label htmlFor="studio-doc-type">{t('studio.form.docType')}</Label>
              <Select id="studio-doc-type" value={docType} onChange={(e) => changeDocType(e.target.value as DocType)}>
                {(docTypesQuery.data?.doc_types ?? []).map((info) => (
                  <option key={info.id} value={info.id}>
                    {info.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="studio-template">{t('studio.form.template')}</Label>
              <Select id="studio-template" value={template} onChange={(e) => setTemplate(e.target.value)}>
                <option value="">{t('studio.form.templateAuto')}</option>
                {templates.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="studio-language">{t('studio.form.language')}</Label>
              <Select id="studio-language" value={effectiveLanguage} onChange={(e) => setLanguage(e.target.value as DocLanguage)}>
                {LANGUAGES.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.nativeName}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="studio-document">{t('studio.form.savedDocument')}</Label>
              <Select
                id="studio-document"
                value={selectedDocumentId ?? ''}
                onChange={(e) => (e.target.value ? selectDocument(e.target.value) : newDraft())}
              >
                <option value="">{t('studio.form.newDraft')}</option>
                {documents.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {t('studio.form.documentOption', { filename: doc.filename, version: doc.version })}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="studio-provider">{t('studio.form.provider')}</Label>
              <Select id="studio-provider" value={provider} onChange={(e) => setProvider(e.target.value)}>
                <option value="">{t('studio.form.defaultProvider')}</option>
                {configuredProviders.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.is_default ? t('studio.form.providerOptionDefault', { provider: p.label }) : p.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="studio-model">{t('studio.form.modelOverride')}</Label>
              <Input id="studio-model" value={model} onChange={(e) => setModel(e.target.value)} placeholder={t('studio.form.modelPlaceholder')} />
            </div>
            <div className="flex items-end gap-2">
              <Button variant="outline" className="flex-1" onClick={() => planMutation.mutate()} loading={planMutation.isPending}>
                <ClipboardCheck /> {t('studio.form.plan')}
              </Button>
              <Button variant="ghost" size="icon" title={t('studio.form.newDraft')} onClick={newDraft}>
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
                <span className="text-[12.5px] font-medium">{t('studio.generating.title', { docType: docTypeInfo?.label ?? docType })}</span>
                <span className="text-[11px] text-muted-foreground">
                  {t('studio.generating.streamed', { chars: formatNumber(streamingChars) })}
                </span>
                <Button
                  variant="destructive-outline"
                  size="sm"
                  className="ml-auto"
                  onClick={() => abortRef.current?.abort()}
                >
                  <Square /> {t('studio.generating.stop')}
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
          <Alert variant="danger" title={t('studio.error.generationFailed')}>
            {generationError}
          </Alert>
        )}

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <Card className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
              <Tabs value={view} onValueChange={setView}>
                <TabsList>
                  <TabsTrigger value="edit">
                    <Pencil className="h-3.5 w-3.5" /> {t('studio.editor.tab.edit')}
                  </TabsTrigger>
                  <TabsTrigger value="preview">
                    <Eye className="h-3.5 w-3.5" /> {t('studio.editor.tab.preview')}
                  </TabsTrigger>
                  <TabsTrigger value="sections">
                    <ListTree className="h-3.5 w-3.5" /> {t('studio.editor.tab.sections')}
                  </TabsTrigger>
                  <TabsTrigger value="versions">
                    <History className="h-3.5 w-3.5" /> {t('studio.editor.tab.versions')}
                  </TabsTrigger>
                  <TabsTrigger value="verification">
                    <ShieldCheck className="h-3.5 w-3.5" /> {t('studio.editor.tab.verification')}
                  </TabsTrigger>
                  <TabsTrigger value="audit">
                    <ClipboardCheck className="h-3.5 w-3.5" /> {t('studio.editor.tab.audit')}
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              <div className="ml-auto flex items-center gap-1">
                {dirty && <Badge variant="warning">{t('studio.editor.unsavedChanges')}</Badge>}
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title={t('studio.editor.copyMarkdown')}
                  onClick={async () => {
                    const ok = await copyToClipboard(content);
                    toast({ title: ok ? t('studio.toast.markdownCopied') : t('studio.toast.copyFailed'), variant: ok ? 'success' : 'error' });
                  }}
                  disabled={!content}
                >
                  <Copy />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title={t('studio.editor.downloadMarkdown')}
                  onClick={() => downloadText(filename, content)}
                  disabled={!content}
                >
                  <Download />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title={t('studio.editor.writeToProject')}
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
                      <CodeEditor value={streamingText} language="markdown" readOnly height="520px" aria-label={t('studio.editor.streamingAria')} />
                    </div>
                  ) : content ? (
                    <CodeEditor value={content} onChange={setContent} language="markdown" height="520px" aria-label={t('studio.editor.editorAria')} />
                  ) : (
                    <div className="flex h-[520px] items-center justify-center p-6">
                      <EmptyState
                        icon={FileText}
                        title={t('studio.editor.empty.title')}
                        description={t('studio.editor.empty.description')}
                        action={
                          <Button size="sm" onClick={() => previewMutation.mutate()}>
                            <Sparkles /> {t('studio.editor.empty.prepare')}
                          </Button>
                        }
                      />
                    </div>
                  )}
                </TabsContent>

                <TabsContent value="preview">
                  <div className="max-h-[620px] overflow-y-auto px-6 py-5">
                    <MarkdownPreview markdown={content} emptyText={t('studio.editor.previewEmpty')} />
                  </div>
                </TabsContent>

                <TabsContent value="sections">
                  <div className="max-h-[620px] overflow-y-auto px-4 py-3">
                    {parsed.sections.length === 0 && (
                      <p className="py-8 text-center text-[12px] text-muted-foreground">{t('studio.sections.empty')}</p>
                    )}
                    <div className="space-y-1.5">
                      {parsed.sections.map((section, index) => (
                        <div key={section.id} className="flex items-center gap-2 rounded-md border border-border/70 px-2.5 py-2">
                          <span className="w-5 text-right font-mono text-[10.5px] text-muted-foreground">{index + 1}</span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[12px] font-medium">{section.title}</p>
                            <p className="truncate text-[10.5px] text-muted-foreground">{plainTextPreview(section.body, 110) || t('studio.sections.emptySection')}</p>
                          </div>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title={t('studio.sections.moveUp')}
                            disabled={index === 0}
                            onClick={() => setContent(reorderSections(content, moveId(parsed.sections.map((s) => s.id), index, -1)))}
                          >
                            <ArrowUp />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title={t('studio.sections.moveDown')}
                            disabled={index === parsed.sections.length - 1}
                            onClick={() => setContent(reorderSections(content, moveId(parsed.sections.map((s) => s.id), index, 1)))}
                          >
                            <ArrowDown />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title={t('studio.sections.regenerate')}
                            disabled={generating || regenerateMutation.isPending}
                            onClick={() => regenerateMutation.mutate(section.title)}
                          >
                            {regenerateMutation.isPending && regenerateMutation.variables === section.title ? <Spinner className="h-3.5 w-3.5" /> : <RefreshCw />}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title={t('studio.sections.remove')}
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
                    {!selectedDocumentId && <p className="py-8 text-center text-[12px] text-muted-foreground">{t('studio.versions.empty')}</p>}
                    {documentQuery.isLoading && <LoadingBlock label={t('studio.versions.loading')} />}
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
                            {t('studio.versions.currentDraft', { words: formatNumber(wordCount) })}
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
                                {t('studio.versions.meta', { label: version.label, chars: formatNumber(version.content_length) })}
                              </span>
                            </button>
                          ))}
                        </div>
                        <div className="min-w-0">
                          {versionId === null && (
                            <div className="rounded-md border border-border bg-muted/20 px-3 py-6 text-center text-[12px] text-muted-foreground">
                              {t('studio.versions.selectHint')}
                            </div>
                          )}
                          {versionQuery.isLoading && <LoadingBlock label={t('studio.versions.loadingOne')} />}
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
                                  <History /> {t('studio.versions.restore')}
                                </Button>
                              </div>
                              <p className="mono-label">{t('studio.versions.diffLabel')}</p>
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
                        <ShieldCheck /> {t('studio.verification.verify')}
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
                    {!verification && <p className="py-8 text-center text-[12px] text-muted-foreground">{t('studio.verification.empty')}</p>}
                    {verification && (
                      <div className="space-y-1.5">
                        {verification.claims.length === 0 && <p className="py-4 text-center text-[12px] text-muted-foreground">{t('studio.verification.noClaims')}</p>}
                        {verification.claims.map((claim) => (
                          <div key={claim.id} className="rounded-md border border-border/70 px-3 py-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusBadge status={claim.status} />
                              <Badge variant="outline">{claim.type}</Badge>
                              <span className="ml-auto text-[10.5px] text-muted-foreground">
                                {claim.line
                                  ? t('studio.verification.claimLocation', { section: claim.section || '—', line: claim.line })
                                  : claim.section || '—'}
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
                        <ClipboardCheck /> {t('studio.audit.audit')}
                      </Button>
                      {audit && selectedDocumentId && (
                        <Button size="sm" onClick={() => improveMutation.mutate()} loading={improveMutation.isPending}>
                          <Sparkles /> {t('studio.audit.improve')}
                        </Button>
                      )}
                      {audit && !selectedDocumentId && <span className="text-[11px] text-muted-foreground">{t('studio.audit.saveFirst')}</span>}
                    </div>
                    {!audit && <p className="py-8 text-center text-[12px] text-muted-foreground">{t('studio.audit.empty')}</p>}
                    {audit && (
                      <div className="space-y-3">
                        <div className="flex items-center gap-4">
                          <ScoreRing score={audit.score} label={t('studio.audit.score')} />
                          <div className="text-[11.5px]">
                            <p className="font-medium">{t('studio.audit.findings', { count: audit.summary.total })}</p>
                            <p className="text-muted-foreground">
                              {t('studio.audit.summary', {
                                errors: audit.summary.errors,
                                warnings: audit.summary.warnings,
                                recommendations: audit.summary.recommendations,
                              })}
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
                  <CardTitle>{t('studio.plan.title')}</CardTitle>
                  <CardDescription>{t('studio.plan.description')}</CardDescription>
                </div>
                <Button variant="ghost" size="icon-sm" onClick={() => planMutation.mutate()} loading={planMutation.isPending} title={t('studio.plan.build')}>
                  <RefreshCw />
                </Button>
              </CardHeader>
              <CardContent>
                {!plan && (
                  <p className="text-[11.5px] text-muted-foreground">
                    {t('studio.plan.empty')}
                  </p>
                )}
                {plan && (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="accent">{plan.template_name}</Badge>
                      <Badge variant="outline">{languageMeta(plan.language ?? effectiveLanguage).nativeName}</Badge>
                      <Badge variant="outline">{t('studio.plan.stagesCount', { count: plan.execution_model.stage_count })}</Badge>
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
                    <Link to="/studio?tab=skills" className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline">
                      {t('studio.plan.inspect')} <ArrowUp className="h-3 w-3 rotate-45" />
                    </Link>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{t('studio.transmission.title')}</CardTitle>
                <CardDescription>{t('studio.transmission.description')}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <Button variant="outline" size="sm" className="w-full" onClick={() => previewMutation.mutate()} loading={previewMutation.isPending}>
                  <Eye /> {t('studio.transmission.preview')}
                </Button>
                {preview && (
                  <div className="space-y-1 text-[11px] text-muted-foreground">
                    <p>
                      <span className="text-foreground">{preview.provider_label}</span> · {preview.model}
                    </p>
                    <p>
                      {t('studio.transmission.summary', {
                        files: preview.files.length,
                        chars: formatNumber(preview.total_chars),
                        redactions: formatNumber(preview.redactions),
                      })}
                    </p>
                    {preview.excluded_by_user.length > 0 && (
                      <p>{t('studio.transmission.excludedPaths', { count: preview.excluded_by_user.length })}</p>
                    )}
                    <p className="text-[10.5px]">{preview.notice}</p>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{t('studio.status.title')}</CardTitle>
                <CardDescription>{t('studio.status.description')}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-1 text-[11px]">
                <Row label={t('studio.status.document')} value={filename} />
                <Row label={t('studio.status.words')} value={formatNumber(wordCount)} />
                <Row label={t('studio.status.characters')} value={formatNumber(content.length)} />
                <Row label={t('studio.status.estTokens')} value={formatNumber(estimateTokens(content))} />
                <Row label={t('studio.status.sections')} value={String(parsed.sections.length)} />
                <Row
                  label={t('studio.status.provider')}
                  value={result ? `${result.provider} · ${result.model}` : provider || t('studio.status.defaultProvider')}
                />
                <Row
                  label={t('studio.status.status')}
                  value={dirty ? t('studio.status.unsaved') : selectedDocumentId ? t('studio.status.saved') : t('studio.status.notSaved')}
                />
                {result && (
                  <Row
                    label={t('studio.status.evidence')}
                    value={t('studio.status.evidenceValue', {
                      files: result.evidence_paths.length,
                      redactions: result.evidence_redactions,
                    })}
                  />
                )}
              </CardContent>
            </Card>

            {verification && (
              <Card>
                <CardHeader className="flex-row items-center justify-between">
                  <CardTitle>{t('studio.verification.title')}</CardTitle>
                  <Button variant="ghost" size="icon-sm" onClick={() => setView('verification')} title={t('studio.verification.open')}>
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
              <Alert variant="warning" title={t('studio.warnings.title')}>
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
              <CardTitle>{t('studio.pipeline.title')}</CardTitle>
              <CardDescription>
                {t('studio.pipeline.summary', {
                  provider: result.provider,
                  model: result.model,
                  prompt: formatNumber(result.usage.prompt_tokens),
                  completion: formatNumber(result.usage.completion_tokens),
                })}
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
                  <p className="mt-1 line-clamp-2 text-[10.5px] text-muted-foreground">{stage.specialist_names.join(', ') || t('studio.pipeline.coreStage')}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {planMutation.isError && <ErrorState message={(planMutation.error as Error).message} onRetry={() => planMutation.mutate()} />}
        {regenerateMutation.isPending && (
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Spinner /> {t('studio.regenerating', { section: regenerateMutation.variables })}
          </p>
        )}
      </div>

      <Dialog
        open={previewOpen}
        onOpenChange={(open) => setPreviewOpen(open)}
        title={t('studio.preview.title')}
        description={t('studio.preview.description')}
        size="xl"
        dismissible={!generating}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPreviewOpen(false)} disabled={generating}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void runGeneration()} disabled={!previewConfirmed} loading={generating}>
              <Play /> {t('studio.preview.send')}
            </Button>
          </>
        }
      >
        {preview && (
          <div className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-4">
              <InfoBox label={t('studio.preview.info.provider')} value={preview.provider_label} />
              <InfoBox label={t('studio.preview.info.model')} value={preview.model} />
              <InfoBox label={t('studio.preview.info.template')} value={preview.template_name} />
              <InfoBox
                label={t('studio.preview.info.language')}
                value={preview.language_name ?? languageMeta(preview.language ?? effectiveLanguage).name}
              />
            </div>
            <Alert variant="info" title={t('studio.preview.noticeTitle')}>
              {preview.notice}
            </Alert>
            <div className="grid gap-2 sm:grid-cols-4">
              <InfoBox label={t('studio.preview.info.files')} value={formatNumber(preview.files.length)} />
              <InfoBox label={t('studio.preview.info.characters')} value={formatNumber(preview.total_chars)} />
              <InfoBox label={t('studio.preview.info.redactions')} value={formatNumber(preview.redactions)} />
              <InfoBox label={t('studio.preview.info.userExclusions')} value={formatNumber(preview.excluded_by_user.length)} />
            </div>

            <div>
              <p className="mono-label mb-1.5">{t('studio.preview.stages')}</p>
              <div className="flex flex-wrap gap-1.5">
                {preview.stages.map((stage) => (
                  <Badge key={stage.key} variant="secondary" className="normal-case">
                    {stage.specialists.length > 0
                      ? t('studio.preview.stageSpecialists', { stage: stage.name, count: stage.specialists.length })
                      : stage.name}
                  </Badge>
                ))}
              </div>
            </div>

            <div>
              <p className="mono-label mb-1.5">{t('studio.preview.filesTitle')}</p>
              <div className="max-h-[240px] overflow-y-auto rounded-md border border-border">
                <table className="w-full text-[11px]">
                  <thead className="sticky top-0 bg-muted">
                    <tr className="text-left text-[10px] uppercase tracking-wide text-muted-foreground">
                      <th className="px-2 py-1.5 font-medium">{t('studio.preview.col.path')}</th>
                      <th className="px-2 py-1.5 text-right font-medium">{t('studio.preview.col.chars')}</th>
                      <th className="px-2 py-1.5 text-right font-medium">{t('studio.preview.col.redactions')}</th>
                      <th className="px-2 py-1.5 text-right font-medium">{t('studio.preview.col.flags')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.files.map((file) => (
                      <tr key={file.path} className="border-t border-border/60">
                        <td className="px-2 py-1 font-mono">{file.path}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{formatNumber(file.chars)}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{file.redactions}</td>
                        <td className="px-2 py-1 text-right text-[10px] text-muted-foreground">
                          {[
                            file.truncated ? t('studio.preview.flagTruncated') : null,
                            file.injection_lines_removed
                              ? t('studio.preview.flagInjection', { count: file.injection_lines_removed })
                              : null,
                            file.had_secret_findings ? t('studio.preview.flagSecrets') : null,
                          ]
                            .filter(Boolean)
                            .join(' ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {preview.excluded_by_user.length > 0 && (
              <div>
                <p className="mono-label mb-1">{t('studio.preview.excluded')}</p>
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
                {renderConfirmMessage(
                  t('studio.preview.confirm', {
                    provider: CONFIRM_PROVIDER_MARKER,
                    model: CONFIRM_MODEL_MARKER,
                  }),
                  preview.provider_label,
                  preview.model,
                )}
              </span>
            </label>
          </div>
        )}
      </Dialog>
      </>
      ))}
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
