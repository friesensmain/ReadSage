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
import { toast, toastError } from '@/stores/ui';
import type { GithubRepo, PushPreview } from '@/types';

export function GithubPage() {
  const statusQuery = useGithubStatus();
  const queryClient = useQueryClient();
  const { projectId } = useActiveProject();
  const [token, setToken] = useState('');
  const [deviceFlow, setDeviceFlow] = useState<{ device_code: string; user_code: string; verification_uri: string; expires_in: number; interval: number } | null>(null);
  const [deviceMessage, setDeviceMessage] = useState<string | null>(null);
  const [repoSearch, setRepoSearch] = useState('');
  const [selectedRepo, setSelectedRepo] = useState<GithubRepo | null>(null);
  const [branch, setBranch] = useState('');
  const [documentId, setDocumentId] = useState('');
  const [filename, setFilename] = useState('');
  const [message, setMessage] = useState('docs: update documentation via ReadSage');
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
      toast({ title: 'GitHub connected', description: `Signed in as ${data.status.account?.login ?? 'GitHub user'}.`, variant: 'success' });
    },
    onError: (error) => toastError(error, 'GitHub connection failed'),
  });

  const deviceStart = useMutation({
    mutationFn: api.githubDeviceStart,
    onSuccess: (data) => {
      setDeviceFlow(data.flow);
      setDeviceMessage(null);
    },
    onError: (error) => {
      setDeviceMessage((error as Error).message);
      toastError(error, 'Device flow is not available');
    },
  });

  const devicePoll = useMutation({
    mutationFn: (code: string) => api.githubDevicePoll(code),
    onSuccess: (data) => {
      if (data.poll.status === 'authorized') {
        setDeviceFlow(null);
        setDeviceMessage('Authorized. GitHub is now connected.');
        void queryClient.invalidateQueries({ queryKey: queryKeys.githubStatus });
        void queryClient.invalidateQueries({ queryKey: queryKeys.githubRepos });
        toast({ title: 'GitHub connected', variant: 'success' });
      } else if (data.poll.status === 'pending') {
        setDeviceMessage(data.poll.slow_down ? 'GitHub asked to slow down. Wait a little, then check again.' : 'Authorization is still pending. Finish the browser step, then check again.');
      } else {
        setDeviceMessage(data.poll.status === 'expired' ? 'The device code expired. Start again.' : 'Authorization was denied.');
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
      toast({ title: 'GitHub disconnected', variant: 'success' });
    },
    onError: (error) => toastError(error, 'Could not disconnect'),
  });

  const previewMutation = useMutation({
    mutationFn: () =>
      api.githubPushPreview({
        project_id: projectId ?? '',
        document_id: documentId || undefined,
        filename: filename || undefined,
        branch: branch || undefined,
      }),
    onSuccess: (data) => {
      setPreview(data);
      setConfirmed(false);
      setPushedUrl(null);
    },
    onError: (error) => toastError(error, 'Could not build the push preview'),
  });

  const pushMutation = useMutation({
    mutationFn: () => {
      if (!preview) throw new Error('Generate a preview first.');
      return api.githubPush({
        project_id: projectId ?? '',
        document_id: documentId || undefined,
        filename: filename || undefined,
        branch: branch || undefined,
        message: message.trim() || 'docs: update documentation via ReadSage',
        expected_remote_sha: preview.remote_sha,
        confirm: true,
      });
    },
    onSuccess: (data) => {
      setPushedUrl(data.result.html_url);
      setConfirmed(false);
      setPreview(null);
      void queryClient.invalidateQueries({ queryKey: ['github-branches', selectedRepo?.owner, selectedRepo?.name] });
      toast({ title: 'Pushed to GitHub', description: `Commit ${data.result.commit.slice(0, 7)} · ${data.result.path}`, variant: 'success' });
    },
    onError: (error) => toastError(error, 'Push failed'),
  });

  const filteredRepos = useMemo(() => {
    const repos = reposQuery.data?.repositories ?? [];
    const q = repoSearch.trim().toLowerCase();
    if (!q) return repos;
    return repos.filter((repo) => `${repo.full_name} ${repo.description ?? ''} ${repo.language ?? ''}`.toLowerCase().includes(q));
  }, [reposQuery.data, repoSearch]);

  return (
    <div className="pb-10">
      <PageHeader
        icon={Github}
        title="GitHub Integration"
        description="Connect with a Personal Access Token or GitHub's device flow, inspect the remote diff, then explicitly confirm before any commit is created."
        actions={
          <Button variant="outline" size="sm" onClick={() => void statusQuery.refetch()} loading={statusQuery.isFetching}>
            <RefreshCw /> Refresh status
          </Button>
        }
      />

      <div className="space-y-4 px-6 py-4">
        {statusQuery.isLoading && <LoadingBlock label="Checking GitHub connection…" />}
        {statusQuery.isError && <ErrorState message={(statusQuery.error as Error).message} onRetry={() => void statusQuery.refetch()} />}

        {statusQuery.data && (
          <>
            <Card>
              <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>Connection</CardTitle>
                  <CardDescription>Tokens are stored in the same OS credential store as provider keys and never exposed to the browser.</CardDescription>
                </div>
                {connected ? <Badge variant="success">Connected</Badge> : <Badge variant="outline">Not connected</Badge>}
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
                        {statusQuery.data.status.account?.auth_type === 'oauth' ? 'OAuth device flow' : 'Personal access token'}
                        {statusQuery.data.status.account?.scopes ? ` · scopes: ${statusQuery.data.status.account.scopes}` : ''}
                        {statusQuery.data.status.account?.connected_at ? ` · connected ${timeAgo(statusQuery.data.status.account.connected_at)}` : ''}
                      </p>
                    </div>
                    <div className="ml-auto flex gap-2">
                      <Button variant="outline" size="sm" onClick={() => void reposQuery.refetch()} loading={reposQuery.isFetching}>
                        <RefreshCw /> Reload repositories
                      </Button>
                      <Button variant="destructive-outline" size="sm" onClick={() => setDisconnectOpen(true)}>
                        Disconnect
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="grid gap-4 lg:grid-cols-2">
                    <div className="space-y-2">
                      <p className="text-[12.5px] font-medium">Personal Access Token</p>
                      <p className="text-[11px] text-muted-foreground">
                        Required scopes: {statusQuery.data.status.required_scopes.join(', ')}. A fine-grained token with repository contents write access is
                        sufficient.
                      </p>
                      <Input
                        type="password"
                        autoComplete="off"
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                        placeholder="ghp_… or github_pat_…"
                      />
                      <Button size="sm" onClick={() => connectMutation.mutate()} loading={connectMutation.isPending} disabled={!token.trim()}>
                        <KeyRound /> Connect with token
                      </Button>
                      <p className="text-[10.5px] text-muted-foreground">{statusQuery.data.status.setup_hint}</p>
                    </div>

                    <div className="space-y-2 rounded-md border border-border/70 bg-muted/20 px-3 py-2.5">
                      <p className="text-[12.5px] font-medium">OAuth device flow</p>
                      {!statusQuery.data.status.device_flow_enabled && (
                        <>
                          <p className="text-[11px] text-muted-foreground">
                            Device flow requires your own GitHub OAuth App client ID. ReadSage never ships or invents one.
                          </p>
                          <p className="text-[10.5px] text-muted-foreground">
                            Set <code className="rounded bg-muted px-1 py-0.5 font-mono">READSAGE_GITHUB_CLIENT_ID</code> before starting the backend, then reload this
                            page.
                          </p>
                          <a href={statusQuery.data.status.device_flow_docs} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline">
                            GitHub device flow documentation <ExternalLink className="h-3 w-3" />
                          </a>
                        </>
                      )}
                      {statusQuery.data.status.device_flow_enabled && !deviceFlow && (
                        <>
                          <p className="text-[11px] text-muted-foreground">Start a flow, open the verification page and enter the one-time code shown here.</p>
                          <Button size="sm" variant="outline" onClick={() => deviceStart.mutate()} loading={deviceStart.isPending}>
                            <Github /> Start device flow
                          </Button>
                        </>
                      )}
                      {deviceFlow && (
                        <div className="space-y-2">
                          <div className="flex items-center gap-2">
                            <code className="rounded-md border border-primary/40 bg-primary/10 px-3 py-1.5 font-mono text-lg tracking-[0.25em] text-primary">{deviceFlow.user_code}</code>
                            <a href={deviceFlow.verification_uri} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline">
                              Open {deviceFlow.verification_uri} <ArrowUpRight className="h-3 w-3" />
                            </a>
                          </div>
                          <p className="text-[10.5px] text-muted-foreground">Expires in {Math.round(deviceFlow.expires_in / 60)} minutes. Poll after authorising.</p>
                          <Button size="sm" onClick={() => devicePoll.mutate(deviceFlow.device_code)} loading={devicePoll.isPending}>
                            {devicePoll.isPending ? <Loader2 className="animate-spin" /> : <RefreshCw />} I have authorised — check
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
                    <CardTitle>Repositories</CardTitle>
                    <CardDescription>Visible to the connected account.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input value={repoSearch} onChange={(e) => setRepoSearch(e.target.value)} placeholder="Filter repositories…" className="pl-8" />
                    </div>
                    {reposQuery.isLoading && <LoadingBlock label="Loading repositories…" />}
                    {reposQuery.isError && <ErrorState message={(reposQuery.error as Error).message} onRetry={() => void reposQuery.refetch()} />}
                    {reposQuery.data && filteredRepos.length === 0 && <p className="py-4 text-center text-[11.5px] text-muted-foreground">No repositories match.</p>}
                    <div className="max-h-[420px] space-y-1 overflow-y-auto pr-1">
                      {filteredRepos.map((repo) => (
                        <button
                          key={repo.full_name}
                          type="button"
                          onClick={() => setSelectedRepo(repo)}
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
                    <CardTitle>Push documentation</CardTitle>
                    <CardDescription>Preview the exact remote diff. A commit is only created after you tick the confirmation box.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {!selectedRepo && (
                      <EmptyState icon={Github} title="Select a repository" description="Choose a repository on the left to preview and push a documentation file." />
                    )}
                    {selectedRepo && (
                      <>
                        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
                          <div className="space-y-1 xl:col-span-2">
                            <Label>Project</Label>
                            <ProjectPicker />
                          </div>
                          <div className="space-y-1 xl:col-span-2">
                            <Label htmlFor="push-document">Document</Label>
                            <Select
                              id="push-document"
                              value={documentId}
                              onChange={(e) => {
                                setDocumentId(e.target.value);
                                setPreview(null);
                              }}
                            >
                              <option value="">Select a saved document</option>
                              {documents.map((doc) => (
                                <option key={doc.id} value={doc.id}>
                                  {doc.filename} · v{doc.version}
                                </option>
                              ))}
                            </Select>
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor="push-branch">Branch</Label>
                            <Input id="push-branch" value={branch} onChange={(e) => { setBranch(e.target.value); setPreview(null); }} placeholder={selectedRepo.default_branch} />
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor="push-filename">Filename</Label>
                            <Input id="push-filename" value={filename} onChange={(e) => { setFilename(e.target.value); setPreview(null); }} placeholder="README.md" className="font-mono" />
                          </div>
                          <div className="space-y-1 md:col-span-2 xl:col-span-2">
                            <Label htmlFor="push-message">Commit message</Label>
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
                            <span className="text-[10.5px] text-muted-foreground">{formatNumber(branchesQuery.data.branches.length)} branches available</span>
                          )}
                          <Button
                            size="sm"
                            className="ml-auto"
                            onClick={() => previewMutation.mutate()}
                            loading={previewMutation.isPending}
                            disabled={!projectId || !documentId}
                          >
                            <GitCommit /> Preview diff
                          </Button>
                        </div>
                        {!projectId && <p className="text-[11px] text-warning">Import a project first so ReadSage has a document to push.</p>}
                        {projectId && !documentId && <p className="text-[11px] text-muted-foreground">Select a saved document to build the remote diff.</p>}

                        {previewMutation.isError && <Alert variant="danger" title="Preview failed">{(previewMutation.error as Error).message}</Alert>}
                        {preview && (
                          <div className="space-y-2 rounded-md border border-border">
                            <div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/30 px-3 py-2">
                              <Badge variant={preview.status === 'create' ? 'success' : preview.status === 'update' ? 'warning' : 'outline'}>{preview.status}</Badge>
                              <span className="font-mono text-[11px]">{preview.filename}</span>
                              <span className="text-[10.5px] text-muted-foreground">
                                +{formatNumber(preview.additions)} / −{formatNumber(preview.deletions)}
                              </span>
                              <span className="ml-auto text-[10.5px] text-muted-foreground">
                                {preview.remote_exists ? `remote ${preview.remote_sha?.slice(0, 7) ?? 'unknown'}` : 'new remote file'}
                              </span>
                            </div>
                            <UnifiedDiffView diff={preview.diff} className="max-h-[320px] rounded-none border-0" />
                            {preview.status === 'unchanged' ? (
                              <p className="px-3 py-2 text-[11.5px] text-muted-foreground">The remote file is identical to the local document. Nothing to push.</p>
                            ) : (
                              <div className="space-y-2 border-t border-border px-3 py-2.5">
                                <label className="flex items-start gap-2 text-[11.5px]">
                                  <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]" />
                                  <span>{preview.confirm_required}</span>
                                </label>
                                <div className="flex flex-wrap items-center gap-2">
                                  <Button size="sm" onClick={() => pushMutation.mutate()} loading={pushMutation.isPending} disabled={!confirmed}>
                                    <UploadCloud /> Confirm & push commit
                                  </Button>
                                  {preview.remote_html_url && (
                                    <a href={preview.remote_html_url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline">
                                      View remote file <ExternalLink className="h-3 w-3" />
                                    </a>
                                  )}
                                  <span className="text-[10.5px] text-muted-foreground">
                                    Expected remote SHA: <code className="font-mono">{preview.remote_sha?.slice(0, 12) ?? 'none (create)'}</code>
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {pushedUrl && (
                          <Alert variant="success" title="Commit created">
                            <a href={pushedUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-accent hover:underline">
                              Open the file on GitHub <ExternalLink className="h-3 w-3" />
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
                <CardTitle>Safety model</CardTitle>
                <CardDescription>What ReadSage will and will not do with GitHub.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 text-[11.5px] text-muted-foreground md:grid-cols-3">
                <div className="flex items-start gap-2 rounded-md border border-border/70 px-3 py-2">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                  Tokens are stored server-side and only used for GitHub API calls from the local backend.
                </div>
                <div className="flex items-start gap-2 rounded-md border border-border/70 px-3 py-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                  The remote diff is always shown before a commit. The push call includes the reviewed remote SHA to detect concurrent changes.
                </div>
                <div className="flex items-start gap-2 rounded-md border border-border/70 px-3 py-2">
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                  No repository code is cloned and executed. GitHub imports download an archive snapshot only.
                </div>
              </CardContent>
            </Card>
          </>
        )}
      </div>

      <Dialog
        open={disconnectOpen}
        onOpenChange={setDisconnectOpen}
        title="Disconnect GitHub?"
        description="The stored token is deleted from the credential store. Imported projects and documents remain on disk."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDisconnectOpen(false)} disabled={disconnectMutation.isPending}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => disconnectMutation.mutate()} loading={disconnectMutation.isPending}>
              Disconnect
            </Button>
          </>
        }
      >
        <p className="text-[12px] text-muted-foreground">You can reconnect at any time with a PAT or the device flow.</p>
      </Dialog>
    </div>
  );
}
