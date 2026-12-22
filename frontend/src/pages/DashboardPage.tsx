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
import { useTranslation } from '@/i18n';

export function DashboardPage() {
  const { t } = useTranslation();
  const health = useHealthQuery();
  const stats = useStatsQuery();
  const projects = useProjectsQuery();
  const history = useQuery({
    queryKey: queryKeys.history({ limit: 6, scope: 'dashboard' }),
    queryFn: () => api.history({ limit: 6 }),
  });
  const [aiWarningBeforeLink, aiWarningAfterLink = ''] = t('dashboard.aiWarning.description').split('{link}');

  return (
    <div className="pb-10">
      <PageHeader
        icon={LayoutDashboard}
        title={t('dashboard.title')}
        description={t('dashboard.description')}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => { void health.refetch(); void stats.refetch(); void projects.refetch(); }} loading={health.isFetching || stats.isFetching}>
              <RefreshCw /> {t('dashboard.actions.refresh')}
            </Button>
            <LinkButton size="sm" to="/projects?import=1">
              <Plus /> {t('dashboard.actions.importProject')}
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
          <Alert variant="warning" title={t('dashboard.aiWarning.title')}>
            {aiWarningBeforeLink}
            <Link to="/connections?tab=providers" className="font-medium text-accent hover:underline">
              {t('dashboard.aiWarning.linkLabel')}
            </Link>
            {aiWarningAfterLink}
          </Alert>
        )}

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <StatCard label={t('dashboard.stats.projects')} value={stats.data?.projects ?? '—'} icon={FolderGit2} hint={t('dashboard.stats.projectsHint')} />
          <StatCard label={t('dashboard.stats.documents')} value={stats.data?.documents ?? '—'} icon={FileText} accent="accent" hint={t('dashboard.stats.documentsHint')} />
          <StatCard label={t('dashboard.stats.generations')} value={stats.data?.generations ?? '—'} icon={Sparkles} accent="success" hint={t('dashboard.stats.generationsHint')} />
          <StatCard label={t('dashboard.stats.templates')} value={stats.data?.templates ?? '—'} icon={LayoutTemplate} accent="warning" hint={t('dashboard.stats.templatesHint')} />
          <StatCard label={t('dashboard.stats.docTypes')} value={stats.data?.doc_types ?? '—'} icon={ShieldCheck} hint={t('dashboard.stats.docTypesHint')} />
        </div>

        <div className="grid gap-5 xl:grid-cols-3">
          <Card className="xl:col-span-2">
            <CardHeader className="flex-row items-center justify-between">
              <div>
                <CardTitle>{t('dashboard.recentProjects.title')}</CardTitle>
                <CardDescription>{t('dashboard.recentProjects.description')}</CardDescription>
              </div>
              <Link to="/projects" className="text-[11.5px] text-accent hover:underline">
                {t('dashboard.recentProjects.all')}
              </Link>
            </CardHeader>
            <CardContent>
              {projects.isLoading && <LoadingBlock label={t('common.loadingProjects')} />}
              {projects.isError && <ErrorState message={(projects.error as Error).message} onRetry={() => void projects.refetch()} />}
              {projects.data && projects.data.projects.length === 0 && (
                <EmptyState
                  icon={FolderGit2}
                  title={t('dashboard.recentProjects.emptyTitle')}
                  description={t('dashboard.recentProjects.emptyDescription')}
                  action={
                    <LinkButton size="sm" to="/projects?import=1">
                      <Plus /> {t('dashboard.recentProjects.importFirst')}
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
                        {[project.primary_language, project.source_type, t('dashboard.recentProjects.fileCount', { count: formatNumber(project.file_count) })].filter(Boolean).join(' · ')}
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
              <CardTitle>{t('dashboard.recentGenerations.title')}</CardTitle>
              <CardDescription>{t('dashboard.recentGenerations.description')}</CardDescription>
            </CardHeader>
            <CardContent>
              {history.isLoading && <LoadingBlock label={t('dashboard.recentGenerations.loading')} />}
              {history.isError && <ErrorState message={(history.error as Error).message} />}
              {history.data && history.data.items.length === 0 && (
                <EmptyState icon={History} title={t('dashboard.recentGenerations.emptyTitle')} description={t('dashboard.recentGenerations.emptyDescription')} />
              )}
              <div className="space-y-2">
                {history.data?.items.map((item) => (
                  <Link key={item.id} to="/studio?tab=history" className="block rounded-md border border-border/70 px-2.5 py-2 hover:bg-secondary/40">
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
            { to: '/explorer', icon: FolderGit2, title: t('dashboard.quickActions.exploreTitle'), text: t('dashboard.quickActions.exploreText') },
            { to: '/studio', icon: Wand2, title: t('dashboard.quickActions.generateTitle'), text: t('dashboard.quickActions.generateText') },
            { to: '/auditor', icon: ShieldCheck, title: t('dashboard.quickActions.auditTitle'), text: t('dashboard.quickActions.auditText') },
            { to: '/connections?tab=providers', icon: Boxes, title: t('dashboard.quickActions.configureAiTitle'), text: t('dashboard.quickActions.configureAiText') },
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
            <Spinner /> {t('dashboard.checkingBackend')}
          </div>
        )}
      </div>
    </div>
  );
}
