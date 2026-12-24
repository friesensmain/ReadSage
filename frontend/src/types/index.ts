import type { LanguageCode } from '@/i18n/languages';

export type DocLanguage = LanguageCode;

export interface LanguageOption {
  code: DocLanguage;
  name: string;
  native_name: string;
}

export type ProviderKey = 'openrouter' | 'deepseek' | 'openai' | 'gemini' | 'anthropic';

export type DocType =
  | 'readme'
  | 'contributing'
  | 'changelog'
  | 'security'
  | 'code_of_conduct'
  | 'api'
  | 'installation';

export type VerificationStatus = 'verified' | 'partially_verified' | 'unverified' | 'contradicted';

export interface HealthInfo {
  status: string;
  name: string;
  version: string;
  host: string;
  port: number;
  credential_backend: string;
  uses_os_credential_store: boolean;
  ai_configured: boolean;
  default_provider: string | null;
  default_model: string | null;
  github_connected: boolean;
}

export interface ProviderModel {
  id: string;
  name: string;
  context_length: number | null;
  description: string | null;
  pricing: Record<string, unknown> | null;
}

export interface ProviderState {
  key: ProviderKey;
  label: string;
  docs_url: string;
  supports_streaming: boolean;
  supports_model_discovery: boolean;
  supports_json_mode: boolean;
  requires_api_key: boolean;
  default_base_url: string;
  configured: boolean;
  has_api_key: boolean;
  api_key_masked: string | null;
  default_model: string | null;
  is_default: boolean;
  settings: Record<string, unknown>;
  last_test_status: string | null;
  last_test_message: string | null;
  last_tested_at: string | null;
}

export interface LanguageStat {
  name: string;
  files: number;
  bytes: number;
  percentage: number;
  color: string;
}

export interface RouteInfo {
  method: string;
  path: string;
  file: string;
  framework: string;
}

export interface RepoAnalysis {
  repo: {
    name: string | null;
    description: string | null;
    file_count: number;
    total_bytes: number;
    top_level_dirs: string[];
    top_level_entries: string[];
    has_git: boolean;
  };
  languages: LanguageStat[];
  primary_language: string | null;
  framework_names: string[];
  frameworks: { name: string; category: string; evidence: string }[];
  package_handlers?: never;
  package_managers: string[];
  build_tools: string[];
  manifests: Record<string, any>[];
  dependency_names: string[];
  scripts: Record<string, any>;
  entry_points: string[];
  config_files: string[];
  docker: {
    dockerfiles: string[];
    compose_files: string[];
    services: string[];
    exposed_ports: string[];
    base_images?: string[];
    has_docker: boolean;
  };
  ci: { providers: string[]; workflows: string[]; commands: string[] };
  tests: { frameworks: string[]; directories: string[]; file_count: number; sample_files: string[] };
  env: {
    examples: string[];
    variables: { name: string; source: string; required: boolean; has_example_value: boolean }[];
    referenced_in_code: string[];
    undocumented_in_examples: string[];
  };
  license: { file: string; spdx: string; name: string } | null;
  docs: {
    readme: {
      path: string;
      bytes: number;
      line_count: number;
      headings: { level: number; text: string }[];
      title: string | null;
      excerpt: string;
    } | null;
    files: { path: string; kind: string }[];
  };
  api: {
    detected: boolean;
    specs: string[];
    spec_info: { path: string; title?: string; version?: string; path_count?: number }[];
    routes: RouteInfo[];
  };
  contribution: { files: string[]; has_contributing: boolean };
  security: { files: string[]; has_security_policy: boolean; has_dependabot?: boolean };
  changelog: { files: string[]; has_changelog: boolean };
  deployment: { files: string[] };
  secrets: { redacted_count: number; files_with_secrets: string[] };
  prompt_injection_flags: { path: string; pattern: string }[];
  tree_preview: string[];
}

export interface ImportStats {
  files?: number;
  bytes?: number;
  skipped?: number;
  truncated?: boolean;
  failures?: string[];
  failure_count?: number;
  partial?: boolean;
  import_method?: string | null;
  fallback_reason?: string | null;
}

