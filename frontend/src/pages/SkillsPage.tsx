import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  ClipboardCheck,
  Layers,
  ListChecks,
  RefreshCw,
  Sparkles,
  Terminal,
  Wand2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useActiveProject, useDocTypesQuery, useTemplatesQuery } from '@/hooks/queries';
import { PageHeader, Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button, LinkButton } from '@/components/ui/button';
import { Label, Select } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Alert, EmptyState, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { ProjectPicker } from '@/components/shared/ProjectPicker';
import { formatNumber, timeAgo } from '@/lib/utils';
import { useTranslation } from '@/i18n';
import type { DocType } from '@/types';

export function SkillsPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { t } = useTranslation();
  const { projectId, project, isLoading } = useActiveProject();
  const docTypes = useDocTypesQuery();
  const templates = useTemplatesQuery();
  const [docType, setDocType] = useState<DocType>('readme');
  const [template, setTemplate] = useState('');

  useEffect(() => {
    if (!template && templates.data?.templates.length) {
      setTemplate(templates.data.templates[0].id);
    }
  }, [templates.data, template]);

  const planQuery = useQuery({
    queryKey: ['skill-plan-view', projectId, docType, template],
    queryFn: () =>
      api.skillPlan(projectId ?? '', {
        doc_type: docType,
        template: template || undefined,
      }),
    enabled: Boolean(projectId),
    staleTime: 60_000,
  });

  const plan = planQuery.data?.plan;

  return (
    <div className={embedded ? '' : 'pb-10'}>
      {!embedded && (
        <PageHeader
          icon={Sparkles}
          title={t('skills.title')}
          description={t('skills.description')}
          actions={
            <>
              <ProjectPicker compact />
              <Button variant="outline" size="sm" onClick={() => void planQuery.refetch()} loading={planQuery.isFetching}>
                <RefreshCw /> {t('skills.replan')}
              </Button>
            </>
          }
        />
      )}

      <div className="space-y-4 px-6 py-4">
        {isLoading && <LoadingBlock label={t('skills.loadingProject')} />}
        {!isLoading && !projectId && (
          <EmptyState icon={Sparkles} title={t('skills.noProjectTitle')} description={t('skills.noProjectDescription')} />
        )}

        {projectId && (
          <>
            <Card>
              <CardContent className="flex flex-wrap items-end gap-3 px-4 py-3">
                <div className="min-w-[180px] space-y-1">
                  <Label htmlFor="skill-doc-type">{t('skills.docType')}</Label>
                  <Select id="skill-doc-type" value={docType} onChange={(e) => setDocType(e.target.value as DocType)}>
                    {(docTypes.data?.doc_types ?? []).map((info) => (
                      <option key={info.id} value={info.id}>
                        {info.label}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="min-w-[200px] space-y-1">
                  <Label htmlFor="skill-template">{t('skills.template')}</Label>
                  <Select id="skill-template" value={template} onChange={(e) => setTemplate(e.target.value)}>
                    <option value="">{t('skills.templateAuto')}</option>
                    {(templates.data?.templates ?? []).map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="ml-auto flex items-center gap-2">
                  <LinkButton size="sm" variant="outline" to={`/studio?project=${projectId}&doc=${docType}${template ? `&template=${template}` : ''}`}>
                    <Wand2 /> {t('skills.openInStudio')}
                  </LinkButton>
                </div>
              </CardContent>
            </Card>

            {planQuery.isLoading && <LoadingBlock label={t('skills.selectingSpecialists')} />}
            {planQuery.isError && <ErrorState message={(planQuery.error as Error).message} onRetry={() => void planQuery.refetch()} />}

            {plan && (
              <>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                  <Summary label={t('skills.summary.task')} value={plan.task.replace(/_/g, ' ')} />
                  <Summary label={t('skills.summary.template')} value={plan.template_name} />
                  <Summary label={t('skills.summary.specialists')} value={String(plan.selected_specialists.length)} />
                  <Summary label={t('skills.summary.stages')} value={t('skills.summary.stagesValue', { count: plan.execution_model.stage_count })} />
                </div>

                <Alert variant="info" title={t('skills.execution.title')}>
                  {t('skills.execution.description', {
                    description: plan.execution_model.description,
                    stages: plan.execution_model.stages.join(' → '),
                  })}
                </Alert>

                <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
                  <div className="space-y-4">
                    <Card>
                      <CardHeader>
                        <CardTitle>{t('skills.stages.title')}</CardTitle>
                        <CardDescription>{t('skills.stages.description')}</CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-2">
                        {plan.stages.map((stage) => (
                          <div key={stage.key} className="rounded-md border border-border/70 px-3 py-2.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="flex h-5 w-5 items-center justify-center rounded-full border border-primary/30 bg-primary/10 font-mono text-[10px] text-primary">
                                {stage.index + 1}
                              </span>
                              <p className="text-[12.5px] font-medium">{stage.name}</p>
                              <Badge variant="outline">{stage.output}</Badge>
                              <span className="ml-auto text-[10.5px] text-muted-foreground">{stage.role}</span>
                            </div>
                            <p className="mt-1.5 text-[11.5px] text-muted-foreground">{stage.objective}</p>
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {stage.specialist_names.map((name) => (
                                <Badge key={name} variant="secondary" className="normal-case">
                                  {name}
                                </Badge>
                              ))}
                            </div>
                            {stage.instructions.length > 0 && (
                              <ul className="mt-2 space-y-0.5 border-t border-border/60 pt-1.5 text-[10.5px] text-muted-foreground">
                                {stage.instructions.slice(0, 5).map((instruction) => (
                                  <li key={instruction} className="flex items-start gap-1">
                                    <CheckCircle2 className="mt-0.5 h-2.5 w-2.5 shrink-0 text-success" /> {instruction}
                                  </li>
                                ))}
                              </ul>
                            )}
                            {stage.evidence_refs.length > 0 && (
                              <p className="mt-1.5 truncate font-mono text-[10px] text-muted-foreground">
                                {t('skills.stages.evidence', { refs: stage.evidence_refs.join(', ') })}
                              </p>
                            )}
                          </div>
                        ))}
                      </CardContent>
                    </Card>

                    <Card>
                      <CardHeader>
                        <CardTitle>{t('skills.constraints.title')}</CardTitle>
                        <CardDescription>{t('skills.constraints.description')}</CardDescription>
                      </CardHeader>
                      <CardContent>
                        <ul className="space-y-1 text-[11.5px] text-muted-foreground">
                          {plan.constraints.map((constraint) => (
                            <li key={constraint} className="flex items-start gap-1.5">
                              <ListChecks className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" /> {constraint}
                            </li>
                          ))}
                        </ul>
                      </CardContent>
                    </Card>
                  </div>

                  <div className="space-y-4">
                    <Card>
                      <CardHeader>
                        <CardTitle>{t('skills.specialists.title')}</CardTitle>
                        <CardDescription>{t('skills.specialists.description')}</CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-1.5">
                        {plan.selected_specialists.map((specialist) => (
                          <div key={specialist.id} className="rounded-md border border-border/70 px-2.5 py-2">
                            <div className="flex items-center gap-2">
                              <Sparkles className="h-3.5 w-3.5 text-primary" />
                              <p className="text-[12px] font-medium">{specialist.name}</p>
                              <Badge variant="outline" className="ml-auto">
                                {specialist.stage}
                              </Badge>
                            </div>
                            <p className="mt-1 text-[11px] text-muted-foreground">{specialist.mission}</p>
                            <p className="mt-1 text-[10.5px] text-accent">{specialist.reason}</p>
                          </div>
                        ))}
                        {plan.selected_specialists.length === 0 && <p className="text-[11.5px] text-muted-foreground">{t('skills.specialists.empty')}</p>}
                      </CardContent>
                    </Card>

                    <Card>
                      <CardHeader>
                        <CardTitle>{t('skills.context.title')}</CardTitle>
                        <CardDescription>{t('skills.context.description')}</CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-1 text-[11px]">
                        <ContextRow label={t('skills.context.files')} value={formatNumber(plan.context.file_count)} />
                        <ContextRow label={t('skills.context.primaryLanguage')} value={plan.context.primary_language ?? '—'} />
                        <ContextRow label={t('skills.context.frameworks')} value={(plan.context.frameworks ?? []).join(', ') || '—'} />
                        <ContextRow label={t('skills.context.docsFound')} value={formatNumber(plan.context.documentation_files)} />
                        <ContextRow label={t('skills.context.existingDoc')} value={plan.existing_document_supplied ? t('skills.context.yes') : t('skills.context.no')} />
                        <ContextRow label={t('skills.context.provider')} value={plan.provider ?? t('skills.context.notConfigured')} />
                        <ContextRow label={t('skills.context.model')} value={plan.model ?? '—'} />
                        <ContextRow label={t('skills.context.generated')} value={timeAgo(plan.generated_at)} />
                        {plan.excluded_by_user && plan.excluded_by_user.length > 0 && (
                          <div className="pt-1">
                            <p className="mono-label mb-1">{t('skills.context.excludedBySettings')}</p>
                            <div className="flex flex-wrap gap-1">
                              {plan.excluded_by_user.map((path) => (
                                <Badge key={path} variant="outline" className="normal-case">
                                  {path}
                                </Badge>
                              ))}
                            </div>
                          </div>
                        )}
                      </CardContent>
                    </Card>

                    <Card>
                      <CardHeader>
                        <CardTitle>{t('skills.tryIt.title')}</CardTitle>
                        <CardDescription>{t('skills.tryIt.description')}</CardDescription>
                      </CardHeader>
                      <CardContent>
                        <LinkButton
                          className="w-full"
                          to={`/studio?project=${projectId}&doc=${docType}${template ? `&template=${template}` : ''}`}
                        >
                          <Wand2 /> {t('skills.tryIt.openStudio')}
                        </LinkButton>
                        <p className="mt-2 text-[10.5px] text-muted-foreground">
                          {t('skills.tryIt.hint')}
                        </p>
                      </CardContent>
                    </Card>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                  <Layers className="h-3.5 w-3.5" />
                  <Terminal className="h-3.5 w-3.5" />
                  <ClipboardCheck className="h-3.5 w-3.5" />
                  <span>
                    {t('skills.footer', {
                      name: project?.name ?? t('skills.projectFallback'),
                      time: timeAgo(plan.generated_at),
                    })}
                  </span>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-panel px-3.5 py-2.5">
      <p className="mono-label">{label}</p>
      <p className="mt-1 truncate text-[13px] font-medium capitalize">{value}</p>
    </div>
  );
}

function ContextRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border/50 py-0.5 last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 truncate text-right font-medium">{value}</span>
    </div>
  );
}
