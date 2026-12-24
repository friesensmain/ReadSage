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
import { ImportIssuesAlert } from '@/components/shared/ImportIssuesAlert';
import { formatBytes, formatNumber, sourceTypeLabel, timeAgo, truncate } from '@/lib/utils';
import { useTranslation } from '@/i18n';

export function ProjectDetailPage() {
  const { projectId = '' } = useParams();
  const queryClient = useQueryClient();
  const setActiveProject = useUiStore((s) => s.setActiveProjectId);
  const { t } = useTranslation();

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
    onError: (error) => toastError(error, t('project.analysisFailed')),
  });

  if (projectQuery.isLoading) return <LoadingBlock label={t('project.loading')} />;
  if (projectQuery.isError) return <div className="p-6"><ErrorState message={(projectQuery.error as Error).message} onRetry={() => void projectQuery.refetch()} /></div>;

  const project = projectQuery.data?.project;
  if (!project) return <div className="p-6"><ErrorState message={t('project.notFound')} /></div>;
  const analysis = project.analysis;

  return (
    <div className="pb-10">
      <PageHeader
        icon={FolderGit2}
        title={project.name}
        description={project.description || analysis?.repo.description || t('project.noDescription')}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => analyze.mutate()} loading={analyze.isPending}>
              <RefreshCw /> {analysis ? t('project.actions.reAnalyse') : t('project.actions.analyseRepository')}
            </Button>
            <LinkButton
              size="sm"
              variant="outline"
              to="/explorer"
              onClick={() => setActiveProject(project.id)}
            >
              <Search /> {t('project.actions.explorer')}
            </LinkButton>
            <LinkButton size="sm" to="/studio" onClick={() => setActiveProject(project.id)}>
              <Wand2 /> {t('project.actions.openStudio')}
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
          <span>{t('project.meta.imported', { time: timeAgo(project.created_at) })}</span>
          {project.last_analyzed_at && <span>· {t('project.meta.analysed', { time: timeAgo(project.last_analyzed_at) })}</span>}
        </div>

        <ImportIssuesAlert stats={project.import_stats} detailed />

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <StatCard label={t('project.stats.filesIndexed')} value={formatNumber(project.file_count)} icon={FileCode2} />
          <StatCard label={t('project.stats.snapshotSize')} value={formatBytes(analysis?.repo.total_bytes ?? 0)} icon={Package} accent="accent" />
          <StatCard label={t('project.stats.documents')} value={formatNumber(project.document_count)} icon={FileText} accent="success" />
          <StatCard label={t('project.stats.generations')} value={formatNumber(project.generation_count)} icon={Sparkles} accent="warning" />
          <StatCard
            label={t('project.stats.latestAudit')}
            value={project.latest_audit_score !== null ? `${Math.round(project.latest_audit_score)} / 100` : '—'}
            hint={project.latest_audit_at ? timeAgo(project.latest_audit_at) : t('project.stats.notAuditedYet')}
            icon={ShieldCheck}
          />
        </div>

        {!analysis && (
          <EmptyState
            icon={Activity}
            title={t('project.empty.title')}
            description={t('project.empty.description')}
            action={
              <Button onClick={() => analyze.mutate()} loading={analyze.isPending}>
                <PlayCircle /> {t('project.actions.runAnalysis')}
              </Button>
            }
          />
        )}

        {analysis && (
          <>
            <div className="grid gap-5 xl:grid-cols-3">
              <Card className="xl:col-span-2">
                <CardHeader>
                  <CardTitle>{t('project.stack.title')}</CardTitle>
                  <CardDescription>{project.analysis_summary || t('project.stack.fallbackSummary')}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    {analysis.languages.length === 0 && <p className="text-[12px] text-muted-foreground">{t('project.stack.noLanguages')}</p>}
                    {analysis.languages.map((lang) => (
                      <div key={lang.name} className="space-y-1">
                        <div className="flex items-center justify-between text-[11.5px]">
                          <span className="font-medium">{lang.name}</span>
                          <span className="text-muted-foreground">
                            {t('project.stack.languageStats', {
                              percentage: lang.percentage.toFixed(1),
                              files: formatNumber(lang.files),
                              size: formatBytes(lang.bytes),
                            })}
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
                      <span className="text-[12px] text-muted-foreground">{t('project.stack.noFrameworks')}</span>
                    )}
                  </div>

                  <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                    <KeyValue label={t('project.stack.primaryLanguage')} value={analysis.primary_language ?? '—'} />
                    <KeyValue label={t('project.stack.license')} value={analysis.license ? `${analysis.license.name} (${analysis.license.spdx})` : t('project.common.notDetected')} />
                    <KeyValue label={t('project.stack.tests')} value={analysis.tests.frameworks.length ? analysis.tests.frameworks.join(', ') : t('project.common.notDetected')} />
                    <KeyValue label={t('project.stack.testFiles')} value={formatNumber(analysis.tests.file_count)} />
                    <KeyValue label={t('project.stack.ci')} value={analysis.ci.providers.length ? analysis.ci.providers.join(', ') : t('project.common.notDetected')} />
                    <KeyValue
                      label={t('project.stack.docker')}
                      value={
                        analysis.docker.has_docker
                          ? analysis.docker.dockerfiles.concat(analysis.docker.compose_files).join(', ') || t('project.common.yes')
                          : t('project.common.notDetected')
                      }
                    />
                    <KeyValue label={t('project.stack.api')} value={analysis.api.detected ? t('project.stack.routesCount', { count: analysis.api.routes.length }) : t('project.common.notDetected')} />
                    <KeyValue label={t('project.stack.entryPoints')} value={analysis.entry_points.length ? truncate(analysis.entry_points.join(', '), 48) : '—'} />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>{t('project.evidence.title')}</CardTitle>
                  <CardDescription>{t('project.evidence.description')}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  <KeyValue label={t('project.evidence.gitMetadata')} value={analysis.repo.has_git ? t('project.evidence.gitPresent') : t('project.common.none')} />
                  <KeyValue label={t('project.evidence.secretsRedacted')} value={formatNumber(analysis.secrets.redacted_count)} />
                  <KeyValue label={t('project.evidence.filesWithSecrets')} value={analysis.secrets.files_with_secrets.length ? truncate(analysis.secrets.files_with_secrets.join(', '), 60) : t('project.common.none')} />
                  <KeyValue label={t('project.evidence.injectionFlags')} value={formatNumber(analysis.prompt_injection_flags.length)} />
                  <KeyValue label={t('project.evidence.envExamples')} value={analysis.env.examples.join(', ') || t('project.common.none')} />
                  <KeyValue label={t('project.evidence.envVariables')} value={formatNumber(analysis.env.variables.length)} />
                  <KeyValue label={t('project.evidence.documentationFiles')} value={formatNumber(analysis.docs.files.length)} />
                  <KeyValue
                    label={t('project.evidence.readme')}
                    value={analysis.docs.readme ? t('project.evidence.readmeSummary', { path: analysis.docs.readme.path, lines: formatNumber(analysis.docs.readme.line_count) }) : t('project.common.notDetected')}
                  />
                  {analysis.secrets.redacted_count > 0 && (
                    <Alert variant="warning" className="mt-2">
                      {t('project.evidence.secretsWarning')}
                    </Alert>
                  )}
                  {analysis.prompt_injection_flags.length > 0 && (
                    <Alert variant="warning" className="mt-2">
                      {t('project.evidence.injectionWarning', { count: formatNumber(analysis.prompt_injection_flags.length) })}
                    </Alert>
                  )}
                </CardContent>
              </Card>
            </div>

            <div className="grid gap-5 xl:grid-cols-3">
              <Card>
                <CardHeader>
                  <CardTitle>{t('project.env.title')}</CardTitle>
                  <CardDescription>{t('project.env.description')}</CardDescription>
                </CardHeader>
                <CardContent>
                  {analysis.env.variables.length === 0 && <p className="text-[12px] text-muted-foreground">{t('project.env.empty')}</p>}
                  <div className="max-h-[240px] space-y-1.5 overflow-y-auto pr-1">
                    {analysis.env.variables.slice(0, 30).map((variable) => (
                      <div key={`${variable.name}-${variable.source}`} className="flex items-center gap-2 rounded border border-border/60 px-2 py-1">
                        <code className="min-w-0 flex-1 truncate font-mono text-[11px]">{variable.name}</code>
                        {variable.required && <Badge variant="warning">{t('project.env.required')}</Badge>}
                        <span className="text-[10.5px] text-muted-foreground">{variable.source}</span>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>{t('project.scripts.title')}</CardTitle>
                  <CardDescription>{t('project.scripts.description')}</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-1">
                    {Object.entries(analysis.scripts).slice(0, 14).map(([key, value]) => (
                      <KeyValue key={key} label={key} value={<code className="font-mono text-[11px]">{String(value)}</code>} />
                    ))}
                    {Object.keys(analysis.scripts).length === 0 && <p className="text-[12px] text-muted-foreground">{t('project.scripts.empty')}</p>}
                  </div>
                  {analysis.ci.commands.length > 0 && (
                    <div className="mt-3">
                      <p className="mono-label mb-1">{t('project.scripts.ciCommands')}</p>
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
                  <CardTitle>{t('project.tree.title')}</CardTitle>
                  <CardDescription>{t('project.tree.description')}</CardDescription>
                </CardHeader>
                <CardContent>
                  <pre className="max-h-[240px] overflow-auto rounded-md border border-border bg-[hsl(222_24%_7%)] p-2.5 font-mono text-[10.5px] leading-[1.6] text-slate-300">
                    {analysis.tree_preview.join('\n') || t('project.tree.empty')}
                  </pre>
                </CardContent>
              </Card>
            </div>

            {analysis.api.routes.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle>{t('project.routes.title')}</CardTitle>
                  <CardDescription>{t('project.routes.description')}</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="max-h-[280px] overflow-y-auto">
                    <table className="w-full text-[11.5px]">
                      <thead>
                        <tr className="border-b border-border text-left text-[10.5px] uppercase tracking-wide text-muted-foreground">
                          <th className="px-2 py-1.5 font-medium">{t('project.routes.method')}</th>
                          <th className="px-2 py-1.5 font-medium">{t('project.routes.path')}</th>
                          <th className="px-2 py-1.5 font-medium">{t('project.routes.framework')}</th>
                          <th className="px-2 py-1.5 font-medium">{t('project.routes.file')}</th>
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
                <CardTitle>{t('project.documents.title')}</CardTitle>
                <CardDescription>{t('project.documents.description')}</CardDescription>
              </div>
              <Link to="/studio" onClick={() => setActiveProject(project.id)} className="text-[11.5px] text-accent hover:underline">
                {t('project.documents.generate')}
              </Link>
            </CardHeader>
            <CardContent>
              {project.documents.length === 0 && <p className="py-4 text-center text-[12px] text-muted-foreground">{t('project.documents.empty')}</p>}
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
                <CardTitle>{t('project.audits.title')}</CardTitle>
                <CardDescription>{t('project.audits.description')}</CardDescription>
              </div>
              <Link to="/auditor" onClick={() => setActiveProject(project.id)} className="text-[11.5px] text-accent hover:underline">
                {t('project.audits.audit')}
              </Link>
            </CardHeader>
            <CardContent>
              {project.recent_audits.length === 0 && <p className="py-4 text-center text-[12px] text-muted-foreground">{t('project.audits.empty')}</p>}
              <div className="divide-y divide-border">
                {project.recent_audits.map((audit) => (
                  <div key={audit.id} className="flex items-center gap-2 py-2">
                    <ScoreBadge score={audit.score} />
                    <span className="min-w-0 flex-1 truncate text-[11.5px]">{audit.document_filename ?? audit.doc_type ?? t('project.audits.documentFallback')}</span>
                    {audit.summary && (
                      <span className="text-[10.5px] text-muted-foreground">
                        {t('project.audits.summary', { errors: audit.summary.errors, warnings: audit.summary.warnings })}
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
          <LinkButton variant="outline" size="sm" to="/studio?tab=skills" onClick={() => setActiveProject(project.id)}>
            <Sparkles /> {t('project.actions.inspectSkillPlan')}
          </LinkButton>
          <LinkButton variant="outline" size="sm" to="/auditor" onClick={() => setActiveProject(project.id)}>
            <ShieldCheck /> {t('project.actions.runAudit')}
          </LinkButton>
          <LinkButton variant="outline" size="sm" to="/connections?tab=github" onClick={() => setActiveProject(project.id)}>
            <GitBranch /> {t('project.actions.pushDocumentation')}
          </LinkButton>
          <LinkButton variant="outline" size="sm" to="/studio?tab=history" onClick={() => setActiveProject(project.id)}>
            <Terminal /> {t('project.actions.generationHistory')}
          </LinkButton>
        </div>

        {analysis && analysis.docs.files.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>{t('project.existingDocs.title')}</CardTitle>
              <CardDescription>{t('project.existingDocs.description')}</CardDescription>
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

        {analyze.isError && <Alert variant="danger" title={t('project.analysisFailed')}>{(analyze.error as Error).message}</Alert>}
        {analysis && (
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <CheckCircle2 className="h-3.5 w-3.5 text-success" /> {t('project.footer.staticNote')}
          </p>
        )}
        <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
          <Boxes className="h-3.5 w-3.5" />
          <TestTube2 className="h-3.5 w-3.5" />
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>{t('project.footer.noExecution')}</span>
        </div>
      </div>
    </div>
  );
}
