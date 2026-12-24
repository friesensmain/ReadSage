import type {
  AppSettings,
  AuditResult,
  AuditSummary,
  DocLanguage,
  DocumentDetail,
  DocumentSummary,
  DocTypeInfo,
  DocType,
  GenerationResult,
  GithubRepo,
  GithubStatus,
  HealthInfo,
  HistoryItem,
  LanguageOption,
  ProjectDetail,
  ProjectSummary,
  ProviderModel,
  ProviderState,
  PushPreview,
  SkillPlan,
  TemplateInfo,
  TransmissionPreview,
  TreeNode,
  FlatFile,
  VerificationResult,
} from '@/types';

const API_BASE = '/api';

export class ApiError extends Error {
  code: string;
  status: number;
  details: Record<string, any>;

  constructor(message: string, code = 'error', status = 500, details: Record<string, any> = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

async function parseError(response: Response): Promise<ApiError> {
  try {
    const data = await response.json();
    if (data && data.error) {
      if (typeof data.error === 'string') return new ApiError(data.error, 'error', response.status);
      return new ApiError(
        data.error.message ?? `Request failed (${response.status})`,
        data.error.code ?? 'error',
        response.status,
        data.error.details ?? {},
      );
    }
    if (data && data.detail) {
      const detail = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail);
      return new ApiError(detail, 'error', response.status);
    }
  } catch {
    // fall through to generic message
  }
  return new ApiError(`Request failed with status ${response.status}.`, 'error', response.status);
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        Accept: 'application/json',
        ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers ?? {}),
      },
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error;
    throw new ApiError(
      'Cannot reach the ReadSage backend. Make sure it is running on 127.0.0.1:8765.',
      'network_error',
      0,
    );
  }
  if (!response.ok) throw await parseError(response);
  if (response.status === 204) return undefined as T;
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) return (await response.text()) as unknown as T;
  return (await response.json()) as T;
}

function jsonBody(body: unknown): RequestInit {
  return { method: 'POST', body: JSON.stringify(body) };
}