export interface ProjectSummary {
  id: string;
  name: string;
  description: string | null;
  source_type: 'github' | 'zip' | 'folder' | 'files';
  source_url: string | null;
  source_branch: string | null;
  default_provider: string | null;
  default_model: string | null;
  created_at: string | null;
  updated_at: string | null;
  last_analyzed_at: string | null;
  file_count: number;
  document_count: number;
  generation_count: number;
  primary_language: string | null;
  languages: LanguageStat[];
  frameworks: string[];
  license: string | null;
  has_readme: boolean;
  analysis_summary: string | null;
  latest_audit_score: number | null;
  latest_audit_at: string | null;
  import_stats: ImportStats | null;
}

export interface DocumentSummary {
  id: string;
  project_id: string;
  doc_type: DocType;
  filename: string;
  title: string;
  template: string | null;
  version: number;
  content_length: number;
  created_at: string | null;
  updated_at: string | null;
  last_generation_id: string | null;
  verification_summary: Partial<Record<VerificationStatus, number>> & { total?: number };
  source: string | null;
}

export interface DocumentVersion {
  id: number;
  version: number;
  label: string;
  source: string;
  created_at: string | null;
  content_length: number;
  content?: string;
}

export interface DocumentDetail extends DocumentSummary {
  content: string;
  versions: DocumentVersion[];
}

export interface AuditSummary {
  id: string;
  project_id: string;
  document_id: string | null;
  score: number;
  summary: { errors: number; warnings: number; recommendations: number; total: number } | null;
  doc_type: string | null;
  template: string | null;
  document_filename: string | null;
  created_at: string | null;
}

export interface ProjectDetail extends ProjectSummary {
  analysis: RepoAnalysis | null;
  analysis_history: { id: number; created_at: string | null; summary: string | null }[];
  documents: DocumentSummary[];
  recent_audits: AuditSummary[];
  github: { owner: string; repo: string } | null;
}

export interface TreeNode {
  name: string;
  path: string;
  type: 'dir' | 'file';
  children?: TreeNode[];
  size?: number;
  language?: string | null;
  is_binary?: boolean;
}

export interface FlatFile {
  path: string;
  size: number;
  language: string | null;
  is_binary: boolean;
}

export interface Specialist {
  id: string;
  name: string;
  mission: string;
  stage: string;
  reason: string;
}

export interface SkillStage {
  index: number;
  key: string;
  name: string;
  role: string;
  specialists: string[];
  specialist_names: string[];
  objective: string;
  instructions: string[];
  evidence_refs: string[];
  output: 'json' | 'markdown';
  status?: string;
  duration_ms?: number | null;
  error?: string | null;
}

export interface SkillPlan {
  doc_type: DocType;
  doc_type_label: string;
  template: string | null;
  template_name: string;
  task: string;
  section: string | null;
  language?: DocLanguage;
  language_name?: string;
  language_native_name?: string;
  existing_document_supplied: boolean;
  provider: string | null;
  model: string | null;
  execution_model: {
    type: string;
    stage_count: number;
    description: string;
    stages: string[];
  };
  selected_specialists: Specialist[];
  stages: SkillStage[];
  constraints: string[];
  context: Record<string, any>;
  evidence_refs: string[];
  excluded_by_user?: string[];
  generated_at: string;
}

export interface Claim {
  id: string;
  type: string;
  claim: string;
  status: VerificationStatus;
  evidence: string;
  section: string;
  line: number;
}

export interface VerificationResult {
  summary: Record<VerificationStatus | 'total', number>;
  claims: Claim[];
  verified_at?: string;
  method?: string;
  note?: string;
}

export interface AuditFinding {
  id: string;
  category: string;
  severity: 'error' | 'warning' | 'info';
  classification: 'verified_error' | 'potential_issue' | 'recommendation';
  title: string;
  description: string;
  evidence: string;
  suggestion: string;
  location: string;
}

export interface AuditCategory {
  id: string;
  name: string;
  score: number;
  applicable: boolean;
  weight: number;
  finding_count: number;
  errors: number;
  warnings: number;
  recommendations: number;
  summary: string;
}

export interface AuditResult {
  score: number;
  categories: AuditCategory[];
  findings: AuditFinding[];
  verification: VerificationResult;
  doc_type: string;
  template: string | null;
  document_filename: string | null;
  summary: { errors: number; warnings: number; recommendations: number; total: number };
  disclaimer: string;
  audited_at: string;
}

