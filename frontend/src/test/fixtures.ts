import type {
  AppSettings,
  DocTypeInfo,
  GenerationResult,
  HistoryItem,
  ProjectDetail,
  ProjectSummary,
  ProviderState,
  SkillPlan,
  TemplateInfo,
  TransmissionPreview,
} from '@/types';

export function healthEnvelope(overrides: Record<string, unknown> = {}) {
  return {
    status: 'ok',
    name: 'ReadSage',
    version: '0.1.2',
    host: '127.0.0.1',
    port: 8765,
    credential_backend: 'encrypted-file',
    uses_os_credential_store: false,
    ai_configured: true,
    default_provider: 'openrouter',
    default_model: 'acme/model-1',
    github_connected: false,
    ...overrides,
  };
}

export function providerState(overrides: Partial<ProviderState> = {}): ProviderState {
  return {
    key: 'openrouter',
    label: 'OpenRouter',
    docs_url: 'https://openrouter.ai/docs',
    supports_streaming: true,
    supports_model_discovery: true,
    supports_json_mode: true,
    requires_api_key: true,
    default_base_url: 'https://openrouter.ai/api/v1',
    configured: false,
    has_api_key: false,
    api_key_masked: null,
    default_model: null,
    is_default: false,
    settings: {},
    last_test_status: null,
    last_test_message: null,
    last_tested_at: null,
    ...overrides,
  };
}

export function providersEnvelope() {
  return {
    providers: [
      providerState({
        configured: true,
        has_api_key: true,
        api_key_masked: 'sk-or-…abcd',
        default_model: 'acme/model-1',
        is_default: true,
        last_test_status: 'ok',
        last_test_message: 'Connection OK · 2 models',
        last_tested_at: new Date().toISOString(),
      }),
      providerState({ key: 'deepseek', label: 'DeepSeek', docs_url: 'https://api-docs.deepseek.com', default_base_url: 'https://api.deepseek.com/v1' }),
      providerState({ key: 'openai', label: 'OpenAI', docs_url: 'https://platform.openai.com/docs', default_base_url: 'https://api.openai.com/v1' }),
      providerState({ key: 'gemini', label: 'Google Gemini', docs_url: 'https://ai.google.dev', default_base_url: 'https://generativelanguage.googleapis.com/v1beta' }),
      providerState({ key: 'anthropic', label: 'Anthropic Claude', docs_url: 'https://docs.anthropic.com', default_base_url: 'https://api.anthropic.com/v1' }),
    ],
    credential_backend: 'encrypted-file',
    uses_os_credential_store: false,
    note: 'Keys are encrypted locally.',
  };
}

export function projectSummary(overrides: Partial<ProjectSummary> = {}): ProjectSummary {
  return {
    id: 'p1',
    name: 'sample-python-api',
    description: 'FastAPI task API',
    source_type: 'zip',
    source_url: null,
    source_branch: null,
    default_provider: null,
    default_model: null,
    created_at: '2026-12-19T10:00:00Z',
    updated_at: '2026-12-19T10:00:00Z',
    last_analyzed_at: '2026-12-19T10:01:00Z',
    file_count: 12,
    document_count: 0,
    generation_count: 0,
    primary_language: 'Python',
    languages: [{ name: 'Python', files: 8, bytes: 12000, percentage: 90, color: '#3572A5' }],
    frameworks: ['FastAPI'],
    license: 'MIT',
    has_readme: true,
    analysis_summary: 'FastAPI service with pytest and Docker.',
    latest_audit_score: null,
    latest_audit_at: null,
    import_stats: null,
    ...overrides,
  };
}

export function projectDetail(overrides: Partial<ProjectDetail> = {}): ProjectDetail {
  return {
    ...projectSummary(),
    analysis: null,
    analysis_history: [],
    documents: [],
    recent_audits: [],
    github: null,
    ...overrides,
  };
}

export function docTypeInfo(overrides: Partial<DocTypeInfo> = {}): DocTypeInfo {
  return {
    id: 'readme',
    filename: 'README.md',
    title: 'README',
    label: 'README',
    description: 'Project overview',
    icon: 'book',
    sections: ['title', 'description', 'installation'],
    focus: 'Overview',
    requires_ai: false,
    ...overrides,
  };
}

