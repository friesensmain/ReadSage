import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowRight,
  Boxes,
  CheckCircle2,
  FileCode2,
  FileText,
  FolderGit2,
  GitBranch,
  Package,
  PlayCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  TestTube2,
  Wand2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { queryKeys } from '@/app/query';
import { useUiStore, toastError } from '@/stores/ui';
import { PageHeader, Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button, LinkButton } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, EmptyState, ErrorState, LoadingBlock, Separator } from '@/components/ui/feedback';
import { KeyValue, StatCard } from '@/components/shared/StatCard';
import { ScoreBadge } from '@/components/shared/StatusBadge';
import { formatBytes, formatNumber, sourceTypeLabel, timeAgo, truncate } from '@/lib/utils';

export function ProjectDetailPage() {
  const { projectId = '' } = useParams();
  const queryClient = useQueryClient();
  const setActiveProject = useUiStore((s) => s.setActiveProjectId);

  const projectQuery = useQuery({
    queryKey: queryKeys.project(projectId),
    queryFn: () => api.project(projectId),
    enabled: Boolean(projectId),
  });

  const analyze = useMutation({
    mutationFn: () => api.analyze(projectId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.project(projectId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.analysis(projectId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects });
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
    },
    onError: (error) => toastError(error, 'Analysis failed'),
  });

  if (projectQuery.isLoading) return <LoadingBlock label="Loading project…" />;
  if (projectQuery.isError) return <div className="p-6"><ErrorState message={(projectQuery.error as Error).message} onRetry={() => void projectQuery.refetch()} /></div>;

  const project = projectQuery.data?.project;
  if (!project) return <div className="p-6"><ErrorState message="Project not found." /></div>;
  const analysis = project.analysis;

  return (
    <div className="pb-10">
      <PageHeader
        icon={FolderGit2}
        title={project.name}
        description={project.description || analysis?.repo.description || 'No repository description detected.'}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => analyze.mutate()} loading={analyze.isPending}>
              <RefreshCw /> {analysis ? 'Re-analyse' : 'Analyse repository'}
            </Button>
            <LinkButton
              size="sm"
              variant="outline"
              to="/explorer"
              onClick={() => setActiveProject(project.id)}
            >
              <Search /> Explorer
            </LinkButton>
            <LinkButton size="sm" to="/studio" onClick={() => setActiveProject(project.id)}>
              <Wand2 /> Open Studio
            </LinkButton>
          </>
        }
      />

      <div className="space-y-5 px-6 py-5">
        <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-muted-foreground">
          <Badge variant="secondary">{sourceTypeLabel(project.source_type)}</Badge>
          {project.source_url && (
            <a href={project.source_url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 hover:text-accent">
              <GitBranch className="h-3 w-3" /> {project.source_url.replace(/^https?:\/\//, '')}
            </a>
          )}
          {project.source_branch && <Badge variant="outline">{project.source_branch}</Badge>}
          <span>Imported {timeAgo(project.created_at)}</span>
          {project.last_analyzed_at && <span>· Analysed {timeAgo(project.last_analyzed_at)}</span>}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <StatCard label="Files indexed" value={formatNumber(project.file_count)} icon={FileCode2} />
          <StatCard label="Snapshot size" value={formatBytes(analysis?.repo.total_bytes ?? 0)} icon={Package} accent="accent" />
          <StatCard label="Documents" value={formatNumber(project.document_count)} icon={FileText} accent="success" />
          <StatCard label="Generations" value={formatNumber(project.generation_count)} icon={Sparkles} accent="warning" />
          <StatCard
            label="Latest audit"
            value={project.latest_audit_score !== null ? `${Math.round(project.latest_audit_score)} / 100` : '—'}
            hint={project.latest_audit_at ? timeAgo(project.latest_audit_at) : 'Not audited yet'}
            icon={ShieldCheck}
          />
        </div>

        {!analysis && (
          <EmptyState
            icon={Activity}
            title="This repository has not been analysed yet"
            description="Analysis is fully static: ReadSage reads manifests, configuration, docs and source files. It never installs dependencies or runs repository code."
            action={
              <Button onClick={() => analyze.mutate()} loading={analyze.isPending}>
                <PlayCircle /> Run static analysis
              </Button>
            }
          />
        )}

        {analysis && (
          <>
            <div className="grid gap-5 xl:grid-cols-3">
              <Card className="xl:col-span-2">
                <CardHeader>
                  <CardTitle>Detected stack</CardTitle>
                  <CardDescription>{project.analysis_summary || 'Static evidence summary.'}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    {analysis.languages.length === 0 && <p className="text-[12px] text-muted-foreground">No language evidence found.</p>}
                    {analysis.languages.slice(0, 8).map((lang) => (
                      <div key={lang.name} className="space-y-1">
                        <div className="flex items-center justify-between text-[11.5px]">
                          <span className="font-medium">{lang.name}</span>
                          <span className="text-muted-foreground">
                            {lang.percentage.toFixed(1)}% · {formatNumber(lang.files)} files · {formatBytes(lang.bytes)}
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full" style={{ width: `${Math.max(lang.percentage, 1)}%`, background: lang.color }} />
                        </div>
                      </div>
                    ))}
                  </div>

                  <Separator />

                  <div className="flex flex-wrap gap-1.5">
                    {analysis.frameworks.map((framework) => (
                      <Badge key={`${framework.name}-${framework.category}`} variant="accent" title={framework.evidence}>
                        {framework.name}
                      </Badge>
                    ))}
                    {analysis.package_managers.map((pm) => (
                      <Badge key={pm} variant="secondary">
                        {pm}
                      </Badge>
                    ))}
                    {analysis.build_tools.map((tool) => (
                      <Badge key={tool} variant="outline">
                        {tool}
                      </Badge>
                    ))}
                    {analysis.frameworks.length === 0 && analysis.package_managers.length === 0 && (
                      <span className="text-[12px] text-muted-foreground">No framework or package manager evidence detected.</span>
                    )}
                  </div>

                  <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                    <KeyValue label="Primary language" value={analysis.primary_language ?? '—'} />
                    <KeyValue label="License" value={analysis.license ? `${analysis.license.name} (${analysis.license.spdx})` : 'Not detected'} />
                    <KeyValue label="Tests" value={analysis.tests.frameworks.length ? analysis.tests.frameworks.join(', ') : 'Not detected'} />
                    <KeyValue label="Test files" value={formatNumber(analysis.tests.file_count)} />
                    <KeyValue label="CI" value={analysis.ci.providers.length ? analysis.ci.providers.join(', ') : 'Not detected'} />
                    <KeyValue label="Docker" value={analysis.docker.has_docker ? analysis.docker.dockerfiles.concat(analysis.docker.compose_files).join(', ') || 'Yes' : 'Not detected'} />
                    <KeyValue label="API" value={analysis.api.detected ? `${analysis.api.routes.length} routes` : 'Not detected'} />
                    <KeyValue label="Entry points" value={analysis.entry_points.length ? truncate(analysis.entry_points.join(', '), 48) : '—'} />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Evidence & safety</CardTitle>
                  <CardDescription>What ReadSage found and deliberately excluded.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  <KeyValue label="Git metadata" value={analysis.repo.has_git ? 'Present (not executed)' : 'None'} />
                  <KeyValue label="Secrets redacted" value={formatNumber(analysis.secrets.redacted_count)} />
                  <KeyValue label="Files with secrets" value={analysis.secrets.files_with_secrets.length ? truncate(analysis.secrets.files_with_secrets.join(', '), 60) : 'None'} />
                  <KeyValue label="Prompt-injection flags" value={formatNumber(analysis.prompt_injection_flags.length)} />
                  <KeyValue label="Env examples" value={analysis.env.examples.join(', ') || 'None'} />
                  <KeyValue label="Env variables" value={formatNumber(analysis.env.variables.length)} />
                  <KeyValue label="Documentation files" value={formatNumber(analysis.docs.files.length)} />
                  <KeyValue label="README" value={analysis.docs.readme ? `${analysis.docs.readme.path} · ${formatNumber(analysis.docs.readme.line_count)} lines` : 'Not detected'} />
                  {analysis.secrets.redacted_count > 0 && (
                    <Alert variant="warning" className="mt-2">
                      Secret-like values were detected in the snapshot. They are redacted before any AI transmission, but consider removing them from the source
                      repository.
                    </Alert>
                  )}
                  {analysis.prompt_injection_flags.length > 0 && (
                    <Alert variant="warning" className="mt-2">
                      {formatNumber(analysis.prompt_injection_flags.length)} lines resemble instructions aimed at an AI model. They are stripped from transmitted
                      evidence.
                    </Alert>
                  )}
                </CardContent>
              </Card>
            </div>

            <div className="grid gap-5 xl:grid-cols-3">
              <Card>
                <CardHeader>
                  <CardTitle>Environment variables</CardTitle>
                  <CardDescription>Derived from .env.example files and code references.</CardDescription>
                </CardHeader>
                <CardContent>
                  {analysis.env.variables.length === 0 && <p className="text-[12px] text-muted-foreground">No environment variables documented or referenced.</p>}
                  <div className="max-h-[240px] space-y-1.5 overflow-y-auto pr-1">
                    {analysis.env.variables.slice(0, 30).map((variable) => (
                      <div key={`${variable.name}-${variable.source}`} className="flex items-center gap-2 rounded border border-border/60 px-2 py-1">
                        <code className="min-w-0 flex-1 truncate font-mono text-[11px]">{variable.name}</code>
                        {variable.required && <Badge variant="warning">required</Badge>}
                        <span className="text-[10.5px] text-muted-foreground">{variable.source}</span>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Scripts & commands</CardTitle>
                  <CardDescription>Commands are shown as evidence only; they are never executed.</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-1">
                    {Object.entries(analysis.scripts).slice(0, 14).map(([key, value]) => (
                      <KeyValue key={key} label={key} value={<code className="font-mono text-[11px]">{String(value)}</code>} />
                    ))}
                    {Object.keys(analysis.scripts).length === 0 && <p className="text-[12px] text-muted-foreground">No package scripts detected.</p>}
                  </div>
                  {analysis.ci.commands.length > 0 && (
                    <div className="mt-3">
                      <p className="mono-label mb-1">CI commands</p>
                      {analysis.ci.commands.slice(0, 6).map((command) => (
                        <code key={command} className="mt-1 block truncate rounded bg-muted px-2 py-1 font-mono text-[10.5px]">
                          {command}
                        </code>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Project tree preview</CardTitle>
                  <CardDescription>Top-level structure recorded in the snapshot.</CardDescription>
                </CardHeader>
                <CardContent>
                  <pre className="max-h-[240px] overflow-auto rounded-md border border-border bg-[hsl(222_24%_7%)] p-2.5 font-mono text-[10.5px] leading-[1.6] text-slate-300">
                    {analysis.tree_preview.join('\n') || 'No tree preview.'}
                  </pre>
                </CardContent>
              </Card>
            </div>

            {analysis.api.routes.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle>Detected API routes</CardTitle>
                  <CardDescription>Static extraction from source files — not a live server introspection.</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="max-h-[280px] overflow-y-auto">
                    <table className="w-full text-[11.5px]">
                      <thead>
                        <tr className="border-b border-border text-left text-[10.5px] uppercase tracking-wide text-muted-foreground">
                          <th className="px-2 py-1.5 font-medium">Method</th>
                          <th className="px-2 py-1.5 font-medium">Path</th>
                          <th className="px-2 py-1.5 font-medium">Framework</th>
                          <th className="px-2 py-1.5 font-medium">File</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analysis.api.routes.slice(0, 100).map((route, index) => (
                          <tr key={`${route.method}-${route.path}-${index}`} className="border-b border-border/50 last:border-0">
                            <td className="px-2 py-1.5 font-mono text-accent">{route.method}</td>
                            <td className="px-2 py-1.5 font-mono">{route.path}</td>
                            <td className="px-2 py-1.5 text-muted-foreground">{route.framework}</td>
                            <td className="px-2 py-1.5 font-mono text-muted-foreground">{route.file}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            )}
          </>
        )}

        <div className="grid gap-5 xl:grid-cols-2">
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <div>
                <CardTitle>Documents</CardTitle>
                <CardDescription>Saved documentation for this project.</CardDescription>
              </div>
              <Link to="/studio" onClick={() => setActiveProject(project.id)} className="text-[11.5px] text-accent hover:underline">
                Generate
              </Link>
            </CardHeader>
            <CardContent>
              {project.documents.length === 0 && <p className="py-4 text-center text-[12px] text-muted-foreground">No documents yet.</p>}
              <div className="divide-y divide-border">
                {project.documents.map((document) => (
                  <Link
                    key={document.id}
                    to={`/studio?project=${project.id}&document=${document.id}`}
                    onClick={() => setActiveProject(project.id)}
                    className="flex items-center gap-2 py-2 hover:bg-secondary/30"
                  >
                    <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate font-mono text-[11.5px]">{document.filename}</span>
                    <Badge variant="outline">v{document.version}</Badge>
                    <span className="text-[10.5px] text-muted-foreground">{timeAgo(document.updated_at)}</span>
                    <ArrowRight className="h-3 w-3 text-muted-foreground" />
                  </Link>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <div>
                <CardTitle>Recent audits</CardTitle>
                <CardDescription>Evidence-based quality checks.</CardDescription>
              </div>
              <Link to="/auditor" onClick={() => setActiveProject(project.id)} className="text-[11.5px] text-accent hover:underline">
                Audit
              </Link>
            </CardHeader>
            <CardContent>
              {project.recent_audits.length === 0 && <p className="py-4 text-center text-[12px] text-muted-foreground">No audits yet.</p>}
              <div className="divide-y divide-border">
                {project.recent_audits.map((audit) => (
                  <div key={audit.id} className="flex items-center gap-2 py-2">
                    <ScoreBadge score={audit.score} />
                    <span className="min-w-0 flex-1 truncate text-[11.5px]">{audit.document_filename ?? audit.doc_type ?? 'Document'}</span>
                    {audit.summary && (
                      <span className="text-[10.5px] text-muted-foreground">
                        {audit.summary.errors} err · {audit.summary.warnings} warn
                      </span>
                    )}
                    <span className="text-[10.5px] text-muted-foreground">{timeAgo(audit.created_at)}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-wrap gap-2">
          <LinkButton variant="outline" size="sm" to="/skills" onClick={() => setActiveProject(project.id)}>
            <Sparkles /> Inspect skill plan
          </LinkButton>
          <LinkButton variant="outline" size="sm" to="/auditor" onClick={() => setActiveProject(project.id)}>
            <ShieldCheck /> Run an audit
          </LinkButton>
          <LinkButton variant="outline" size="sm" to="/github" onClick={() => setActiveProject(project.id)}>
            <GitBranch /> Push documentation
          </LinkButton>
          <LinkButton variant="outline" size="sm" to="/history" onClick={() => setActiveProject(project.id)}>
            <Terminal /> Generation history
          </LinkButton>
        </div>

        {analysis && analysis.docs.files.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Existing documentation files</CardTitle>
              <CardDescription>Read from the imported snapshot.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-1.5">
                {analysis.docs.files.map((file) => (
                  <Badge key={file.path} variant="secondary" className="normal-case">
                    <FileText className="h-3 w-3" /> {file.path}
                  </Badge>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {analyze.isError && <Alert variant="danger" title="Analysis failed">{(analyze.error as Error).message}</Alert>}
        {analysis && (
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <CheckCircle2 className="h-3.5 w-3.5 text-success" /> Analysis is static and deterministic. It does not prove the project builds or that every
            detected claim is accurate.
          </p>
        )}
        <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
          <Boxes className="h-3.5 w-3.5" />
          <TestTube2 className="h-3.5 w-3.5" />
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>No repository code is executed at any point.</span>
        </div>
      </div>
    </div>
  );
}