export const api = {
  // ---- meta -------------------------------------------------------------
  health: () => request<HealthInfo>('/health'),
  catalogStats: () => request<{ projects: number; documents: number; generations: number; templates: number; doc_types: number }>('/catalog/stats'),
  templates: () => request<{ templates: TemplateInfo[]; count: number }>('/templates'),
  template: (id: string) => request<TemplateInfo>(`/templates/${id}`),
  docTypes: () => request<{ doc_types: DocTypeInfo[] }>('/doc-types'),
  languages: () => request<{ languages: LanguageOption[]; count: number }>('/languages'),

  // ---- providers --------------------------------------------------------
  providers: () =>
    request<{ providers: ProviderState[]; credential_backend: string; uses_os_credential_store: boolean; note: string }>('/providers'),
  saveProvider: (payload: {
    provider: string;
    api_key?: string;
    default_model?: string | null;
    is_default?: boolean;
    settings?: Record<string, unknown>;
  }) => request<{ provider: ProviderState }>('/providers', jsonBody(payload)),
  updateProvider: (
    provider: string,
    payload: { api_key?: string; default_model?: string | null; is_default?: boolean; settings?: Record<string, unknown> },
  ) => request<{ provider: ProviderState }>(`/providers/${provider}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteProvider: (provider: string) => request<{ deleted: boolean }>(`/providers/${provider}`, { method: 'DELETE' }),
  deleteProviderKey: (provider: string) => request<{ provider: ProviderState }>(`/providers/${provider}/key`, { method: 'DELETE' }),
  testProvider: (provider: string) =>
    request<{ result: { ok: boolean; message: string; latency_ms: number | null; model_count: number; models: ProviderModel[] }; provider: ProviderState }>(
      `/providers/${provider}/test`,
      { method: 'POST' },
    ),
  providerModels: (provider: string) => request<{ provider: string; models: ProviderModel[]; count: number }>(`/providers/${provider}/models`),

  // ---- projects ---------------------------------------------------------
  projects: () => request<{ projects: ProjectSummary[] }>('/projects'),
  project: (id: string) => request<{ project: ProjectDetail }>(`/projects/${id}`),
  updateProject: (id: string, payload: { name?: string; default_provider?: string | null; default_model?: string | null }) =>
    request<{ project: ProjectDetail }>(`/projects/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteProject: (id: string) => request<{ deleted: boolean }>(`/projects/${id}`, { method: 'DELETE' }),
  importZip: (file: File, name?: string) => {
    const form = new FormData();
    form.append('source_type', 'zip');
    form.append('name', name ?? '');
    form.append('archive', file, file.name);
    return request<{ project: ProjectDetail }>('/projects/import', { method: 'POST', body: form });
  },
  importUploads: (files: { file: File; path: string }[], sourceType: 'folder' | 'files', name?: string) => {
    const form = new FormData();
    form.append('source_type', sourceType);
    form.append('name', name ?? '');
    files.forEach(({ file, path }) => {
      form.append('paths', path);
      form.append('files', file, file.name);
    });
    return request<{ project: ProjectDetail }>('/projects/import', { method: 'POST', body: form });
  },
  importGithub: (url: string, branch?: string) =>
    request<{ project: ProjectDetail }>('/projects/github', jsonBody({ url, branch: branch || null })),
  tree: (id: string, params: { flat?: boolean; limit?: number; offset?: number } = {}) => {
    const search = new URLSearchParams();
    if (params.flat) search.set('flat', 'true');
    if (params.limit) search.set('limit', String(params.limit));
    if (params.offset) search.set('offset', String(params.offset));
    const qs = search.toString();
    return request<{ flat: boolean; total: number; tree?: TreeNode[]; files?: FlatFile[]; truncated?: boolean }>(`/projects/${id}/tree${qs ? `?${qs}` : ''}`);
  },
  file: (id: string, path: string) =>
    request<{ path: string; content: string; size: number; language: string | null }>(`/projects/${id}/file?path=${encodeURIComponent(path)}`),
  analyze: (id: string) => request<{ analysis: ProjectDetail['analysis']; summary: string }>(`/projects/${id}/analyze`, { method: 'POST' }),
  analysis: (id: string) =>
    request<{ analysis: ProjectDetail['analysis']; summary: string | null; created_at: string | null; history: { id: number; created_at: string | null; summary: string | null }[] }>(
      `/projects/${id}/analysis`,
    ),
  skillPlan: (id: string, payload: { doc_type: DocType; template?: string; task?: string; section?: string; provider?: string; model?: string; language?: DocLanguage }) =>
    request<{ plan: SkillPlan }>(`/projects/${id}/skills/plan`, jsonBody(payload)),
  previewTransmission: (id: string, payload: { doc_type: DocType; template?: string; provider?: string; model?: string; language?: DocLanguage }) =>
    request<TransmissionPreview>(`/projects/${id}/generate/preview`, jsonBody(payload)),
  generate: (id: string, payload: { doc_type: DocType; template?: string; provider?: string; model?: string; language?: DocLanguage }) =>
    request<{ result: GenerationResult }>(`/projects/${id}/generate`, jsonBody({ ...payload, stream: false })),
  improve: (id: string, payload: { doc_type: DocType; template?: string; provider?: string; model?: string; audit_id?: string; language?: DocLanguage }) =>
    request<{ result: GenerationResult }>(`/projects/${id}/improve`, jsonBody(payload)),
  regenerateSection: (id: string, payload: { doc_type: DocType; section: string; template?: string; provider?: string; model?: string; language?: DocLanguage }) =>
    request<{ result: GenerationResult }>(`/projects/${id}/regenerate-section`, jsonBody(payload)),
  audit: (id: string, payload: { document_id?: string; content?: string; doc_type?: DocType; template?: string }) =>
    request<{ audit: AuditResult; id: string; created_at: string }>(`/projects/${id}/audit`, jsonBody(payload)),
  audits: (id: string) => request<{ audits: AuditSummary[] }>(`/projects/${id}/audits`),
  verify: (id: string, payload: { document_id?: string; content?: string; doc_type?: DocType }) =>
    request<{ verification: VerificationResult }>(`/projects/${id}/verify`, jsonBody(payload)),
  projectDocuments: (id: string) => request<{ documents: DocumentSummary[] }>(`/projects/${id}/documents`),

  // ---- documents --------------------------------------------------------
  document: (id: string) => request<{ document: DocumentDetail }>(`/documents/${id}`),
  updateDocument: (id: string, content: string, label?: string) =>
    request<{ document: DocumentDetail; unchanged: boolean }>(`/documents/${id}`, { method: 'PUT', body: JSON.stringify({ content, label }) }),
  documentVersion: (id: string, versionId: number) =>
    request<{ version: DocumentVersionFull }>(`/documents/${id}/versions/${versionId}`),
  restoreVersion: (id: string, versionId: number) =>
    request<{ document: DocumentDetail; restored_from: { version: number } }>(`/documents/${id}/versions/${versionId}/restore`, { method: 'POST' }),
  saveToProject: (id: string) =>
    request<{ saved: boolean; filename: string; location: string; note: string }>(`/documents/${id}/save-to-project`, { method: 'POST' }),
  deleteDocument: (id: string) => request<{ deleted: boolean }>(`/documents/${id}`, { method: 'DELETE' }),
  downloadDocumentUrl: (id: string) => `${API_BASE}/documents/${id}/download`,

  // ---- history ----------------------------------------------------------
  history: (params: { project_id?: string; doc_type?: string; limit?: number; offset?: number } = {}) => {
    const search = new URLSearchParams();
    if (params.project_id) search.set('project_id', params.project_id);
    if (params.doc_type) search.set('doc_type', params.doc_type);
    if (params.limit) search.set('limit', String(params.limit));
    if (params.offset) search.set('offset', String(params.offset));
    const qs = search.toString();
    return request<{ items: HistoryItem[]; total: number; limit: number; offset: number }>(`/history${qs ? `?${qs}` : ''}`);
  },
  historyItem: (id: string) => request<{ generation: HistoryItem }>(`/history/${id}`),
  restoreHistory: (id: string) =>
    request<{ document_id: string; document: DocumentSummary; project_id: string }>(`/history/${id}/restore`, { method: 'POST' }),
  deleteHistory: (id: string) => request<{ deleted: boolean }>(`/history/${id}`, { method: 'DELETE' }),
  exportHistoryUrl: (id: string) => `${API_BASE}/history/${id}/export`,

  // ---- github -----------------------------------------------------------
  githubStatus: () => request<{ status: GithubStatus }>('/github/status'),
  githubConnect: (token: string) => request<{ status: GithubStatus }>('/github/connect', jsonBody({ token })),
  githubDeviceStart: () =>
    request<{ flow: { device_code: string; user_code: string; verification_uri: string; expires_in: number; interval: number } }>('/github/device/start', { method: 'POST' }),
  githubDevicePoll: (deviceCode: string) =>
    request<{ poll: { status: string; slow_down?: boolean } & Partial<GithubStatus> }>('/github/device/poll', jsonBody({ device_code: deviceCode })),
  githubDisconnect: () => request<{ status: GithubStatus }>('/github/disconnect', { method: 'POST' }),
  githubRepos: () => request<{ repositories: GithubRepo[]; count: number }>('/github/repositories'),
  githubRepoBranches: (owner: string, repo: string) => request<{ branches: { name: string; sha: string }[] }>(`/github/repos/${owner}/${repo}/branches`),
  githubPushPreview: (payload: { project_id: string; document_id?: string; filename?: string; content?: string; owner?: string; repo?: string; branch?: string }) =>
    request<PushPreview>('/github/push-preview', jsonBody(payload)),
  githubPush: (payload: { project_id: string; document_id?: string; filename?: string; owner?: string; repo?: string; branch?: string; message: string; expected_remote_sha?: string | null; confirm: boolean }) =>
    request<{ pushed: boolean; result: { commit: string; html_url: string; path: string }; note: string }>('/github/push', jsonBody(payload)),

  // ---- settings ---------------------------------------------------------
  settings: () => request<AppSettings>('/settings'),
  updateSettings: (payload: {
    excluded_paths?: string[];
    ai_max_files?: number | null;
    ai_max_file_chars?: number | null;
    default_template?: string;
    default_doc_language?: DocLanguage;
  }) => request<{ preferences: AppSettings['preferences'] }>('/settings', { method: 'PATCH', body: JSON.stringify(payload) }),
  restoreBackup: (file: File) => {
    const form = new FormData();
    form.append('file', file, file.name);
    return request<{ restored: { documents: number; generations: number; audits: number; projects_missing: number; skipped: number }; note: string }>('/settings/restore', { method: 'POST', body: form });
  },
  resetData: () => request<{ reset: boolean }>('/settings/reset', jsonBody({ confirm: 'DELETE' })),
  backupUrl: () => `${API_BASE}/settings/backup`,
};

export interface DocumentVersionFull {
  id: number;
  version: number;
  label: string;
  source: string;
  created_at: string | null;
  content_length: number;
  content: string;
}

export type StreamEvent =
  | { type: 'start'; doc_type: string }
  | { type: 'stage_start'; stage: string; index: number; total: number; name: string; specialists: string[]; objective: string }
  | { type: 'delta'; stage: string; text: string }
  | { type: 'stage_complete'; stage: string; status: 'completed' | 'failed' | 'skipped'; duration_ms?: number; summary?: string | null; error?: string | null }
  | { type: 'warning'; message: string }
  | { type: 'complete'; content: string }
  | { type: 'result'; result: GenerationResult }
  | { type: 'error'; error: { code: string; message: string; details?: Record<string, any> } };

/** POST an SSE request (EventSource only supports GET, so we parse the stream manually). */
export async function streamGeneration(
  projectId: string,
  payload: { doc_type: DocType; template?: string; provider?: string; model?: string; language?: DocLanguage },
  onEvent: (event: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/projects/${projectId}/generate/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error;
    throw new ApiError('Cannot reach the ReadSage backend. Make sure it is running on 127.0.0.1:8765.', 'network_error', 0);
  }
  if (!response.ok) throw await parseError(response);
  if (!response.body) throw new ApiError('Streaming is not supported by this browser.', 'stream_unsupported', 500);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary = buffer.indexOf('\n\n');
    while (boundary !== -1) {
      const chunk = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const dataLine = chunk
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim())
        .join('');
      if (dataLine) {
        try {
          onEvent(JSON.parse(dataLine) as StreamEvent);
        } catch {
          // ignore malformed keep-alive fragments
        }
      }
      boundary = buffer.indexOf('\n\n');
    }
  }
}