export function docTypesEnvelope() {
  return {
    doc_types: [
      docTypeInfo(),
      docTypeInfo({ id: 'contributing', filename: 'CONTRIBUTING.md', title: 'Contributing', label: 'Contributing', description: 'How to contribute' }),
      docTypeInfo({ id: 'security', filename: 'SECURITY.md', title: 'Security Policy', label: 'Security Policy', description: 'Security' }),
    ],
  };
}

export function templateInfo(overrides: Partial<TemplateInfo> = {}): TemplateInfo {
  return {
    id: 'standard',
    name: 'Standard README',
    tagline: 'Balanced structure for most projects.',
    best_for: ['Libraries', 'Services'],
    structure: ['title', 'description', 'installation', 'usage', 'license'],
    optional_sections: ['testing'],
    excluded_sections: ['screenshots'],
    badge_placement: 'right',
    toc: 'auto',
    examples: 'one short example',
    conventions: ['Lead with the problem solved.'],
    preview_markdown: '# Project\n\n## Installation\n\n```bash\npip install demo\n```\n',
    ...overrides,
  };
}

export function templatesEnvelope() {
  return {
    templates: [
      templateInfo(),
      templateInfo({ id: 'minimal', name: 'Minimal', tagline: 'Short and direct.', structure: ['title', 'description', 'license'] }),
    ],
    count: 2,
  };
}

export function settingsEnvelope(): AppSettings {
  return {
    preferences: {
      excluded_paths: ['vendor'],
      ai_max_files: null,
      ai_max_file_chars: null,
      default_template: 'standard',
      default_doc_language: 'en',
    },
    languages: [
      { code: 'en', name: 'English', native_name: 'English' },
      { code: 'tr', name: 'Turkish', native_name: 'Türkçe' },
      { code: 'de', name: 'German', native_name: 'Deutsch' },
    ],
    templates: [
      { id: 'standard', name: 'Standard README' },
      { id: 'minimal', name: 'Minimal' },
    ],
    doc_types: [{ id: 'readme', label: 'README' }],
    limits: { max_ai_files: 40, max_ai_file_chars: 12000 },
    runtime: {
      host: '127.0.0.1',
      port: 8765,
      data_dir: '/tmp/readsage-test',
      credential_backend: 'encrypted-file',
      uses_os_credential_store: false,
      version: '0.1.2',
    },
    privacy: {
      binding: 'Bound to 127.0.0.1 only.',
      telemetry: 'No telemetry is collected.',
    },
  };
}

export function skillPlan(overrides: Partial<SkillPlan> = {}): SkillPlan {
  return {
    doc_type: 'readme',
    doc_type_label: 'README',
    template: 'standard',
    template_name: 'Standard README',
    task: 'generate_document',
    section: null,
    existing_document_supplied: false,
    provider: 'openrouter',
    model: 'acme/model-1',
    execution_model: {
      type: 'sequential_pipeline',
      stage_count: 3,
      description: 'Stages run one after another; later stages read earlier outputs.',
      stages: ['brief', 'draft', 'review'],
    },
    selected_specialists: [
      { id: 'api_architect', name: 'API Architect', mission: 'Document API surface.', stage: 'draft', reason: 'FastAPI routes detected.' },
      { id: 'security_auditor', name: 'Security Auditor', mission: 'Document security posture.', stage: 'review', reason: 'No SECURITY.md found.' },
    ],
    stages: [
      {
        index: 0,
        key: 'brief',
        name: 'Brief',
        role: 'Planning',
        specialists: ['api_architect'],
        specialist_names: ['API Architect'],
        objective: 'Plan the document.',
        instructions: ['Use only repository evidence.'],
        evidence_refs: ['README.md'],
        output: 'json',
      },
      {
        index: 1,
        key: 'draft',
        name: 'Draft',
        role: 'Writing',
        specialists: ['api_architect'],
        specialist_names: ['API Architect'],
        objective: 'Write Markdown.',
        instructions: ['Cite real commands.'],
        evidence_refs: ['main.py'],
        output: 'markdown',
      },
      {
        index: 2,
        key: 'review',
        name: 'Review',
        role: 'Quality',
        specialists: ['security_auditor'],
        specialist_names: ['Security Auditor'],
        objective: 'Review for issues.',
        instructions: [],
        evidence_refs: [],
        output: 'json',
      },
    ],
    constraints: ['Never invent commands.', 'Never fabricate install steps.'],
    context: {
      file_count: 12,
      primary_language: 'Python',
      frameworks: ['FastAPI'],
      documentation_files: 2,
    },
    evidence_refs: ['README.md', 'main.py'],
    excluded_by_user: ['vendor'],
    generated_at: '2026-12-19T10:00:00Z',
    ...overrides,
  };
}

