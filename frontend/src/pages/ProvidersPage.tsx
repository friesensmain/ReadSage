import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  Server,
  ShieldCheck,
  Star,
  Trash2,
  XCircle,
  Zap,
} from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { queryKeys } from '@/app/query';
import { useHealthQuery, useProvidersQuery } from '@/hooks/queries';
import { PageHeader, Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label, Switch } from '@/components/ui/input';
import { Dialog, ConfirmDialog } from '@/components/ui/dialog';
import { Alert, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { Badge } from '@/components/ui/badge';
import { formatNumber, timeAgo, truncate } from '@/lib/utils';
import { toast, toastError } from '@/stores/ui';
import type { ProviderKey, ProviderModel, ProviderState } from '@/types';

export function ProvidersPage() {
  const providersQuery = useProvidersQuery();
  const health = useHealthQuery();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<ProviderState | null>(null);
  const [deleting, setDeleting] = useState<ProviderState | null>(null);
  const [modelsFor, setModelsFor] = useState<ProviderState | null>(null);
  const [models, setModels] = useState<ProviderModel[]>([]);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; message: string; latency_ms: number | null; model_count: number }>>({});

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.providers });
    void queryClient.invalidateQueries({ queryKey: queryKeys.health });
    void queryClient.invalidateQueries({ queryKey: queryKeys.settings });
  };

  const testMutation = useMutation({
    mutationFn: (key: ProviderKey) => api.testProvider(key),
    onSuccess: (data) => {
      setTestResults((prev) => ({ ...prev, [data.provider.key]: data.result }));
      toast({
        title: data.result.ok ? `${data.provider.label} connection OK` : `${data.provider.label} test failed`,
        description: data.result.message,
        variant: data.result.ok ? 'success' : 'error',
      });
      refresh();
    },
    onError: (error, key) => {
      setTestResults((prev) => ({ ...prev, [key]: { ok: false, message: (error as Error).message, latency_ms: null, model_count: 0 } }));
      toastError(error, 'Provider test failed');
    },
  });

  const modelsMutation = useMutation({
    mutationFn: (key: ProviderKey) => api.providerModels(key),
    onSuccess: (data) => {
      setModels(data.models);
      toast({ title: `${formatNumber(data.count)} models available`, description: `Discovered live from ${data.provider}.`, variant: 'success' });
    },
    onError: (error) => toastError(error, 'Could not fetch models'),
  });

  const deleteKeyMutation = useMutation({
    mutationFn: (key: ProviderKey) => api.deleteProviderKey(key),
    onSuccess: () => {
      toast({ title: 'API key removed', description: 'The provider remains listed but cannot generate until a new key is added.', variant: 'success' });
      refresh();
    },
    onError: (error) => toastError(error, 'Could not remove the key'),
  });

  const deleteProviderMutation = useMutation({
    mutationFn: (key: ProviderKey) => api.deleteProvider(key),
    onSuccess: () => {
      toast({ title: 'Provider configuration removed', variant: 'success' });
      setDeleting(null);
      refresh();
    },
    onError: (error) => toastError(error, 'Could not remove the provider'),
  });

  const providers = providersQuery.data?.providers ?? [];
  const configuredCount = providers.filter((p) => p.configured).length;

  return (
    <div className="pb-10">
      <PageHeader
        icon={KeyRound}
        title="AI Providers"
        description="Five provider families behind one interface. Model lists are discovered from each provider at runtime — never hardcoded."
        actions={
          <Button variant="outline" size="sm" onClick={refresh} loading={providersQuery.isFetching}>
            <RefreshCw /> Refresh
          </Button>
        }
      />

      <div className="space-y-4 px-6 py-4">
        {providersQuery.isLoading && <LoadingBlock label="Loading provider status…" />}
        {providersQuery.isError && <ErrorState message={(providersQuery.error as Error).message} onRetry={() => void providersQuery.refetch()} />}

        {providersQuery.data && (
          <>
            <Alert variant={configuredCount > 0 ? 'success' : 'warning'} title={configuredCount > 0 ? `${configuredCount} provider${configuredCount === 1 ? '' : 's'} configured` : 'No provider configured'}>
              Credentials are stored in <strong>{providersQuery.data.credential_backend}</strong>
              {providersQuery.data.uses_os_credential_store ? ' (your operating system keychain)' : ' (encrypted local fallback)'}. API keys are never returned to the
              browser or written into logs; only a masked hint is displayed. {providersQuery.data.note}
            </Alert>

            <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
              {providers.map((provider) => {
                const test = testResults[provider.key];
                return (
                  <Card key={provider.key} className={provider.is_default ? 'border-primary/40' : undefined}>
                    <CardHeader className="flex-row items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <CardTitle>{provider.label}</CardTitle>
                          {provider.is_default && (
                            <Badge variant="accent">
                              <Star className="h-2.5 w-2.5" /> Default
                            </Badge>
                          )}
                          {provider.configured ? <Badge variant="success">Configured</Badge> : <Badge variant="outline">Not configured</Badge>}
                        </div>
                        <CardDescription className="mt-0.5">
                          {provider.requires_api_key ? 'API key required' : 'No API key required'} · streaming {provider.supports_streaming ? 'supported' : 'not supported'} · JSON mode{' '}
                          {provider.supports_json_mode ? 'supported' : 'not supported'}
                        </CardDescription>
                      </div>
                      <a
                        href={provider.docs_url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="inline-flex items-center gap-1 text-[10.5px] text-accent hover:underline"
                      >
                        Docs <ExternalLink className="h-3 w-3" />
                      </a>
                    </CardHeader>
                    <CardContent className="space-y-2.5">
                      <div className="space-y-1 rounded-md border border-border/70 bg-muted/20 px-2.5 py-2 text-[11.5px]">
                        <Row label="API key" value={provider.has_api_key ? provider.api_key_masked ?? 'stored' : 'not stored'} mono />
                        <Row label="Default model" value={provider.default_model || 'provider default'} mono />
                        <Row label="Base URL" value={String(provider.settings.base_url || provider.default_base_url)} mono />
                        <Row label="Last test" value={provider.last_test_message ? `${provider.last_test_message} · ${timeAgo(provider.last_tested_at)}` : 'never tested'} />
                      </div>

                      {test && (
                        <div className={`flex items-start gap-1.5 rounded-md border px-2 py-1.5 text-[11px] ${test.ok ? 'border-success/30 bg-success/10' : 'border-destructive/30 bg-destructive/10'}`}>
                          {test.ok ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" /> : <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />}
                          <div className="min-w-0">
                            <p className="break-words">{test.message}</p>
                            <p className="text-[10px] text-muted-foreground">
                              {test.latency_ms !== null ? `${test.latency_ms} ms · ` : ''}
                              {formatNumber(test.model_count)} models
                            </p>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => testMutation.mutate(provider.key)} loading={testMutation.isPending && testMutation.variables === provider.key}>
                          <Zap /> Test
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setModels([]);
                            setModelsFor(provider);
                            modelsMutation.mutate(provider.key);
                          }}
                          loading={modelsMutation.isPending && modelsMutation.variables === provider.key}
                        >
                          <Server /> Models
                        </Button>
                        <Button size="sm" onClick={() => setEditing(provider)}>
                          {provider.configured ? 'Edit' : 'Configure'}
                        </Button>
                        {provider.has_api_key && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => deleteKeyMutation.mutate(provider.key)}
                            loading={deleteKeyMutation.isPending && deleteKeyMutation.variables === provider.key}
                          >
                            <Trash2 /> Key
                          </Button>
                        )}
                        {provider.configured && (
                          <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setDeleting(provider)}>
                            Remove
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>

            <Card>
              <CardHeader>
                <CardTitle>How provider selection works</CardTitle>
                <CardDescription>Deterministic resolution, no hidden fallbacks.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 text-[11.5px] text-muted-foreground md:grid-cols-3">
                <div className="rounded-md border border-border/70 px-3 py-2">
                  <p className="mb-1 font-medium text-foreground">1. Request override</p>
                  The Studio can request a specific provider and model. If it is configured, it is used exactly.
                </div>
                <div className="rounded-md border border-border/70 px-3 py-2">
                  <p className="mb-1 font-medium text-foreground">2. Project default</p>
                  A project may store its own default provider/model, chosen in the project workspace.
                </div>
                <div className="rounded-md border border-border/70 px-3 py-2">
                  <p className="mb-1 font-medium text-foreground">3. Global default</p>
                  Otherwise the provider marked as default is used. ReadSage never silently switches providers or models.
                </div>
              </CardContent>
            </Card>

            {health.data && (
              <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <ShieldCheck className="h-3.5 w-3.5" />
                Active default: {health.data.default_provider ?? 'none'} {health.data.default_model ? `· ${health.data.default_model}` : ''}. Credential backend:{' '}
                {health.data.credential_backend}.
              </p>
            )}
          </>
        )}
      </div>

      <ProviderDialog
        provider={editing}
        open={Boolean(editing)}
        onOpenChange={(open) => !open && setEditing(null)}
        onSaved={() => {
          setEditing(null);
          refresh();
        }}
      />

      <ModelsDialog
        provider={modelsFor}
        models={models}
        open={Boolean(modelsFor)}
        onOpenChange={(open) => !open && setModelsFor(null)}
        loading={modelsMutation.isPending}
        onRefresh={(key) => modelsMutation.mutate(key)}
        onPick={(model) => {
          if (!modelsFor) return;
          setEditing({ ...modelsFor, default_model: model.id });
          setModelsFor(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Remove ${deleting?.label ?? 'provider'} configuration?`}
        description="This removes the stored API key and provider settings. Generated documents and history are not affected."
        confirmLabel="Remove provider"
        destructive
        loading={deleteProviderMutation.isPending}
        onConfirm={() => deleting && deleteProviderMutation.mutate(deleting.key)}
      />
    </div>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className={`min-w-0 truncate text-right ${mono ? 'font-mono text-[10.5px]' : ''}`} title={value}>
        {value}
      </span>
    </div>
  );
}

function ProviderDialog({
  provider,
  open,
  onOpenChange,
  onSaved,
}: {
  provider: ProviderState | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [temperature, setTemperature] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!provider || !open) return;
    setApiKey('');
    setModel(provider.default_model ?? '');
    setBaseUrl(String(provider.settings.base_url ?? ''));
    setIsDefault(provider.is_default);
    setTemperature(provider.settings.temperature !== undefined ? String(provider.settings.temperature) : '');
    setError(null);
  }, [provider, open]);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!provider) throw new ApiError('No provider selected.', 'validation_error', 400);
      if (provider.requires_api_key && !provider.has_api_key && !apiKey.trim()) {
        throw new ApiError('Enter an API key to configure this provider.', 'validation_error', 400);
      }
      const settings: Record<string, unknown> = {};
      if (baseUrl.trim()) settings.base_url = baseUrl.trim();
      if (temperature.trim()) {
        const parsed = Number(temperature);
        if (Number.isNaN(parsed) || parsed < 0 || parsed > 2) throw new ApiError('Temperature must be a number between 0 and 2.', 'validation_error', 400);
        settings.temperature = parsed;
      }
      const payload = {
        api_key: apiKey.trim() || undefined,
        default_model: model.trim() || null,
        is_default: isDefault,
        settings,
      };
      return provider.configured || provider.has_api_key ? api.updateProvider(provider.key, payload) : api.saveProvider({ provider: provider.key, ...payload });
    },
    onSuccess: (data) => {
      toast({ title: `${data.provider.label} saved`, description: data.provider.is_default ? 'Set as the global default provider.' : 'Configuration updated.', variant: 'success' });
      onSaved();
    },
    onError: (err) => setError((err as Error).message),
  });

  if (!provider) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`${provider.configured ? 'Edit' : 'Configure'} ${provider.label}`}
      description={`Keys are written to ${provider.label}'s adapter only at request time. Existing keys are never displayed back.`}
      size="md"
      dismissible={!mutation.isPending}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button onClick={() => mutation.mutate()} loading={mutation.isPending}>
            Save configuration
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="provider-key">API key {provider.has_api_key ? '(leave blank to keep existing)' : ''}</Label>
          <Input
            id="provider-key"
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={provider.has_api_key ? provider.api_key_masked ?? '••••••••' : 'Paste your API key'}
          />
          <p className="text-[10.5px] text-muted-foreground">
            The key is sent directly to the provider over HTTPS. ReadSage never proxies keys through a third party.
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="provider-model">Default model</Label>
          <Input id="provider-model" value={model} onChange={(e) => setModel(e.target.value)} placeholder="Leave blank to use the provider default" className="font-mono" />
          <p className="text-[10.5px] text-muted-foreground">Use “Models” on the provider card to discover exact model identifiers.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="provider-base-url">Base URL override (optional)</Label>
          <Input id="provider-base-url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder={provider.default_base_url} className="font-mono" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="provider-temperature">Temperature (optional, 0–2)</Label>
          <Input id="provider-temperature" value={temperature} onChange={(e) => setTemperature(e.target.value)} placeholder="Provider default" />
        </div>
        <label className="flex items-center justify-between rounded-md border border-border px-3 py-2">
          <span className="text-[12px]">
            <span className="font-medium">Use as global default</span>
            <span className="mt-0.5 block text-[10.5px] text-muted-foreground">New generations without a project or request override use this provider.</span>
          </span>
          <Switch checked={isDefault} onCheckedChange={setIsDefault} aria-label="Use as global default provider" />
        </label>
        {error && <Alert variant="danger" title="Could not save">{error}</Alert>}
      </div>
    </Dialog>
  );
}

function ModelsDialog({
  provider,
  models,
  open,
  onOpenChange,
  loading,
  onRefresh,
  onPick,
}: {
  provider: ProviderState | null;
  models: ProviderModel[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  loading: boolean;
  onRefresh: (key: ProviderKey) => void;
  onPick: (model: ProviderModel) => void;
}) {
  const [filter, setFilter] = useState('');

  useEffect(() => setFilter(''), [provider]);

  const filtered = models.filter((model) => `${model.id} ${model.name}`.toLowerCase().includes(filter.toLowerCase()));

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`${provider?.label ?? 'Provider'} models`}
      description="Discovered live from the provider's model endpoint. Pick one to use as the default model."
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          {provider && (
            <Button variant="outline" onClick={() => onRefresh(provider.key)} loading={loading}>
              <RefreshCw /> Refresh models
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-2">
        <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter models…" />
        {loading && (
          <div className="flex items-center justify-center gap-2 py-8 text-[12px] text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Asking {provider?.label} for its model list…
          </div>
        )}
        {!loading && models.length === 0 && (
          <p className="py-8 text-center text-[12px] text-muted-foreground">
            No models loaded. {provider?.supports_model_discovery ? 'Use “Refresh models” to query the provider.' : 'This provider does not expose model discovery.'}
          </p>
        )}
        <div className="max-h-[45vh] divide-y divide-border overflow-y-auto rounded-md border border-border">
          {filtered.map((model) => (
            <button
              key={model.id}
              type="button"
              onClick={() => onPick(model)}
              className="block w-full px-3 py-2 text-left transition-colors hover:bg-secondary/50"
            >
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-mono text-[11.5px]">{model.id}</span>
                {model.context_length !== null && <Badge variant="outline">{formatNumber(model.context_length)} ctx</Badge>}
              </div>
              {model.name && model.name !== model.id && <p className="truncate text-[10.5px] text-muted-foreground">{model.name}</p>}
              {model.description && <p className="truncate text-[10px] text-muted-foreground">{truncate(model.description, 140)}</p>}
            </button>
          ))}
        </div>
      </div>
    </Dialog>
  );
}
