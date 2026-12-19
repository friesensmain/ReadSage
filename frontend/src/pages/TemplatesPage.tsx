import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Check,
  Eye,
  LayoutTemplate,
  MinusCircle,
  Search,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { queryKeys } from '@/app/query';
import { useActiveProject } from '@/hooks/queries';
import { PageHeader, Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { LinkButton } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { MarkdownPreview } from '@/components/shared/MarkdownPreview';
import { useUiStore } from '@/stores/ui';

const SECTION_LABELS: Record<string, string> = {
  title: 'Title',
  description: 'Description',
  badges: 'Badges',
  screenshots: 'Screenshots',
  features: 'Features',
  tech_stack: 'Tech Stack',
  architecture: 'Architecture',
  requirements: 'Requirements',
  installation: 'Installation',
  configuration: 'Configuration',
  env_vars: 'Environment Variables',
  usage: 'Usage',
  examples: 'Examples',
  api: 'API Reference',
  structure: 'Project Structure',
  testing: 'Testing',
  deployment: 'Deployment',
  contributing: 'Contributing',
  security: 'Security',
  license: 'License',
  acknowledgements: 'Acknowledgements',
  toc: 'Table of Contents',
};

export function TemplatesPage() {
  const templates = useQuery({ queryKey: queryKeys.templates, queryFn: api.templates, staleTime: 5 * 60_000 });
  const { projectId } = useActiveProject();
  const setActiveProject = useUiStore((s) => s.setActiveProjectId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'preview' | 'structure' | 'conventions'>('preview');

  const list = useMemo(() => templates.data?.templates ?? [], [templates.data]);
  const selected = list.find((template) => template.id === selectedId) ?? list[0] ?? null;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((template) => `${template.name} ${template.tagline} ${template.best_for.join(' ')}`.toLowerCase().includes(q));
  }, [list, search]);

  return (
    <div className="pb-10">
      <PageHeader
        icon={LayoutTemplate}
        title="README Templates"
        description="Twelve opinionated structures. Templates guide section order and emphasis; they never fabricate content that the repository cannot support."
        actions={
          projectId ? (
            <LinkButton size="sm" to={`/studio?project=${projectId}&doc=readme${selected ? `&template=${selected.id}` : ''}`}>
              <Wand2 /> Generate with {selected?.name ?? 'template'}
            </LinkButton>
          ) : undefined
        }
      />

      <div className="px-6 py-4">
        {templates.isLoading && <LoadingBlock label="Loading templates…" />}
        {templates.isError && <ErrorState message={(templates.error as Error).message} onRetry={() => void templates.refetch()} />}

        {templates.data && (
          <div className="grid gap-4 xl:grid-cols-[300px_minmax(0,1fr)]">
            <Card className="self-start">
              <CardContent className="space-y-2 p-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search templates…" className="pl-8" />
                </div>
                <div className="space-y-1">
                  {filtered.map((template) => (
                    <button
                      key={template.id}
                      type="button"
                      onClick={() => setSelectedId(template.id)}
                      className={`block w-full rounded-md border px-2.5 py-2 text-left transition-colors ${
                        selected?.id === template.id ? 'border-primary/40 bg-primary/10' : 'border-border/70 hover:bg-secondary/40'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="min-w-0 flex-1 truncate text-[12px] font-medium">{template.name}</span>
                        {selected?.id === template.id && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[10.5px] text-muted-foreground">{template.tagline}</p>
                    </button>
                  ))}
                  {filtered.length === 0 && <p className="py-4 text-center text-[11.5px] text-muted-foreground">No templates match “{search}”.</p>}
                </div>
              </CardContent>
            </Card>

            {selected && (
              <div className="min-w-0 space-y-4">
                <Card>
                  <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <CardTitle className="text-base">{selected.name}</CardTitle>
                      <CardDescription className="mt-0.5 max-w-2xl">{selected.tagline}</CardDescription>
                      <div className="mt-2 flex flex-wrap gap-1">
                        {selected.best_for.map((item) => (
                          <Badge key={item} variant="secondary" className="normal-case">
                            {item}
                          </Badge>
                        ))}
                      </div>
                    </div>
                    {projectId ? (
                      <LinkButton
                        size="sm"
                        to={`/studio?project=${projectId}&doc=readme&template=${selected.id}`}
                        onClick={() => setActiveProject(projectId)}
                      >
                        <Sparkles /> Use this template
                      </LinkButton>
                    ) : (
                      <Badge variant="outline">Import a project to generate</Badge>
                    )}
                  </CardHeader>
                  <CardContent>
                    <div className="mb-3 flex gap-1 rounded-lg border border-border bg-muted/40 p-1">
                      {(['preview', 'structure', 'conventions'] as const).map((value) => (
                        <button
                          key={value}
                          type="button"
                          onClick={() => setTab(value)}
                          className={`flex-1 rounded-md px-2 py-1 text-[11.5px] font-medium capitalize transition-colors ${
                            tab === value ? 'bg-panel text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {value === 'preview' ? 'Live preview' : value}
                        </button>
                      ))}
                    </div>

                    {tab === 'preview' && (
                      <div className="max-h-[60vh] overflow-y-auto rounded-md border border-border bg-panel px-5 py-4">
                        <MarkdownPreview markdown={selected.preview_markdown ?? ''} emptyText="This template has no rendered preview." />
                      </div>
                    )}

                    {tab === 'structure' && (
                      <div className="space-y-4">
                        <div>
                          <p className="mono-label mb-1.5">Section order</p>
                          <ol className="space-y-1">
                            {selected.structure.map((section, index) => (
                              <li key={`${section}-${index}`} className="flex items-center gap-2 rounded border border-border/60 px-2.5 py-1.5 text-[11.5px]">
                                <span className="w-5 text-right font-mono text-[10px] text-muted-foreground">{index + 1}</span>
                                <span className="font-medium">{SECTION_LABELS[section] ?? section}</span>
                                <code className="ml-auto font-mono text-[10px] text-muted-foreground">{section}</code>
                              </li>
                            ))}
                          </ol>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <p className="mono-label mb-1">Optional sections</p>
                            {selected.optional_sections.length === 0 && <p className="text-[11.5px] text-muted-foreground">None</p>}
                            <div className="flex flex-wrap gap-1">
                              {selected.optional_sections.map((section) => (
                                <Badge key={section} variant="outline" className="normal-case">
                                  {SECTION_LABELS[section] ?? section}
                                </Badge>
                              ))}
                            </div>
                          </div>
                          <div>
                            <p className="mono-label mb-1">Excluded sections</p>
                            {selected.excluded_sections.length === 0 && <p className="text-[11.5px] text-muted-foreground">None</p>}
                            <div className="flex flex-wrap gap-1">
                              {selected.excluded_sections.map((section) => (
                                <Badge key={section} variant="danger" className="normal-case">
                                  <MinusCircle className="h-2.5 w-2.5" /> {SECTION_LABELS[section] ?? section}
                                </Badge>
                              ))}
                            </div>
                          </div>
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <Info label="Badge placement" value={selected.badge_placement} />
                          <Info label="Table of contents" value={selected.toc} />
                          <Info label="Examples" value={selected.examples} />
                        </div>
                      </div>
                    )}

                    {tab === 'conventions' && (
                      <div className="space-y-3">
                        <p className="mono-label">Template conventions</p>
                        <ul className="space-y-1.5">
                          {selected.conventions.map((convention) => (
                            <li key={convention} className="flex items-start gap-2 text-[11.5px] text-muted-foreground">
                              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" /> {convention}
                            </li>
                          ))}
                        </ul>
                        <div className="rounded-md border border-border/70 bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground">
                          <p className="flex items-center gap-1.5 font-medium text-foreground">
                            <Eye className="h-3.5 w-3.5" /> How templates are applied
                          </p>
                          <p className="mt-1">
                            The planner orders sections according to this structure and passes the conventions to the draft stage. If the repository lacks evidence for a
                            section, the model is instructed to omit it or mark it as not applicable rather than inventing details. Applying a template to an existing
                            document only reorders sections; content is never silently dropped.
                          </p>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>All templates</CardTitle>
                    <CardDescription>Switch structures without losing the selected project.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {list.map((template) => (
                        <button
                          key={template.id}
                          type="button"
                          onClick={() => setSelectedId(template.id)}
                          className={`rounded-md border px-2.5 py-2 text-left transition-colors ${
                            selected.id === template.id ? 'border-primary/40 bg-primary/10' : 'border-border/70 hover:bg-secondary/40'
                          }`}
                        >
                          <p className="truncate text-[11.5px] font-medium">{template.name}</p>
                          <p className="mt-0.5 line-clamp-2 text-[10px] text-muted-foreground">{template.tagline}</p>
                        </button>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border/70 px-2.5 py-1.5">
      <p className="mono-label">{label}</p>
      <p className="mt-0.5 text-[11.5px]">{value}</p>
    </div>
  );
}
