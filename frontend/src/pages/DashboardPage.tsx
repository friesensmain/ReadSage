import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Boxes,
  FileText,
  FolderGit2,
  History,
  LayoutDashboard,
  LayoutTemplate,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { queryKeys } from '@/app/query';
import { useHealthQuery, useProjectsQuery, useStatsQuery } from '@/hooks/queries';
import { PageHeader, Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button, LinkButton } from '@/components/ui/button';
import { Alert, ErrorState, EmptyState, LoadingBlock, Spinner } from '@/components/ui/feedback';
import { Badge } from '@/components/ui/badge';
import { ScoreBadge } from '@/components/shared/StatusBadge';
import { StatCard } from '@/components/shared/StatCard';
import { formatNumber, timeAgo, truncate } from '@/lib/utils';

export function DashboardPage() {
  const health = useHealthQuery();
  const stats = useStatsQuery();
  const projects = useProjectsQuery();
  const history = useQuery({
    queryKey: queryKeys.history({ limit: 6, scope: 'dashboard' }),
    queryFn: () => api.history({ limit: 6 }),
  });

  return (
    <div className="pb-10">
      <PageHeader
        icon={LayoutDashboard}
        title="Dashboard"
        description="Local-first repository intelligence. Everything stays on this machine except the evidence you explicitly send to your chosen AI provider."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => { void health.refetch(); void stats.refetch(); void projects.refetch(); }} loading={health.isFetching || stats.isFetching}>
              <RefreshCw /> Refresh
            </Button>
            <LinkButton size="sm" to="/projects?import=1">
              <Plus /> Import project
            </LinkButton>
          </>
        }
      />

      <div className="space-y-5 px-6 py-5">
        {health.isError && (
          <ErrorState
            message={(health.error as Error).message}
            onRetry={() => {
              void health.refetch();
            }}
          />
        )}

        {health.data && !health.data.ai_configured && (
          <Alert variant="warning" title="No AI provider configured yet">
            You can import and analyse repositories, browse files, audit existing documentation and use templates without AI. To generate
            documents, add an API key in{' '}
            <Link to="/providers" className="font-medium text-accent hover:underline">
              AI Providers
            </Link>
            . Keys are stored in your operating system credential store when available.
          </Alert>
        )}

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <StatCard label="Projects" value={stats.data?.projects ?? '—'} icon={FolderGit2} hint="Imported repository snapshots" />
          <StatCard label="Documents" value={stats.data?.documents ?? '—'} icon={FileText} accent="accent" hint="Saved documentation files" />
          <StatCard label="Generations" value={stats.data?.generations ?? '—'} icon={Sparkles} accent="success" hint="Recorded AI generation runs" />
          <StatCard label="Templates" value={stats.data?.templates ?? '—'} icon={LayoutTemplate} accent="warning" hint="README structures" />
          <StatCard label="Doc types" value={stats.data?.doc_types ?? '—'} icon={ShieldCheck} hint="Supported document families" />
        </div>

        <div className="grid gap-5 xl:grid-cols-3">
          <Card className="xl:col-span-2">
            <CardHeader className="flex-row items-center justify-between">
              <div>
                <CardTitle>Recent projects</CardTitle>
                <CardDescription>Open a workspace to explore code, plan skills and generate documentation.</CardDescription>
              </div>
              <Link to="/projects" className="text-[11.5px] text-accent hover:underline">
                All projects
              </Link>
            </CardHeader>
            <CardContent>
              {projects.isLoading && <LoadingBlock label="Loading projects…" />}
              {projects.isError && <ErrorState message={(projects.error as Error).message} onRetry={() => void projects.refetch()} />}
              {projects.data && projects.data.projects.length === 0 && (
                <EmptyState
                  icon={FolderGit2}
                  title="No projects yet"
                  description="Import a ZIP archive, a local folder, individual files, or a public GitHub repository."
                  action={
                    <LinkButton size="sm" to="/projects?import=1">
                      <Plus /> Import your first project
                    </LinkButton>
                  }
                />
              )}
              <div className="divide-y divide-border">
                {projects.data?.projects.slice(0, 5).map((project) => (
                  <Link
                    key={project.id}
                    to={`/projects/${project.id}`}
                    className="flex items-center gap-3 py-2.5 transition-colors hover:bg-secondary/40"
                  >
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted text-muted-foreground">
                      <FolderGit2 className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-medium">{project.name}</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {[project.primary_language, project.source_type, `${formatNumber(project.file_count)} files`].filter(Boolean).join(' · ')}
                        {project.analysis_summary ? ` · ${truncate(project.analysis_summary, 90)}` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <ScoreBadge score={project.latest_audit_score} />
                      <span className="hidden text-[11px] text-muted-foreground sm:inline">{timeAgo(project.updated_at)}</span>
                      <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                    </div>
                  </Link>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recent generations</CardTitle>
              <CardDescription>Newest AI documentation runs.</CardDescription>
            </CardHeader>
            <CardContent>
              {history.isLoading && <LoadingBlock label="Loading history…" />}
              {history.isError && <ErrorState message={(history.error as Error).message} />}
              {history.data && history.data.items.length === 0 && (
                <EmptyState icon={History} title="No generations yet" description="Generate a document in the Studio to see it here." />
              )}
              <div className="space-y-2">
                {history.data?.items.map((item) => (
                  <Link key={item.id} to="/history" className="block rounded-md border border-border/70 px-2.5 py-2 hover:bg-secondary/40">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline">{item.doc_type_label}</Badge>
                      <span className="ml-auto text-[10.5px] text-muted-foreground">{timeAgo(item.created_at)}</span>
                    </div>
                    <p className="mt-1 truncate text-[12px] font-medium">{item.project_name ?? item.project_id}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{truncate(item.content_preview, 90)}</p>
                  </Link>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {[
            { to: '/explorer', icon: FolderGit2, title: 'Explore a repository', text: 'Browse the imported snapshot with syntax highlighting.' },
            { to: '/studio', icon: Wand2, title: 'Generate documentation', text: 'Select specialists, preview evidence, stream the draft.' },
            { to: '/auditor', icon: ShieldCheck, title: 'Audit quality', text: 'Evidence-based scoring with explicit limitations.' },
            { to: '/providers', icon: Boxes, title: 'Configure AI', text: 'OpenRouter, DeepSeek, OpenAI, Gemini or Anthropic.' },
          ].map((action) => (
            <Link
              key={action.to}
              to={action.to}
              className="group flex items-start gap-3 rounded-lg border border-border bg-panel px-4 py-3 transition-colors hover:border-primary/40 hover:bg-primary/5"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted text-muted-foreground group-hover:text-primary">
                <action.icon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-[12.5px] font-medium">{action.title}</p>
                <p className="mt-0.5 text-[11.5px] text-muted-foreground">{action.text}</p>
              </div>
            </Link>
          ))}
        </div>

        {health.isLoading && (
          <div className="flex items-center gap-2 text-[11.5px] text-muted-foreground">
            <Spinner /> Checking local backend…
          </div>
        )}
      </div>
    </div>
  );
}
