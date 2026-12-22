import { useEffect, useRef, useState, type ComponentType } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  DatabaseBackup,
  Download,
  FolderCog,
  HardDrive,
  Languages,
  Palette,
  RotateCcw,
  Save,
  Settings,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useSettingsQuery } from '@/hooks/queries';
import { PageHeader, Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, Select, Textarea } from '@/components/ui/input';
import { Dialog } from '@/components/ui/dialog';
import { Alert, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { Badge } from '@/components/ui/badge';
import { toast, toastError, useUiStore, THEME_IDS, type Theme } from '@/stores/ui';
import { formatNumber, cn } from '@/lib/utils';
import { useTranslation, type TranslationKey } from '@/i18n';
import { LANGUAGES, isLanguageCode } from '@/i18n/languages';
import type { DocLanguage } from '@/types';

const PRIVACY_LABEL_KEYS: Record<string, TranslationKey> = {
  binding: 'settings.privacy.binding',
  outbound_requests: 'settings.privacy.outboundRequests',
  credentials: 'settings.privacy.credentials',
  repository_execution: 'settings.privacy.repositoryExecution',
  generated_content: 'settings.privacy.generatedContent',
  telemetry: 'settings.privacy.telemetry',
  backups: 'settings.privacy.backups',
  ai_transmission: 'settings.privacy.aiTransmission',
};

const THEME_LABEL_KEYS: Record<Theme, TranslationKey> = {
  navy: 'theme.navy',
  black: 'theme.black',
  white: 'theme.white',
  darkred: 'theme.darkred',
};

const THEME_HINT_KEYS: Record<Theme, TranslationKey> = {
  navy: 'settings.theme.navyHint',
  black: 'settings.theme.blackHint',
  white: 'settings.theme.whiteHint',
  darkred: 'settings.theme.darkredHint',
};

/** Small static preview of each theme's palette (background, panel, primary, accent). */
const THEME_SWATCHES: Record<Theme, { bg: string; panel: string; primary: string; accent: string }> = {
  navy: { bg: '#141824', panel: '#1c2029', primary: '#8b6cf0', accent: '#2cc5e8' },
  black: { bg: '#080808', panel: '#101010', primary: '#8b6cf0', accent: '#2cc5e8' },
  white: { bg: '#f6f7fa', panel: '#ffffff', primary: '#7c4ce8', accent: '#1497c4' },
  darkred: { bg: '#1c0d10', panel: '#241418', primary: '#e04155', accent: '#f59e3c' },
};

export function SettingsPage() {
  const settingsQuery = useSettingsQuery();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const setActiveProject = useUiStore((s) => s.setActiveProjectId);
  const theme = useUiStore((s) => s.theme);
  const setTheme = useUiStore((s) => s.setTheme);
  const language = useUiStore((s) => s.language);
  const setLanguage = useUiStore((s) => s.setLanguage);
  const { t } = useTranslation();
  const restoreInputRef = useRef<HTMLInputElement>(null);

  const [excludedText, setExcludedText] = useState('');
  const [maxFiles, setMaxFiles] = useState('');
  const [maxChars, setMaxChars] = useState('');
  const [defaultTemplate, setDefaultTemplate] = useState('');
  const [defaultDocLanguage, setDefaultDocLanguage] = useState<DocLanguage>('en');
  const [formError, setFormError] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetConfirm, setResetConfirm] = useState('');
  const [restoreReport, setRestoreReport] = useState<{ documents: number; generations: number; audits: number; projects_missing: number; skipped: number } | null>(null);

  const settings = settingsQuery.data;

  useEffect(() => {
    if (!settings) return;
    setExcludedText(settings.preferences.excluded_paths.join('\n'));
    setMaxFiles(settings.preferences.ai_max_files !== null ? String(settings.preferences.ai_max_files) : '');
    setMaxChars(settings.preferences.ai_max_file_chars !== null ? String(settings.preferences.ai_max_file_chars) : '');
    setDefaultTemplate(settings.preferences.default_template);
    setDefaultDocLanguage(isLanguageCode(settings.preferences.default_doc_language) ? settings.preferences.default_doc_language : 'en');
  }, [settings]);

  const saveMutation = useMutation({
    mutationFn: () => {
      const excluded = excludedText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      const parseOptional = (raw: string, label: string): number | null => {
        if (!raw.trim()) return null;
        const value = Number(raw);
        if (!Number.isFinite(value) || value <= 0) throw new Error(t('settings.preferences.positiveNumber', { label }));
        return Math.floor(value);
      };
      return api.updateSettings({
        excluded_paths: excluded,
        ai_max_files: parseOptional(maxFiles, t('settings.preferences.maxFilesLabel')),
        ai_max_file_chars: parseOptional(maxChars, t('settings.preferences.maxCharsLabel')),
        default_template: defaultTemplate,
        default_doc_language: defaultDocLanguage,
      });
    },
    onSuccess: () => {
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
      void queryClient.invalidateQueries({ queryKey: ['health'] });
      void queryClient.invalidateQueries({ queryKey: ['skill-plan-view'] });
      toast({ title: t('settings.toasts.savedTitle'), description: t('settings.toasts.savedDescription'), variant: 'success' });
    },
    onError: (error) => {
      if (!(error instanceof ApiError)) setFormError((error as Error).message);
      else toastError(error, t('settings.toasts.saveFailed'));
    },
  });

  const restoreMutation = useMutation({
    mutationFn: (file: File) => api.restoreBackup(file),
    onSuccess: (data) => {
      setRestoreReport(data.restored);
      void queryClient.invalidateQueries();
      toast({ title: t('settings.toasts.restoredTitle'), description: data.note, variant: 'success' });
    },
    onError: (error) => toastError(error, t('settings.toasts.restoreFailed')),
  });

  const resetMutation = useMutation({
    mutationFn: () => api.resetData(),
    onSuccess: () => {
      setResetOpen(false);
      setResetConfirm('');
      setActiveProject(null);
      queryClient.clear();
      toast({ title: t('settings.toasts.resetTitle'), description: t('settings.toasts.resetDescription'), variant: 'success' });
      navigate('/');
    },
    onError: (error) => toastError(error, t('settings.toasts.resetFailed')),
  });

  if (settingsQuery.isLoading) return <div className="p-6"><LoadingBlock label={t('settings.loading')} /></div>;
  if (settingsQuery.isError || !settings) {
    return (
      <div className="p-6">
        <ErrorState message={(settingsQuery.error as Error | null)?.message ?? t('settings.unavailable')} onRetry={() => void settingsQuery.refetch()} />
      </div>
    );
  }

  const runtime = settings.runtime;
  const docLanguageOptions = (settings.languages ?? LANGUAGES.map((item) => ({ code: item.code, name: item.name, native_name: item.nativeName })));

  return (
    <div className="pb-10">
      <PageHeader icon={Settings} title={t('settings.title')} description={t('settings.description')} />

      <div className="space-y-4 px-6 py-4">
        <Card>
          <CardHeader>
            <CardTitle>{t('settings.appearance.title')}</CardTitle>
            <CardDescription>{t('settings.appearance.description')}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[12px] font-medium">
                <Palette className="h-3.5 w-3.5 text-muted-foreground" /> {t('settings.appearance.themeLabel')}
              </div>
              <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label={t('settings.appearance.themeLabel')}>
                {THEME_IDS.map((id) => {
                  const swatch = THEME_SWATCHES[id];
                  const selected = theme === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setTheme(id)}
                      className={cn(
                        'flex items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors',
                        selected ? 'border-primary bg-primary/10 ring-1 ring-primary/40' : 'border-border hover:bg-secondary/50',
                      )}
                    >
                      <span className="flex h-9 w-12 shrink-0 overflow-hidden rounded-md border border-border" style={{ background: swatch.bg }} aria-hidden>
                        <span className="h-full w-2.5" style={{ background: swatch.panel }} />
                        <span className="flex flex-1 flex-col justify-center gap-1 px-1.5">
                          <span className="h-1.5 w-6 rounded-full" style={{ background: swatch.primary }} />
                          <span className="h-1.5 w-4 rounded-full" style={{ background: swatch.accent }} />
                        </span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12.5px] font-medium">{t(THEME_LABEL_KEYS[id])}</span>
                        <span className="block text-[10.5px] leading-snug text-muted-foreground">{t(THEME_HINT_KEYS[id])}</span>
                      </span>
                      {selected && <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[12px] font-medium">
                <Languages className="h-3.5 w-3.5 text-muted-foreground" /> {t('settings.appearance.interfaceLanguage')}
              </div>
              <Select
                id="settings-interface-language"
                aria-label={t('settings.appearance.interfaceLanguage')}
                value={language}
                onChange={(e) => {
                  if (isLanguageCode(e.target.value)) setLanguage(e.target.value);
                }}
              >
                {LANGUAGES.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.nativeName === item.name ? item.nativeName : `${item.nativeName} (${item.name})`}
                  </option>
                ))}
              </Select>
              <p className="text-[10.5px] text-muted-foreground">{t('settings.appearance.interfaceLanguageHint')}</p>
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
          <Card>
            <CardHeader>
              <CardTitle>{t('settings.preferences.title')}</CardTitle>
              <CardDescription>{t('settings.preferences.description')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="settings-excluded">{t('settings.preferences.excludedPaths')}</Label>
                <Textarea
                  id="settings-excluded"
                  rows={6}
                  value={excludedText}
                  onChange={(e) => setExcludedText(e.target.value)}
                  placeholder={'vendor\npackages/legacy\ndocs/archive'}
                  className="font-mono text-[11.5px]"
                />
                <p className="text-[10.5px] text-muted-foreground">{t('settings.preferences.excludedPathsHint')}</p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="settings-max-files">{t('settings.preferences.maxFiles')}</Label>
                  <Input
                    id="settings-max-files"
                    type="number"
                    min={1}
                    value={maxFiles}
                    onChange={(e) => setMaxFiles(e.target.value)}
                    placeholder={t('settings.preferences.backendDefault', { value: formatNumber(settings.limits.max_ai_files ?? 0) })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="settings-max-chars">{t('settings.preferences.maxChars')}</Label>
                  <Input
                    id="settings-max-chars"
                    type="number"
                    min={1}
                    value={maxChars}
                    onChange={(e) => setMaxChars(e.target.value)}
                    placeholder={t('settings.preferences.backendDefault', { value: formatNumber(settings.limits.max_ai_file_chars ?? 0) })}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="settings-default-template">{t('settings.preferences.defaultTemplate')}</Label>
                  <Select id="settings-default-template" value={defaultTemplate} onChange={(e) => setDefaultTemplate(e.target.value)}>
                    {settings.templates.map((template) => (
                      <option key={template.id} value={template.id}>
                        {template.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="settings-default-language">{t('settings.preferences.defaultDocLanguage')}</Label>
                  <Select
                    id="settings-default-language"
                    value={defaultDocLanguage}
                    onChange={(e) => {
                      if (isLanguageCode(e.target.value)) setDefaultDocLanguage(e.target.value);
                    }}
                  >
                    {docLanguageOptions.map((item) => (
                      <option key={item.code} value={item.code}>
                        {item.native_name === item.name ? item.native_name : `${item.native_name} (${item.name})`}
                      </option>
                    ))}
                  </Select>
                  <p className="text-[10.5px] text-muted-foreground">{t('settings.preferences.defaultDocLanguageHint')}</p>
                </div>
              </div>

              {formError && <Alert variant="danger" title={t('settings.preferences.invalidTitle')}>{formError}</Alert>}

              <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                <Button onClick={() => saveMutation.mutate()} loading={saveMutation.isPending}>
                  <Save /> {t('settings.preferences.save')}
                </Button>
                <p className="text-[10.5px] text-muted-foreground">{t('settings.preferences.limitsHint')}</p>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>{t('settings.runtime.title')}</CardTitle>
                <CardDescription>{t('settings.runtime.description')}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-1 text-[11.5px]">
                <RuntimeRow icon={HardDrive} label={t('settings.runtime.dataDir')} value={runtime.data_dir} mono />
                <RuntimeRow icon={ShieldCheck} label={t('settings.runtime.binding')} value={t('settings.runtime.localhostOnly', { value: `${runtime.host}:${runtime.port}` })} />
                <RuntimeRow
                  icon={DatabaseBackup}
                  label={t('settings.runtime.credentials')}
                  value={t(runtime.uses_os_credential_store ? 'settings.runtime.credentialsOsStore' : 'settings.runtime.credentialsFallback', { backend: runtime.credential_backend })}
                />
                <RuntimeRow icon={FolderCog} label={t('settings.runtime.version')} value={runtime.version} mono />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{t('settings.privacy.title')}</CardTitle>
                <CardDescription>{t('settings.privacy.description')}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-[11px]">
                {Object.entries(settings.privacy).map(([key, value]) => (
                  <div key={key} className="rounded-md border border-border/60 px-2.5 py-1.5">
                    <p className="font-medium text-foreground">{PRIVACY_LABEL_KEYS[key] ? t(PRIVACY_LABEL_KEYS[key]) : key.replace(/_/g, ' ')}</p>
                    <p className="mt-0.5 break-words text-muted-foreground">{typeof value === 'string' ? value : JSON.stringify(value)}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{t('settings.backup.title')}</CardTitle>
            <CardDescription>{t('settings.backup.description')}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 lg:grid-cols-3">
            <div className="space-y-2 rounded-md border border-border/70 p-3">
              <p className="text-[12.5px] font-medium">{t('settings.backup.exportTitle')}</p>
              <p className="text-[11px] text-muted-foreground">{t('settings.backup.exportDescription')}</p>
              <a
                href={api.backupUrl()}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[12.5px] font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
              >
                <Download className="h-4 w-4" /> {t('settings.backup.download')}
              </a>
            </div>

            <div className="space-y-2 rounded-md border border-border/70 p-3">
              <p className="text-[12.5px] font-medium">{t('settings.backup.restoreTitle')}</p>
              <p className="text-[11px] text-muted-foreground">{t('settings.backup.restoreDescription')}</p>
              <input
                ref={restoreInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) restoreMutation.mutate(file);
                  e.target.value = '';
                }}
              />
              <Button variant="outline" size="sm" onClick={() => restoreInputRef.current?.click()} loading={restoreMutation.isPending}>
                <Upload /> {t('settings.backup.chooseFile')}
              </Button>
              {restoreReport && (
                <Alert variant="success" className="text-[11px]">
                  {t('settings.backup.restoredSummary', { documents: restoreReport.documents, generations: restoreReport.generations, audits: restoreReport.audits })}
                  {restoreReport.projects_missing > 0 ? ` · ${t('settings.backup.projectsMissing', { count: restoreReport.projects_missing })}` : ''}
                  {restoreReport.skipped > 0 ? ` · ${t('settings.backup.skipped', { count: restoreReport.skipped })}` : ''}.
                </Alert>
              )}
            </div>

            <div className="space-y-2 rounded-md border border-destructive/30 bg-destructive/5 p-3">
              <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-destructive">
                <AlertTriangle className="h-3.5 w-3.5" /> {t('settings.backup.resetTitle')}
              </p>
              <p className="text-[11px] text-muted-foreground">{t('settings.backup.resetDescription')}</p>
              <Button variant="destructive-outline" size="sm" onClick={() => { setResetConfirm(''); setResetOpen(true); }}>
                <RotateCcw /> {t('settings.backup.resetButton')}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <Dialog
        open={resetOpen}
        onOpenChange={(open) => !resetMutation.isPending && setResetOpen(open)}
        title={t('settings.reset.title')}
        description={t('settings.reset.description')}
        size="md"
        dismissible={!resetMutation.isPending}
        footer={
          <>
            <Button variant="ghost" onClick={() => setResetOpen(false)} disabled={resetMutation.isPending}>
              {t('common.cancel')}
            </Button>
            <Button variant="destructive" onClick={() => resetMutation.mutate()} loading={resetMutation.isPending} disabled={resetConfirm.trim().toUpperCase() !== 'DELETE'}>
              {t('settings.reset.deleteEverything')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Alert variant="danger" title={t('settings.reset.noUndoTitle')}>
            {t('settings.reset.noUndoDescription')}
          </Alert>
          <div className="space-y-1.5">
            <Label htmlFor="reset-confirm">
              {t('settings.reset.typeToConfirmPrefix')} <Badge variant="danger">DELETE</Badge> {t('settings.reset.typeToConfirmSuffix')}
            </Label>
            <Input id="reset-confirm" value={resetConfirm} onChange={(e) => setResetConfirm(e.target.value)} placeholder="DELETE" autoComplete="off" />
          </div>
          {resetMutation.isError && <Alert variant="danger">{(resetMutation.error as Error).message}</Alert>}
        </div>
      </Dialog>
    </div>
  );
}

function RuntimeRow({
  icon: Icon,
  label,
  value,
  mono,
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex items-start gap-2 border-b border-border/50 py-1.5 last:border-0">
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className={`break-all text-[11px] ${mono ? 'font-mono' : ''}`}>{value}</p>
      </div>
    </div>
  );
}
