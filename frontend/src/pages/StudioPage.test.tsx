import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StudioPage } from '@/pages/StudioPage';
import { errorResponse, jsonResponse, mockFetch, renderWithProviders } from '@/test/utils';
import {
  docTypesEnvelope,
  generationResult,
  healthEnvelope,
  previewEnvelope,
  projectDetail,
  projectSummary,
  providersEnvelope,
  settingsEnvelope,
  skillPlan,
  templatesEnvelope,
} from '@/test/fixtures';

// Monaco needs browser layout APIs that jsdom does not implement; substitute a
// plain textarea so the Studio's data flow is what gets exercised.
vi.mock('@monaco-editor/react', () => ({
  default: function MockEditor(props: { value?: string; onChange?: (value: string) => void; options?: { ariaLabel?: string } }) {
    return (
      <textarea
        aria-label={props.options?.ariaLabel ?? 'mock editor'}
        value={props.value ?? ''}
        onChange={(event) => props.onChange?.(event.target.value)}
      />
    );
  },
}));

const baseHandlers = (): Parameters<typeof mockFetch>[0] => [
  ['/api/health', () => jsonResponse(healthEnvelope())],
  ['/api/providers', () => jsonResponse(providersEnvelope())],
  ['/api/doc-types', () => jsonResponse(docTypesEnvelope())],
  ['/api/templates', () => jsonResponse(templatesEnvelope())],
  ['/api/settings', () => jsonResponse(settingsEnvelope())],
  ['/api/projects', () => jsonResponse({ projects: [projectSummary()] })],
  ['/api/projects/p1/documents', () => jsonResponse({ documents: [] })],
  ['/api/projects/p1', () => jsonResponse({ project: projectDetail() })],
  ['/api/projects/p1/generate/preview', () => jsonResponse(previewEnvelope())],
  ['/api/projects/p1/skills/plan', () => jsonResponse({ plan: skillPlan() })],
  ['/api/catalog/stats', () => jsonResponse({ projects: 1, documents: 0, generations: 1, templates: 2, doc_types: 7 })],
  ['/api/history', () => jsonResponse({ items: [], total: 0, limit: 20, offset: 0 })],
];

function streamingResponse(content: string, result = generationResult()): Response {
  const events = [
    { type: 'start', doc_type: 'readme' },
    { type: 'stage_start', stage: 'brief', index: 0, total: 3, name: 'Brief', specialists: ['api_architect'], objective: 'Plan' },
    { type: 'stage_complete', stage: 'brief', status: 'completed', duration_ms: 500 },
    { type: 'stage_start', stage: 'draft', index: 1, total: 3, name: 'Draft', specialists: ['api_architect'], objective: 'Write' },
    { type: 'delta', stage: 'draft', text: content.slice(0, 10) },
    { type: 'delta', stage: 'draft', text: content.slice(10) },
    { type: 'stage_complete', stage: 'draft', status: 'completed', duration_ms: 900 },
    { type: 'complete', content },
    { type: 'result', result },
  ];
  const encoder = new TextEncoder();
  const payload = events.map((event) => `data: ${JSON.stringify(event)}\n\n`);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of payload) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