export interface ExecutedStage {
  index: number;
  key: string;
  name: string;
  role: string;
  specialists: string[];
  specialist_names: string[];
  objective: string;
  status: 'running' | 'completed' | 'failed' | 'skipped';
  duration_ms: number | null;
  usage: { prompt_tokens: number; completion_tokens: number };
  error: string | null;
  summary: string | null;
}

export interface GenerationResult {
  generation_id: string;
  document_id: string;
  document_version: number;
  filename: string;
  content: string;
  generated_markdown: string;
  verification: VerificationResult;
  skill_plan: SkillPlan;
  stages: ExecutedStage[];
  warnings: string[];
  usage: { prompt_tokens: number; completion_tokens: number };
  review: { verdict?: string; issues?: any[] } | null;
  brief: Record<string, any> | null;
  revised: boolean;
  model: string;
  provider: string;
  task: string;
  section: string | null;
  template: string | null;
  language?: DocLanguage;
  language_name?: string;
  created_at: string;
  evidence_paths: string[];
  evidence_redactions: number;
}

export interface TransmissionPreview {
  provider: string;
  provider_label: string;
  model: string;
  doc_type: string;
  template: string | null;
  template_name: string;
  language?: DocLanguage;
  language_name?: string;
  notice: string;
  files: {
    path: string;
    chars: number;
    truncated: boolean;
    redactions: number;
    injection_lines_removed: number;
    had_secret_findings: boolean;
  }[];
  total_chars: number;
  redactions: number;
  excluded_by_user: string[];
  stages: { key: string; name: string; specialists: string[]; output: string }[];
  specialists: string[];
}

export interface HistoryItem {
  id: string;
  project_id: string;
  project_name: string | null;
  document_id: string | null;
  doc_type: DocType;
  doc_type_label: string;
  template: string | null;
  template_name: string | null;
  provider: string;
  model: string;
  status: 'completed' | 'failed' | 'streaming';
  task: string | null;
  error: string | null;
  created_at: string | null;
  content_length: number;
  content_preview: string;
  tokens: { prompt: number | null; completion: number | null };
  verification_summary: Record<string, number> | null;
  analysis_meta: Record<string, any>;
  specialists: string[];
  stages: { key: string; name: string; status: string; duration_ms: number | null; error: string | null }[];
  content?: string;
  verification?: VerificationResult;
  skill_plan?: SkillPlan;
}

export interface TemplateInfo {
  id: string;
  name: string;
  tagline: string;
  best_for: string[];
  structure: string[];
  optional_sections: string[];
  excluded_sections: string[];
  badge_placement: string;
  toc: string;
  examples: string;
  conventions: string[];
  preview_markdown?: string;
}

export interface DocTypeInfo {
  id: DocType;
  filename: string;
  title: string;
  label: string;
  description: string;
  icon: string;
  sections: string[];
  focus: string;
  requires_ai: boolean;
}

export interface AppSettings {
  preferences: {
    excluded_paths: string[];
    ai_max_files: number | null;
    ai_max_file_chars: number | null;
    default_template: string;
    default_doc_language: DocLanguage;
  };
  languages?: LanguageOption[];
  templates: { id: string; name: string }[];
  doc_types: { id: string; label: string }[];
  limits: Record<string, number>;
  runtime: {
    host: string;
    port: number;
    data_dir: string;
    credential_backend: string;
    uses_os_credential_store: boolean;
    version: string;
  };
  privacy: Record<string, any>;
}

export interface GithubStatus {
  connected: boolean;
  account: {
    login: string;
    auth_type: string;
    scopes: string | null;
    avatar_url: string | null;
    connected_at: string | null;
  } | null;
  device_flow_enabled: boolean;
  setup_hint: string;
  required_scopes: string[];
  device_flow_docs: string;
}

export interface GithubRepo {
  full_name: string;
  name: string;
  owner: string;
  description: string | null;
  private: boolean;
  default_branch: string;
  language: string | null;
  stars: number | null;
  updated_at: string | null;
  html_url: string | null;
  size_kb: number | null;
}

export interface PushPreview {
  owner: string;
  repo: string;
  branch: string;
  filename: string;
  remote_exists: boolean;
  remote_sha: string | null;
  remote_html_url: string | null;
  remote_content: string | null;
  local_content: string;
  diff: string;
  status: 'create' | 'update' | 'unchanged';
  additions: number;
  deletions: number;
  confirm_required: string;
}
