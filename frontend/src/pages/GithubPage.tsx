import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  Github,
  GitBranch,
  GitCommit,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Star,
  UploadCloud,
} from 'lucide-react';
import { api } from '@/lib/api';
import { queryKeys } from '@/app/query';
import { useActiveProject, useGithubStatus } from '@/hooks/queries';
import { PageHeader, Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, Select } from '@/components/ui/input';
import { Dialog } from '@/components/ui/dialog';
import { Alert, EmptyState, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { Badge } from '@/components/ui/badge';
import { ProjectPicker } from '@/components/shared/ProjectPicker';
import { UnifiedDiffView } from '@/components/shared/DiffView';
import { formatNumber, timeAgo } from '@/lib/utils';
import { useTranslation, type TranslationKey } from '@/i18n';
import { toast, toastError } from '@/stores/ui';
import type { GithubRepo, PushPreview } from '@/types';

const CODE_MARKER = '\u0000code\u0000';

const PREVIEW_STATUS_KEYS: Record<PushPreview['status'], TranslationKey> = {
  create: 'github.push.status.create',
  update: 'github.push.status.update',
  unchanged: 'github.push.status.unchanged',
};

function renderWithInlineCode(text: string, code: string, className: string) {
  const markerIndex = text.indexOf(CODE_MARKER);
  if (markerIndex === -1) return text;
  return (
    <>
      {text.slice(0, markerIndex)}
      <code className={className}>{code}</code>
      {text.slice(markerIndex + CODE_MARKER.length)}
    </>
  );
}

export function GithubPage({ embedded = false }: { embedded?: boolean } = {}) {
  const statusQuery = useGithubStatus();
  const queryClient = useQueryClient();
  const { projectId } = useActiveProject();
  const { t } = useTranslation();
  const [token, setToken] = useState('');
  const [deviceFlow, setDeviceFlow] = useState<{ device_code: string; user_code: string; verification_uri: string; expires_in: number; interval: number } | null>(null);
  const [deviceMessage, setDeviceMessage] = useState<string | null>(null);
  const [repoSearch, setRepoSearch] = useState('');
  const [selectedRepo, setSelectedRepo] = useState<GithubRepo | null>(null);
  const [branch, setBranch] = useState('');
  const [documentId, setDocumentId] = useState('');
  const [filename, setFilename] = useState('');
  const [message, setMessage] = useState(() => t('github.push.defaultMessage'));
  const [preview, setPreview] = useState<PushPreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [pushedUrl, setPushedUrl] = useState<string | null>(null);

  const connected = Boolean(statusQuery.data?.status.connected);
  const reposQuery = useQuery({
    queryKey: queryKeys.githubRepos,
    queryFn: api.githubRepos,
    enabled: connected,
    staleTime: 60_000,
  });
  const branchesQuery = useQuery({
    queryKey: ['github-branches', selectedRepo?.owner, selectedRepo?.name],
    queryFn: () => api.githubRepoBranches(selectedRepo?.owner ?? '', selectedRepo?.name ?? ''),
    enabled: Boolean(connected && selectedRepo),
  });
  const documentsQuery = useQuery({
    queryKey: queryKeys.projectDocuments(projectId ?? ''),
    queryFn: () => api.projectDocuments(projectId ?? ''),
    enabled: Boolean(projectId),
  });
  const documents = documentsQuery.data?.documents ?? [];
  const selectedDocument = documents.find((d) => d.id === documentId);

  // Project/document selection is per-project; drop any carry-over from the
  // previously active project so a preview or document id can't leak across.
  useEffect(() => {
    setDocumentId('');
    setFilename('');
    setPreview(null);
    setConfirmed(false);
    setPushedUrl(null);
  }, [projectId]);

  useEffect(() => {
    if (selectedRepo) setBranch(selectedRepo.default_branch || 'main');
  }, [selectedRepo]);

  useEffect(() => {
    if (selectedDocument) setFilename(selectedDocument.filename);
  }, [selectedDocument]);

  const connectMutation = useMutation({
    mutationFn: () => api.githubConnect(token.trim()),
    onSuccess: (data) => {
      setToken('');
      setDeviceFlow(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.githubStatus });
      void queryClient.invalidateQueries({ queryKey: queryKeys.githubRepos });
      toast({
        title: t('github.toast.connectedTitle'),
        description: t('github.toast.connectedDescription', { user: data.status.account?.login ?? t('github.toast.fallbackUser') }),
        variant: 'success',
      });
    },
    onError: (error) => toastError(error, t('github.toast.connectFailed')),
  });

  const deviceStart = useMutation({
    mutationFn: api.githubDeviceStart,
    onSuccess: (data) => {
      setDeviceFlow(data.flow);
      setDeviceMessage(null);
    },
    onError: (error) => {
      setDeviceMessage((error as Error).message);
      toastError(error, t('github.toast.deviceUnavailable'));
    },
  });

  const devicePoll = useMutation({
    mutationFn: (code: string) => api.githubDevicePoll(code),
    onSuccess: (data) => {
      if (data.poll.status === 'authorized') {
        setDeviceFlow(null);
        setDeviceMessage(t('github.device.authorized'));
        void queryClient.invalidateQueries({ queryKey: queryKeys.githubStatus });
        void queryClient.invalidateQueries({ queryKey: queryKeys.githubRepos });
        toast({ title: t('github.toast.connectedTitle'), variant: 'success' });
      } else if (data.poll.status === 'pending') {
        setDeviceMessage(data.poll.slow_down ? t('github.device.slowDown') : t('github.device.pending'));
      } else {
        setDeviceMessage(data.poll.status === 'expired' ? t('github.device.expired') : t('github.device.denied'));
        setDeviceFlow(null);
      }
    },
    onError: (error) => setDeviceMessage((error as Error).message),
  });

  const disconnectMutation = useMutation({
    mutationFn: api.githubDisconnect,
    onSuccess: () => {
      setDisconnectOpen(false);
      setSelectedRepo(null);
      setPreview(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.githubStatus });
      void queryClient.invalidateQueries({ queryKey: queryKeys.githubRepos });
      toast({ title: t('github.toast.disconnectedTitle'), variant: 'success' });
    },
    onError: (error) => toastError(error, t('github.toast.disconnectFailed')),
  });

  const previewMutation = useMutation({
    mutationFn: () =>
      api.githubPushPreview({
        project_id: projectId ?? '',
        document_id: documentId || undefined,
        filename: filename || undefined,
        owner: selectedRepo?.owner,
        repo: selectedRepo?.name,
        branch: branch || selectedRepo?.default_branch || undefined,
      }),
    onSuccess: (data) => {
      setPreview(data);
      setConfirmed(false);
      setPushedUrl(null);
    },
    onError: (error) => toastError(error, t('github.toast.previewFailed')),
  });

  const pushMutation = useMutation({
    mutationFn: () => {
      if (!preview) throw new Error(t('github.push.error.previewFirst'));
      return api.githubPush({
        project_id: projectId ?? '',
        document_id: documentId || undefined,
        filename: filename || undefined,
        owner: selectedRepo?.owner,
        repo: selectedRepo?.name,
        branch: branch || selectedRepo?.default_branch || undefined,
        message: message.trim() || t('github.push.defaultMessage'),
        expected_remote_sha: preview.remote_sha,
        confirm: true,
      });
    },
    onSuccess: (data) => {
      setPushedUrl(data.result.html_url);
      setConfirmed(false);
      setPreview(null);
      void queryClient.invalidateQueries({ queryKey: ['github-branches', selectedRepo?.owner, selectedRepo?.name] });
      toast({
        title: t('github.toast.pushedTitle'),
        description: t('github.toast.pushedDescription', { commit: data.result.commit.slice(0, 7), path: data.result.path }),
        variant: 'success',
      });
    },
    onError: (error) => toastError(error, t('github.toast.pushFailed')),
  });

  const filteredRepos = useMemo(() => {
    const repos = reposQuery.data?.repositories ?? [];
    const q = repoSearch.trim().toLowerCase();
    if (!q) return repos;
    return repos.filter((repo) => `${repo.full_name} ${repo.description ?? ''} ${repo.language ?? ''}`.toLowerCase().includes(q));
  }, [reposQuery.data, repoSearch]);

  return (
    <div className={embedded ? '' : 'pb-10'}>
      {!embedded && (
        <PageHeader
          icon={Github}
          title={t('github.title')}
          description={t('github.description')}
          actions={
            <Button variant="outline" size="sm" onClick={() => void statusQuery.refetch()} loading={statusQuery.isFetching}>
              <RefreshCw /> {t('github.refreshStatus')}
            </Button>
          }
        />
      )}

      <div className="space-y-4 px-6 py-4">
        {statusQuery.isLoading && <LoadingBlock label={t('github.loadingStatus')} />}
        {statusQuery.isError && <ErrorState message={(statusQuery.error as Error).message} onRetry={() => void statusQuery.refetch()} />}

        {statusQuery.data && (
          <>
            <Card>
              <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>{t('github.connection.title')}</CardTitle>
                  <CardDescription>{t('github.connection.description')}</CardDescription>
                </div>
                {connected ? <Badge variant="success">{t('github.connection.connected')}</Badge> : <Badge variant="outline">{t('github.connection.notConnected')}</Badge>}
              </CardHeader>
              <CardContent>
                {connected ? (
                  <div className="flex flex-wrap items-center gap-3">
                    {statusQuery.data.status.account?.avatar_url && (
                      <img src={statusQuery.data.status.account.avatar_url} alt="" className="h-10 w-10 rounded-full border border-border" referrerPolicy="no-referrer" />
                    )}
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium">{statusQuery.data.status.account?.login}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {[
                          statusQuery.data.status.account?.auth_type === 'oauth' ? t('github.connection.authOauth') : t('github.connection.authPat'),
                          statusQuery.data.status.account?.scopes
                            ? t('github.connection.scopes', { scopes: statusQuery.data.status.account.scopes })
                            : null,
                          statusQuery.data.status.account?.connected_at
                            ? t('github.connection.connectedAt', { time: timeAgo(statusQuery.data.status.account.connected_at) })
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <div className="ml-auto flex gap-2">
                      <Button variant="outline" size="sm" onClick={() => void reposQuery.refetch()} loading={reposQuery.isFetching}>
                        <RefreshCw /> {t('github.connection.reloadRepos')}
                      </Button>
                      <Button variant="destructive-outline" size="sm" onClick={() => setDisconnectOpen(true)}>
                        {t('github.connection.disconnect')}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="grid gap-4 lg:grid-cols-2">
                    <div className="space-y-2">
                      <p className="text-[12.5px] font-medium">{t('github.token.title')}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {t('github.token.scopesHint', { scopes: statusQuery.data.status.required_scopes.join(', ') })}
                      </p>
                      <Input
                        type="password"
                        autoComplete="off"
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                        placeholder={t('github.token.placeholder')}
                      />
                      <Button size="sm" onClick={() => connectMutation.mutate()} loading={connectMutation.isPending} disabled={!token.trim()}>
                        <KeyRound /> {t('github.token.connect')}
                      </Button>
                      <p className="text-[10.5px] text-muted-foreground">{statusQuery.data.status.setup_hint}</p>
                    </div>

                    <div className="space-y-2 rounded-md border border-border/70 bg-muted/20 px-3 py-2.5">
                      <p className="text-[12.5px] font-medium">{t('github.device.title')}</p>
                      {!statusQuery.data.status.device_flow_enabled && (
                        <>
                          <p className="text-[11px] text-muted-foreground">{t('github.device.requiresClientId')}</p>
                          <p className="text-[10.5px] text-muted-foreground">
                            {renderWithInlineCode(
                              t('github.device.envHint', { envVar: CODE_MARKER }),
                              'READSAGE_GITHUB_CLIENT_ID',
                              'rounded bg-muted px-1 py-0.5 font-mono',
                            )}
                          </p>
                          <a href={statusQuery.data.status.device_flow_docs} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline">
                            {t('github.device.docsLink')} <ExternalLink className="h-3 w-3" />
                          </a>
                        </>
                      )}
                      {statusQuery.data.status.device_flow_enabled && !deviceFlow && (
                        <>
                          <p className="text-[11px] text-muted-foreground">{t('github.device.startHint')}</p>
                          <Button size="sm" variant="outline" onClick={() => deviceStart.mutate()} loading={deviceStart.isPending}>
                            <Github /> {t('github.device.start')}
                          </Button>
                        </>
                      )}
                      {deviceFlow && (
                        <div className="space-y-2">
                          <div className="flex items-center gap-2">
                            <code className="rounded-md border border-primary/40 bg-primary/10 px-3 py-1.5 font-mono text-lg tracking-[0.25em] text-primary">{deviceFlow.user_code}</code>
                            <a href={deviceFlow.verification_uri} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline">
                              {t('github.device.openUri', { uri: deviceFlow.verification_uri })} <ArrowUpRight className="h-3 w-3" />
                            </a>
                          </div>
                          <p className="text-[10.5px] text-muted-foreground">
                            {t('github.device.expires', { minutes: Math.round(deviceFlow.expires_in / 60) })}
                          </p>
                          <Button size="sm" onClick={() => devicePoll.mutate(deviceFlow.device_code)} loading={devicePoll.isPending}>
                            {devicePoll.isPending ? <Loader2 className="animate-spin" /> : <RefreshCw />} {t('github.device.check')}
                          </Button>
                        </div>
                      )}
                      {deviceMessage && <Alert variant="info">{deviceMessage}</Alert>}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {connected && (
              <div className="grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
                <Card className="min-h-[280px]">
                  <CardHeader>
                    <CardTitle>{t('github.repos.title')}</CardTitle>
                    <CardDescription>{t('github.repos.description')}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input value={repoSearch} onChange={(e) => setRepoSearch(e.target.value)} placeholder={t('github.repos.filterPlaceholder')} className="pl-8" />
                    </div>
                    {reposQuery.isLoading && <LoadingBlock label={t('github.repos.loading')} />}
                    {reposQuery.isError && <ErrorState message={(reposQuery.error as Error).message} onRetry={() => void reposQuery.refetch()} />}
                    {reposQuery.data && filteredRepos.length === 0 && <p className="py-4 text-center text-[11.5px] text-muted-foreground">{t('github.repos.noMatches')}</p>}
                    <div className="max-h-[420px] space-y-1 overflow-y-auto pr-1">
                      {filteredRepos.map((repo) => (
                        <button
                          key={repo.full_name}
                          type="button"
                          onClick={() => {
                            setSelectedRepo(repo);
                            setPreview(null);
                            setConfirmed(false);
                            setPushedUrl(null);
                          }}
                          className={`block w-full rounded-md border px-2.5 py-2 text-left transition-colors ${
                            selectedRepo?.full_name === repo.full_name ? 'border-primary/40 bg-primary/10' : 'border-border/70 hover:bg-secondary/40'
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="min-w-0 flex-1 truncate text-[12px] font-medium">{repo.full_name}</span>
                            {repo.private && <Lock className="h-3 w-3 shrink-0 text-muted-foreground" />}
                            {repo.stars !== null && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground">
                                <Star className="h-2.5 w-2.5" /> {formatNumber(repo.stars)}
                              </span>
                            )}
                          </div>
                          <p className="truncate text-[10.5px] text-muted-foreground">
                            {[repo.language, repo.default_branch, repo.updated_at ? timeAgo(repo.updated_at) : null].filter(Boolean).join(' · ')}
                          </p>
                        </button>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>{t('github.push.title')}</CardTitle>
                    <CardDescription>{t('github.push.description')}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {!selectedRepo && (
                      <EmptyState icon={Github} title={t('github.push.selectRepoTitle')} description={t('github.push.selectRepoDescription')} />
                    )}
                    {selectedRepo && (
                      <>
                        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
                          <div className="space-y-1 xl:col-span-2">
                            <Label>{t('github.push.project')}</Label>
                            <ProjectPicker />
                          </div>
                          <div className="space-y-1 xl:col-span-2">
                            <Label htmlFor="push-document">{t('github.push.document')}</Label>
                            <Select
                              id="push-document"
                              value={documentId}
                              onChange={(e) => {
                                setDocumentId(e.target.value);
                                setPreview(null);
                              }}
                            >
                              <option value="">{t('github.push.selectDocument')}</option>
                              {documents.map((doc) => (
                                <option key={doc.id} value={doc.id}>
                                  {t('github.push.documentOption', { filename: doc.filename, version: doc.version })}
                                </option>
                              ))}
                            </Select>
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor="push-branch">{t('github.push.branch')}</Label>
                            <Input id="push-branch" value={branch} onChange={(e) => { setBranch(e.target.value); setPreview(null); }} placeholder={selectedRepo.default_branch} />
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor="push-filename">{t('github.push.filename')}</Label>
                            <Input id="push-filename" value={filename} onChange={(e) => { setFilename(e.target.value); setPreview(null); }} placeholder="README.md" className="font-mono" />
                          </div>
                          <div className="space-y-1 md:col-span-2 xl:col-span-2">
                            <Label htmlFor="push-message">{t('github.push.commitMessage')}</Label>
                            <Input id="push-message" value={message} onChange={(e) => setMessage(e.target.value)} />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="secondary">
                            {selectedRepo.owner}/{selectedRepo.name}
                          </Badge>
                          <Badge variant="outline">
                            <GitBranch className="h-2.5 w-2.5" /> {branch || selectedRepo.default_branch}
                          </Badge>
                          {branchesQuery.data && (
                            <span className="text-[10.5px] text-muted-foreground">
                              {t('github.push.branchesAvailable', { count: formatNumber(branchesQuery.data.branches.length) })}
                            </span>
                          )}
                          <Button
                            size="sm"
                            className="ml-auto"
                            onClick={() => previewMutation.mutate()}
                            loading={previewMutation.isPending}
                            disabled={!projectId || !documentId}
                          >
                            <GitCommit /> {t('github.push.previewDiff')}
                          </Button>
                        </div>
                        {!projectId && <p className="text-[11px] text-warning">{t('github.push.importFirst')}</p>}
                        {projectId && !documentId && <p className="text-[11px] text-muted-foreground">{t('github.push.selectDocumentHint')}</p>}

                        {previewMutation.isError && <Alert variant="danger" title={t('github.push.previewFailed')}>{(previewMutation.error as Error).message}</Alert>}
                        {preview && (
                          <div className="space-y-2 rounded-md border border-border">
                            <div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/30 px-3 py-2">
                              <Badge variant={preview.status === 'create' ? 'success' : preview.status === 'update' ? 'warning' : 'outline'}>
                                {t(PREVIEW_STATUS_KEYS[preview.status])}
                              </Badge>
                              <span className="font-mono text-[11px]">{preview.filename}</span>
                              <span className="text-[10.5px] text-muted-foreground">
                                +{formatNumber(preview.additions)} / −{formatNumber(preview.deletions)}
                              </span>
                              <span className="ml-auto text-[10.5px] text-muted-foreground">
                                {preview.remote_exists
                                  ? t('github.push.preview.remote', { sha: preview.remote_sha?.slice(0, 7) ?? t('github.push.preview.unknown') })
                                  : t('github.push.preview.newRemote')}
                              </span>
                            </div>
                            <UnifiedDiffView diff={preview.diff} className="max-h-[320px] rounded-none border-0" />
                            {preview.status === 'unchanged' ? (
                              <p className="px-3 py-2 text-[11.5px] text-muted-foreground">{t('github.push.preview.unchanged')}</p>
                            ) : (
                              <div className="space-y-2 border-t border-border px-3 py-2.5">
                                <label className="flex items-start gap-2 text-[11.5px]">
                                  <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]" />
                                  <span>{preview.confirm_required}</span>
                                </label>
                                <div className="flex flex-wrap items-center gap-2">
                                  <Button size="sm" onClick={() => pushMutation.mutate()} loading={pushMutation.isPending} disabled={!confirmed}>
                                    <UploadCloud /> {t('github.push.confirmPush')}
                                  </Button>
                                  {preview.remote_html_url && (
                                    <a href={preview.remote_html_url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline">
                                      {t('github.push.viewRemote')} <ExternalLink className="h-3 w-3" />
                                    </a>
                                  )}
                                  <span className="text-[10.5px] text-muted-foreground">
                                    {renderWithInlineCode(
                                      t('github.push.expectedSha', { sha: CODE_MARKER }),
                                      preview.remote_sha?.slice(0, 12) ?? t('github.push.noSha'),
                                      'font-mono',
                                    )}
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {pushedUrl && (
                          <Alert variant="success" title={t('github.push.commitCreated')}>
                            <a href={pushedUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-accent hover:underline">
                              {t('github.push.openOnGithub')} <ExternalLink className="h-3 w-3" />
                            </a>
                          </Alert>
                        )}
                      </>
                    )}
                  </CardContent>
                </Card>
              </div>
            )}

            <Card>
              <CardHeader>
                <CardTitle>{t('github.safety.title')}</CardTitle>
                <CardDescription>{t('github.safety.description')}</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 text-[11.5px] text-muted-foreground md:grid-cols-3">
                <div className="flex items-start gap-2 rounded-md border border-border/70 px-3 py-2">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                  {t('github.safety.tokens')}
                </div>
                <div className="flex items-start gap-2 rounded-md border border-border/70 px-3 py-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                  {t('github.safety.diff')}
                </div>
                <div className="flex items-start gap-2 rounded-md border border-border/70 px-3 py-2">
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                  {t('github.safety.noExec')}
                </div>
              </CardContent>
            </Card>
          </>
        )}
      </div>

      <Dialog
        open={disconnectOpen}
        onOpenChange={setDisconnectOpen}
        title={t('github.disconnect.title')}
        description={t('github.disconnect.description')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDisconnectOpen(false)} disabled={disconnectMutation.isPending}>
              {t('common.cancel')}
            </Button>
            <Button variant="destructive" onClick={() => disconnectMutation.mutate()} loading={disconnectMutation.isPending}>
              {t('github.connection.disconnect')}
            </Button>
          </>
        }
      >
        <p className="text-[12px] text-muted-foreground">{t('github.disconnect.body')}</p>
      </Dialog>
    </div>
  );
}