describe('StudioPage', () => {
  it('previews exactly what will be sent, requires confirmation, streams the pipeline and shows the result', async () => {
    const content = '# sample-python-api\n\n## Installation\n\n```bash\npip install -r requirements.txt\n```\n';
    const { calls } = mockFetch([
      ['/api/projects/p1/generate/stream', () => streamingResponse(content)],
      ...baseHandlers(),
    ]);
    const user = userEvent.setup();
    renderWithProviders(<StudioPage />, { route: '/studio' });

    const generateButton = await screen.findByRole('button', { name: 'Generate' });
    await waitFor(() => expect(generateButton).toBeEnabled());
    await user.click(generateButton);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Confirm evidence transmission')).toBeInTheDocument();
    expect(within(dialog).getAllByText('OpenRouter').length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText('acme/model-1').length).toBeGreaterThan(0);
    expect(within(dialog).getByText('README.md')).toBeInTheDocument();
    expect(within(dialog).getByText('main.py')).toBeInTheDocument();
    expect(within(dialog).getByText('Excluded by your settings')).toBeInTheDocument();
    expect(within(dialog).getByText('vendor')).toBeInTheDocument();

    const sendButton = within(dialog).getByRole('button', { name: /Send evidence & generate/ });
    expect(sendButton).toBeDisabled();
    // Nothing has been streamed before the explicit confirmation.
    expect(calls.some((call) => call.url === '/api/projects/p1/generate/stream')).toBe(false);

    await user.click(within(dialog).getByRole('checkbox'));
    expect(sendButton).toBeEnabled();
    await user.click(sendButton);

    const previewCall = calls.find((call) => call.url === '/api/projects/p1/generate/preview');
    expect(previewCall).toBeTruthy();
    expect(JSON.parse(String(previewCall!.init.body))).toMatchObject({ doc_type: 'readme', template: 'standard' });

    expect(await screen.findByText('Executed pipeline', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(await screen.findByText('Document generated')).toBeInTheDocument();
    expect(calls.some((call) => call.url === '/api/projects/p1/generate/stream' && call.init.method === 'POST')).toBe(true);
    const finalContent = generationResult().content;
    await waitFor(() => {
      const editor = screen.getByLabelText('Document Markdown editor') as HTMLTextAreaElement;
      expect(editor.value).toBe(finalContent);
    });

    // Preview dialog closes after generation starts and the status card reports saved state.
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('Saved')).toBeInTheDocument();
  });

  it('surfaces a missing-provider error without sending any evidence', async () => {
    const { calls } = mockFetch([
      [
        '/api/projects/p1/generate/preview',
        () => errorResponse(409, 'provider_not_configured', 'No AI provider is configured.', { action: 'configure_provider' }),
      ],
      ...baseHandlers().filter(([pattern]) => pattern !== '/api/projects/p1/generate/preview'),
    ]);
    const user = userEvent.setup();
    renderWithProviders(<StudioPage />, { route: '/studio' });

    const generateButton = await screen.findByRole('button', { name: 'Generate' });
    await waitFor(() => expect(generateButton).toBeEnabled());
    await user.click(generateButton);

    expect(await screen.findByText('Could not preview the transmission')).toBeInTheDocument();
    expect(screen.getAllByText('No AI provider is configured.').length).toBeGreaterThan(0);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls.some((call) => call.url.includes('/generate/stream'))).toBe(false);
  });

  it('builds a skill plan and shows the sequential pipeline description', async () => {
    const { calls } = mockFetch(baseHandlers());
    const user = userEvent.setup();
    renderWithProviders(<StudioPage />, { route: '/studio' });

    await screen.findByRole('button', { name: 'Plan' });
    await user.click(screen.getByRole('button', { name: 'Plan' }));

    expect(await screen.findByText('API Architect')).toBeInTheDocument();
    expect(screen.getByText('Security Auditor')).toBeInTheDocument();
    expect(screen.getByText('3 stages')).toBeInTheDocument();
    expect(calls.some((call) => call.url === '/api/projects/p1/skills/plan' && call.init.method === 'POST')).toBe(true);
  });

  it('clears the loaded document and selection when the active project changes', async () => {
    const p1Doc = {
      id: 'd1',
      project_id: 'p1',
      doc_type: 'readme',
      filename: 'README.md',
      title: 'README',
      template: 'standard',
      version: 1,
      content_length: 20,
      created_at: '2026-12-19T10:00:00Z',
      updated_at: '2026-12-19T10:00:00Z',
      last_generation_id: null,
      verification_summary: {},
      source: null,
    };
    const handlers: Parameters<typeof mockFetch>[0] = [
      ['/api/projects', () => jsonResponse({ projects: [projectSummary({ id: 'p1' }), projectSummary({ id: 'p2', name: 'second-project' })] })],
      ['/api/projects/p1/documents', () => jsonResponse({ documents: [p1Doc] })],
      ['/api/projects/p2/documents', () => jsonResponse({ documents: [] })],
      ['/api/documents/d1', () => jsonResponse({ document: { ...p1Doc, content: '# Old project doc\n', versions: [] } })],
      ...baseHandlers().filter(([pattern]) => !['/api/projects', '/api/projects/p1/documents'].includes(pattern as string)),
    ];
    const { calls } = mockFetch(handlers);
    const user = userEvent.setup();
    renderWithProviders(<StudioPage />, { route: '/studio' });

    const editor = (await screen.findByLabelText('Document Markdown editor')) as HTMLTextAreaElement;
    await waitFor(() => expect(editor.value).toBe('# Old project doc\n'));
    expect((screen.getByLabelText('Saved document') as HTMLSelectElement).value).toBe('d1');

    await user.selectOptions(screen.getByLabelText('Active project'), 'p2');

    await waitFor(() => {
      expect(screen.queryByLabelText('Document Markdown editor')).not.toBeInTheDocument();
    });
    expect((screen.getByLabelText('Saved document') as HTMLSelectElement).value).toBe('');
    expect(calls.some((call) => call.url === '/api/projects/p2/documents')).toBe(true);
  });
});
