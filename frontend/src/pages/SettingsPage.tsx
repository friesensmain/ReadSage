import { useEffect, useRef, useState, type ComponentType } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  DatabaseBackup,
  Download,
  FolderCog,
  HardDrive,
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
import { toast, toastError, useUiStore } from '@/stores/ui';
import { formatNumber } from '@/lib/utils';

const PRIVACY_LABELS: Record<string, string> = {
  binding: 'Network binding',
  outbound_requests: 'Outbound requests',
  credentials: 'Credentials',
  repository_execution: 'Repository execution',
  generated_content: 'Generated content',
  telemetry: 'Telemetry',
  backups: 'Backups',
  ai_transmission: 'AI transmission',
};

export function SettingsPage() {
  const settingsQuery = useSettingsQuery();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const setActiveProject = useUiStore((s) => s.setActiveProjectId);
  const restoreInputRef = useRef<HTMLInputElement>(null);

  const [excludedText, setExcludedText] = useState('');
  const [maxFiles, setMaxFiles] = useState('');
  const [maxChars, setMaxChars] = useState('');
  const [defaultTemplate, setDefaultTemplate] = useState('');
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
        if (!Number.isFinite(value) || value <= 0) throw new Error(`${label} must be a positive number or left blank for the default.`);
        return Math.floor(value);
      };
      return api.updateSettings({
        excluded_paths: excluded,
        ai_max_files: parseOptional(maxFiles, 'Max AI files'),
        ai_max_file_chars: parseOptional(maxChars, 'Max characters per file'),
        default_template: defaultTemplate,
      });
    },
    onSuccess: () => {
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
      void queryClient.invalidateQueries({ queryKey: ['health'] });
      void queryClient.invalidateQueries({ queryKey: ['skill-plan-view'] });
      toast({ title: 'Settings saved', description: 'Preferences apply to analyses, skill plans and evidence previews.', variant: 'success' });
    },
    onError: (error) => {
      if (!(error instanceof ApiError)) setFormError((error as Error).message);
      else toastError(error, 'Could not save settings');
    },
  });

  const restoreMutation = useMutation({
    mutationFn: (file: File) => api.restoreBackup(file),
    onSuccess: (data) => {
      setRestoreReport(data.restored);
      void queryClient.invalidateQueries();
      toast({ title: 'Backup restored', description: data.note, variant: 'success' });
    },
    onError: (error) => toastError(error, 'Backup restore failed'),
  });

  const resetMutation = useMutation({
    mutationFn: () => api.resetData(),
    onSuccess: () => {
      setResetOpen(false);
      setResetConfirm('');
      setActiveProject(null);
      queryClient.clear();
      toast({ title: 'Local workspace reset', description: 'Projects, documents, history and credentials were removed.', variant: 'success' });
      navigate('/');
    },
    onError: (error) => toastError(error, 'Reset failed'),
  });

  if (settingsQuery.isLoading) return <div className="p-6"><LoadingBlock label="Loading settings…" /></div>;
  if (settingsQuery.isError || !settings) {
    return (
      <div className="p-6">
        <ErrorState message={(settingsQuery.error as Error | null)?.message ?? 'Settings unavailable'} onRetry={() => void settingsQuery.refetch()} />
      </div>
    );
  }

  const runtime = settings.runtime;

  return (
    <div className="pb-10">
      <PageHeader
        icon={Settings}
        title="Settings"
        description="Local preferences, data portability and transparent runtime configuration."
      />

      <div className="space-y-4 px-6 py-4">
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
          <Card>
            <CardHeader>
              <CardTitle>Generation preferences</CardTitle>
              <CardDescription>Applied locally and used when building evidence packages and skill plans.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="settings-excluded">Excluded paths</Label>
                <Textarea
                  id="settings-excluded"
                  rows={6}
                  value={excludedText}
                  onChange={(e) => setExcludedText(e.target.value)}
                  placeholder={'vendor\npackages/legacy\ndocs/archive'}
                  className="font-mono text-[11.5px]"
                />
                <p className="text-[10.5px] text-muted-foreground">
                  One relative path per line (POSIX separators). Excluded paths are never imported into evidence packages, never shown in transmission previews, and
                  are reported back as “excluded by user”. Parent traversal is rejected.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="settings-max-files">Max files sent to AI</Label>
                  <Input
                    id="settings-max-files"
                    type="number"
                    min={1}
                    value={maxFiles}
                    onChange={(e) => setMaxFiles(e.target.value)}
                    placeholder={`Backend default (${formatNumber(settings.limits.max_ai_files ?? 0)})`}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="settings-max-chars">Max characters per file</Label>
                  <Input
                    id="settings-max-chars"
                    type="number"
                    min={1}
                    value={maxChars}
                    onChange={(e) => setMaxChars(e.target.value)}
                    placeholder={`Backend default (${formatNumber(settings.limits.max_ai_file_chars ?? 0)})`}
                  />
                </div>
              </div>

              <div className="space-y-1.5 sm:max-w-sm">
                <Label htmlFor="settings-default-template">Default README template</Label>
                <Select id="settings-default-template" value={defaultTemplate} onChange={(e) => setDefaultTemplate(e.target.value)}>
                  {settings.templates.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name}
                    </option>
                  ))}
                </Select>
              </div>

              {formError && <Alert variant="danger" title="Invalid settings">{formError}</Alert>}

              <div className="flex items-center gap-2 border-t border-border pt-3">
                <Button onClick={() => saveMutation.mutate()} loading={saveMutation.isPending}>
                  <Save /> Save preferences
                </Button>
                <p className="text-[10.5px] text-muted-foreground">Limits shown are enforced by the local backend, not just the interface.</p>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Local runtime</CardTitle>
                <CardDescription>Where ReadSage stores data and how it binds.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-1 text-[11.5px]">
                <RuntimeRow icon={HardDrive} label="Data directory" value={runtime.data_dir} mono />
                <RuntimeRow icon={ShieldCheck} label="Binding" value={`${runtime.host}:${runtime.port} (localhost only)`} />
                <RuntimeRow icon={DatabaseBackup} label="Credentials" value={`${runtime.credential_backend}${runtime.uses_os_credential_store ? ' (OS store)' : ' (encrypted file fallback)'}`} />
                <RuntimeRow icon={FolderCog} label="Version" value={runtime.version} mono />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Privacy posture</CardTitle>
                <CardDescription>Read from the running backend.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-[11px]">
                {Object.entries(settings.privacy).map(([key, value]) => (
                  <div key={key} className="rounded-md border border-border/60 px-2.5 py-1.5">
                    <p className="font-medium text-foreground">{PRIVACY_LABELS[key] ?? key.replace(/_/g, ' ')}</p>
                    <p className="mt-0.5 break-words text-muted-foreground">{typeof value === 'string' ? value : JSON.stringify(value)}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Backup, restore & reset</CardTitle>
            <CardDescription>Your workspace is portable. Backups are plain JSON and never contain API keys or GitHub tokens.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 lg:grid-cols-3">
            <div className="space-y-2 rounded-md border border-border/70 p-3">
              <p className="text-[12.5px] font-medium">1. Export backup</p>
              <p className="text-[11px] text-muted-foreground">Downloads projects metadata, documents with versions, audits and generation history. Imported file snapshots are not included.</p>
              <a
                href={api.backupUrl()}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[12.5px] font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
              >
                <Download className="h-4 w-4" /> Download backup JSON
              </a>
            </div>

            <div className="space-y-2 rounded-md border border-border/70 p-3">
              <p className="text-[12.5px] font-medium">2. Restore from backup</p>
              <p className="text-[11px] text-muted-foreground">Restores documents, generations and audits. Projects whose snapshots are missing are reported, never silently recreated.</p>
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
                <Upload /> Choose backup file
              </Button>
              {restoreReport && (
                <Alert variant="success" className="text-[11px]">
                  Restored {restoreReport.documents} documents, {restoreReport.generations} generations, {restoreReport.audits} audits
                  {restoreReport.projects_missing > 0 ? ` · ${restoreReport.projects_missing} projects missing on disk` : ''}
                  {restoreReport.skipped > 0 ? ` · ${restoreReport.skipped} skipped` : ''}.
                </Alert>
              )}
            </div>

            <div className="space-y-2 rounded-md border border-destructive/30 bg-destructive/5 p-3">
              <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-destructive">
                <AlertTriangle className="h-3.5 w-3.5" /> 3. Reset local workspace
              </p>
              <p className="text-[11px] text-muted-foreground">
                Deletes imported project snapshots, documents, history, audits, settings and stored credentials. This cannot be undone.
              </p>
              <Button variant="destructive-outline" size="sm" onClick={() => { setResetConfirm(''); setResetOpen(true); }}>
                <RotateCcw /> Reset workspace
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <Dialog
        open={resetOpen}
        onOpenChange={(open) => !resetMutation.isPending && setResetOpen(open)}
        title="Reset the entire local workspace?"
        description="This permanently deletes every imported project, document, version, audit and generation, clears preferences and removes stored credentials."
        size="md"
        dismissible={!resetMutation.isPending}
        footer={
          <>
            <Button variant="ghost" onClick={() => setResetOpen(false)} disabled={resetMutation.isPending}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => resetMutation.mutate()} loading={resetMutation.isPending} disabled={resetConfirm.trim().toUpperCase() !== 'DELETE'}>
              Delete everything
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Alert variant="danger" title="No undo">
            Download a backup first if you might want any of your documents later.
          </Alert>
          <div className="space-y-1.5">
            <Label htmlFor="reset-confirm">
              Type <Badge variant="danger">DELETE</Badge> to confirm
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
