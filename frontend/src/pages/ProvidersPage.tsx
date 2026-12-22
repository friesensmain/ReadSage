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
import { useTranslation } from '@/i18n';
import { toast, toastError } from '@/stores/ui';
import type { ProviderKey, ProviderModel, ProviderState } from '@/types';

const BACKEND_MARKER = '\u0000backend\u0000';

export function ProvidersPage({ embedded = false }: { embedded?: boolean } = {}) {
  const providersQuery = useProvidersQuery();
  const health = useHealthQuery();
  const queryClient = useQueryClient();
  const { t } = useTranslation();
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
        title: data.result.ok
          ? t('providers.toast.testOk', { provider: data.provider.label })
          : t('providers.toast.testFailed', { provider: data.provider.label }),
        description: data.result.message,
        variant: data.result.ok ? 'success' : 'error',
      });
      refresh();
    },
    onError: (error, key) => {
      setTestResults((prev) => ({ ...prev, [key]: { ok: false, message: (error as Error).message, latency_ms: null, model_count: 0 } }));
      toastError(error, t('providers.toast.testError'));
    },
  });

  const modelsMutation = useMutation({
    mutationFn: (key: ProviderKey) => api.providerModels(key),
    onSuccess: (data) => {
      setModels(data.models);
      toast({
        title: t('providers.toast.modelsAvailable', { count: formatNumber(data.count) }),
        description: t('providers.toast.modelsDiscovered', { provider: data.provider }),
        variant: 'success',
      });
    },
    onError: (error) => toastError(error, t('providers.toast.modelsFailed')),
  });

  const deleteKeyMutation = useMutation({
    mutationFn: (key: ProviderKey) => api.deleteProviderKey(key),
    onSuccess: () => {
      toast({ title: t('providers.toast.keyRemovedTitle'), description: t('providers.toast.keyRemovedDescription'), variant: 'success' });
      refresh();
    },
    onError: (error) => toastError(error, t('providers.toast.keyRemoveFailed')),
  });

  const deleteProviderMutation = useMutation({
    mutationFn: (key: ProviderKey) => api.deleteProvider(key),
    onSuccess: () => {
      toast({ title: t('providers.toast.providerRemovedTitle'), variant: 'success' });
      setDeleting(null);
      refresh();
    },
    onError: (error) => toastError(error, t('providers.toast.providerRemoveFailed')),
  });

  const providers = providersQuery.data?.providers ?? [];
  const configuredCount = providers.filter((p) => p.configured).length;

  return (
    <div className={embedded ? '' : 'pb-10'}>
      {!embedded && (
        <PageHeader
          icon={KeyRound}
          title={t('providers.title')}
          description={t('providers.description')}
          actions={
            <Button variant="outline" size="sm" onClick={refresh} loading={providersQuery.isFetching}>
              <RefreshCw /> {t('providers.refresh')}
            </Button>
          }
        />
      )}

      <div className="space-y-4 px-6 py-4">
        {providersQuery.isLoading && <LoadingBlock label={t('providers.loading')} />}
        {providersQuery.isError && <ErrorState message={(providersQuery.error as Error).message} onRetry={() => void providersQuery.refetch()} />}

        {providersQuery.data && (
          <>
            <Alert
              variant={configuredCount > 0 ? 'success' : 'warning'}
              title={
                configuredCount > 0
                  ? configuredCount === 1
                    ? t('providers.configuredOne', { count: configuredCount })
                    : t('providers.configuredMany', { count: configuredCount })
                  : t('providers.noneConfigured')
              }
            >
              <CredentialStorageNote
                backend={providersQuery.data.credential_backend}
                osStore={providersQuery.data.uses_os_credential_store}
                note={providersQuery.data.note}
              />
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
                              <Star className="h-2.5 w-2.5" /> {t('providers.badge.default')}
                            </Badge>
                          )}
                          {provider.configured ? (
                            <Badge variant="success">{t('providers.badge.configured')}</Badge>
                          ) : (
                            <Badge variant="outline">{t('providers.badge.notConfigured')}</Badge>
                          )}
                        </div>
                        <CardDescription className="mt-0.5">
                          {t('providers.capabilities.line', {
                            apiKey: provider.requires_api_key
                              ? t('providers.capabilities.apiKeyRequired')
                              : t('providers.capabilities.apiKeyNotRequired'),
                            streaming: provider.supports_streaming
                              ? t('providers.capabilities.supported')
                              : t('providers.capabilities.notSupported'),
                            json: provider.supports_json_mode
                              ? t('providers.capabilities.supported')
                              : t('providers.capabilities.notSupported'),
                          })}
                        </CardDescription>
                      </div>
                      <a
                        href={provider.docs_url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="inline-flex items-center gap-1 text-[10.5px] text-accent hover:underline"
                      >
                        {t('providers.docs')} <ExternalLink className="h-3 w-3" />
                      </a>
                    </CardHeader>
                    <CardContent className="space-y-2.5">
                      <div className="space-y-1 rounded-md border border-border/70 bg-muted/20 px-2.5 py-2 text-[11.5px]">
                        <Row
                          label={t('providers.row.apiKey')}
                          value={provider.has_api_key ? provider.api_key_masked ?? t('providers.value.stored') : t('providers.value.notStored')}
                          mono
                        />
                        <Row label={t('providers.row.defaultModel')} value={provider.default_model || t('providers.value.providerDefault')} mono />
                        <Row label={t('providers.row.baseUrl')} value={String(provider.settings.base_url || provider.default_base_url)} mono />
                        <Row
                          label={t('providers.row.lastTest')}
                          value={
                            provider.last_test_message
                              ? t('providers.row.lastTestValue', { message: provider.last_test_message, time: timeAgo(provider.last_tested_at) })
                              : t('providers.value.neverTested')
                          }
                        />
                      </div>

                      {test && (
                        <div className={`flex items-start gap-1.5 rounded-md border px-2 py-1.5 text-[11px] ${test.ok ? 'border-success/30 bg-success/10' : 'border-destructive/30 bg-destructive/10'}`}>
                          {test.ok ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" /> : <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />}
                          <div className="min-w-0">
                            <p className="break-words">{test.message}</p>
                            <p className="text-[10px] text-muted-foreground">
                              {test.latency_ms !== null
                                ? t('providers.test.latencyModels', { latency: test.latency_ms, models: formatNumber(test.model_count) })
                                : t('providers.test.models', { models: formatNumber(test.model_count) })}
                            </p>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => testMutation.mutate(provider.key)} loading={testMutation.isPending && testMutation.variables === provider.key}>
                          <Zap /> {t('providers.actions.test')}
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
                          <Server /> {t('providers.actions.models')}
                        </Button>
                        <Button size="sm" onClick={() => setEditing(provider)}>
                          {provider.configured ? t('providers.actions.edit') : t('providers.actions.configure')}
                        </Button>
                        {provider.has_api_key && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => deleteKeyMutation.mutate(provider.key)}
                            loading={deleteKeyMutation.isPending && deleteKeyMutation.variables === provider.key}
                          >
                            <Trash2 /> {t('providers.actions.key')}
                          </Button>
                        )}
                        {provider.configured && (
                          <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setDeleting(provider)}>
                            {t('providers.actions.remove')}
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
                <CardTitle>{t('providers.selection.title')}</CardTitle>
                <CardDescription>{t('providers.selection.description')}</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 text-[11.5px] text-muted-foreground md:grid-cols-3">
                <div className="rounded-md border border-border/70 px-3 py-2">
                  <p className="mb-1 font-medium text-foreground">{t('providers.selection.step1Title')}</p>
                  {t('providers.selection.step1Body')}
                </div>
                <div className="rounded-md border border-border/70 px-3 py-2">
                  <p className="mb-1 font-medium text-foreground">{t('providers.selection.step2Title')}</p>
                  {t('providers.selection.step2Body')}
                </div>
                <div className="rounded-md border border-border/70 px-3 py-2">
                  <p className="mb-1 font-medium text-foreground">{t('providers.selection.step3Title')}</p>
                  {t('providers.selection.step3Body')}
                </div>
              </CardContent>
            </Card>

            {health.data && (
              <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <ShieldCheck className="h-3.5 w-3.5" />
                {health.data.default_provider
                  ? health.data.default_model
                    ? t('providers.activeDefault.withModel', {
                        provider: health.data.default_provider,
                        model: health.data.default_model,
                        backend: health.data.credential_backend,
                      })
                    : t('providers.activeDefault.withProvider', {
                        provider: health.data.default_provider,
                        backend: health.data.credential_backend,
                      })
                  : t('providers.activeDefault.none', { backend: health.data.credential_backend })}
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
        title={t('providers.remove.title', { provider: deleting?.label ?? t('providers.remove.fallbackName') })}
        description={t('providers.remove.description')}
        confirmLabel={t('providers.remove.confirm')}
        destructive
        loading={deleteProviderMutation.isPending}
        onConfirm={() => deleting && deleteProviderMutation.mutate(deleting.key)}
      />
    </div>
  );
}

function CredentialStorageNote({ backend, osStore, note }: { backend: string; osStore: boolean; note: string }) {
  const { t } = useTranslation();
  const text = t(osStore ? 'providers.credentials.osStore' : 'providers.credentials.fallback', { backend: BACKEND_MARKER, note });
  const markerIndex = text.indexOf(BACKEND_MARKER);
  if (markerIndex === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, markerIndex)}
      <strong>{backend}</strong>
      {text.slice(markerIndex + BACKEND_MARKER.length)}
    </>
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
  const { t } = useTranslation();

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
      if (!provider) throw new ApiError(t('providers.dialog.errors.noProvider'), 'validation_error', 400);
      if (provider.requires_api_key && !provider.has_api_key && !apiKey.trim()) {
        throw new ApiError(t('providers.dialog.errors.apiKeyRequired'), 'validation_error', 400);
      }
      const settings: Record<string, unknown> = {};
      if (baseUrl.trim()) settings.base_url = baseUrl.trim();
      if (temperature.trim()) {
        const parsed = Number(temperature);
        if (Number.isNaN(parsed) || parsed < 0 || parsed > 2) throw new ApiError(t('providers.dialog.errors.temperature'), 'validation_error', 400);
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
      toast({
        title: t('providers.toast.savedTitle', { provider: data.provider.label }),
        description: data.provider.is_default ? t('providers.toast.savedDefault') : t('providers.toast.savedUpdated'),
        variant: 'success',
      });
      onSaved();
    },
    onError: (err) => setError((err as Error).message),
  });

  if (!provider) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={
        provider.configured
          ? t('providers.dialog.titleEdit', { provider: provider.label })
          : t('providers.dialog.titleConfigure', { provider: provider.label })
      }
      description={t('providers.dialog.description', { provider: provider.label })}
      size="md"
      dismissible={!mutation.isPending}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={mutation.isPending}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => mutation.mutate()} loading={mutation.isPending}>
            {t('providers.dialog.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="provider-key">
            {provider.has_api_key ? t('providers.dialog.apiKeyLabelExisting') : t('providers.dialog.apiKeyLabel')}
          </Label>
          <Input
            id="provider-key"
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={provider.has_api_key ? provider.api_key_masked ?? '••••••••' : t('providers.dialog.apiKeyPlaceholder')}
          />
          <p className="text-[10.5px] text-muted-foreground">{t('providers.dialog.apiKeyHint')}</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="provider-model">{t('providers.dialog.defaultModelLabel')}</Label>
          <Input
            id="provider-model"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={t('providers.dialog.defaultModelPlaceholder')}
            className="font-mono"
          />
          <p className="text-[10.5px] text-muted-foreground">{t('providers.dialog.defaultModelHint')}</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="provider-base-url">{t('providers.dialog.baseUrlLabel')}</Label>
          <Input id="provider-base-url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder={provider.default_base_url} className="font-mono" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="provider-temperature">{t('providers.dialog.temperatureLabel')}</Label>
          <Input
            id="provider-temperature"
            value={temperature}
            onChange={(e) => setTemperature(e.target.value)}
            placeholder={t('providers.dialog.temperaturePlaceholder')}
          />
        </div>
        <label className="flex items-center justify-between rounded-md border border-border px-3 py-2">
          <span className="text-[12px]">
            <span className="font-medium">{t('providers.dialog.useDefault')}</span>
            <span className="mt-0.5 block text-[10.5px] text-muted-foreground">{t('providers.dialog.useDefaultHint')}</span>
          </span>
          <Switch checked={isDefault} onCheckedChange={setIsDefault} aria-label={t('providers.dialog.useDefaultAria')} />
        </label>
        {error && <Alert variant="danger" title={t('providers.dialog.saveFailed')}>{error}</Alert>}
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
  const { t } = useTranslation();

  useEffect(() => setFilter(''), [provider]);

  const filtered = models.filter((model) => `${model.id} ${model.name}`.toLowerCase().includes(filter.toLowerCase()));

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('providers.models.title', { provider: provider?.label ?? t('providers.genericProvider') })}
      description={t('providers.models.description')}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('providers.models.close')}
          </Button>
          {provider && (
            <Button variant="outline" onClick={() => onRefresh(provider.key)} loading={loading}>
              <RefreshCw /> {t('providers.models.refresh')}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-2">
        <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t('providers.models.filterPlaceholder')} />
        {loading && (
          <div className="flex items-center justify-center gap-2 py-8 text-[12px] text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> {t('providers.models.loading', { provider: provider?.label ?? t('providers.genericProvider') })}
          </div>
        )}
        {!loading && models.length === 0 && (
          <p className="py-8 text-center text-[12px] text-muted-foreground">
            {provider?.supports_model_discovery ? t('providers.models.emptyRefreshable') : t('providers.models.emptyUnsupported')}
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
                {model.context_length !== null && (
                  <Badge variant="outline">{t('providers.models.contextLength', { count: formatNumber(model.context_length) })}</Badge>
                )}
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