export function previewEnvelope(): TransmissionPreview {
  return {
    provider: 'openrouter',
    provider_label: 'OpenRouter',
    model: 'acme/model-1',
    doc_type: 'readme',
    template: 'standard',
    template_name: 'Standard README',
    notice: 'Only the listed files are sent. Secrets are redacted first.',
    files: [
      { path: 'README.md', chars: 1200, truncated: false, redactions: 1, injection_lines_removed: 0, had_secret_findings: true },
      { path: 'main.py', chars: 800, truncated: false, redactions: 0, injection_lines_removed: 0, had_secret_findings: false },
    ],
    total_chars: 2000,
    redactions: 1,
    excluded_by_user: ['vendor'],
    stages: [
      { key: 'brief', name: 'Brief', specialists: ['api_architect'], output: 'json' },
      { key: 'draft', name: 'Draft', specialists: ['api_architect'], output: 'markdown' },
      { key: 'review', name: 'Review', specialists: ['security_auditor'], output: 'json' },
    ],
    specialists: ['api_architect', 'security_auditor'],
  };
}

export function generationResult(overrides: Partial<GenerationResult> = {}): GenerationResult {
  const plan = skillPlan();
  return {
    generation_id: 'g1',
    document_id: 'd1',
    document_version: 1,
    filename: 'README.md',
    content: '# sample-python-api\n\n## Installation\n\n```bash\npip install -r requirements.txt\n```\n\n## Usage\n\nRun `uvicorn app.main:app`.\n',
    generated_markdown: '# sample-python-api\n',
    verification: {
      summary: { verified: 1, partially_verified: 1, unverified: 1, contradicted: 0, total: 3 },
      claims: [
        { id: 'c1', type: 'command', claim: 'pip install -r requirements.txt', status: 'verified', evidence: 'requirements.txt exists', section: 'Installation', line: 5 },
      ],
    },
    skill_plan: plan,
    stages: [
      { index: 0, key: 'brief', name: 'Brief', role: 'Planning', specialists: ['api_architect'], specialist_names: ['API Architect'], objective: 'Plan', status: 'completed', duration_ms: 500, usage: { prompt_tokens: 100, completion_tokens: 50 }, error: null, summary: 'ok' },
      { index: 1, key: 'draft', name: 'Draft', role: 'Writing', specialists: ['api_architect'], specialist_names: ['API Architect'], objective: 'Write', status: 'completed', duration_ms: 900, usage: { prompt_tokens: 300, completion_tokens: 400 }, error: null, summary: 'ok' },
      { index: 2, key: 'review', name: 'Review', role: 'Quality', specialists: ['security_auditor'], specialist_names: ['Security Auditor'], objective: 'Review', status: 'completed', duration_ms: 300, usage: { prompt_tokens: 150, completion_tokens: 60 }, error: null, summary: 'ok' },
    ],
    warnings: [],
    usage: { prompt_tokens: 550, completion_tokens: 510 },
    review: { verdict: 'ok', issues: [] },
    brief: {},
    revised: false,
    model: 'acme/model-1',
    provider: 'openrouter',
    task: 'generate_document',
    section: null,
    template: 'standard',
    created_at: '2026-12-19T10:05:00Z',
    evidence_paths: ['README.md', 'main.py'],
    evidence_redactions: 1,
    ...overrides,
  };
}

export function historyItem(overrides: Partial<HistoryItem> = {}): HistoryItem {
  return {
    id: 'g1',
    project_id: 'p1',
    project_name: 'sample-python-api',
    document_id: 'd1',
    doc_type: 'readme',
    doc_type_label: 'README',
    template: 'standard',
    template_name: 'Standard README',
    provider: 'openrouter',
    model: 'acme/model-1',
    status: 'completed',
    task: 'generate_document',
    error: null,
    created_at: '2026-12-19T10:05:00Z',
    content_length: 420,
    content_preview: '# sample-python-api intro',
    tokens: { prompt: 550, completion: 510 },
    verification_summary: { verified: 1, partially_verified: 1, unverified: 1, contradicted: 0 },
    analysis_meta: {},
    specialists: ['api_architect'],
    stages: [{ key: 'brief', name: 'Brief', status: 'completed', duration_ms: 500, error: null }],
    ...overrides,
  };
}
