import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HistoryPage } from '@/pages/HistoryPage';
import { errorResponse, jsonResponse, mockFetch, renderWithProviders } from '@/test/utils';
import { docTypesEnvelope, historyItem, projectSummary, skillPlan } from '@/test/fixtures';

const detail = {
  ...historyItem(),
  content: '# Generated content\n\nBody paragraph from history.',
  verification: {
    summary: { verified: 1, partially_verified: 0, unverified: 0, contradicted: 0, total: 1 },
    claims: [{ id: 'c1', type: 'command', claim: 'pip install -r requirements.txt', status: 'verified', evidence: 'requirements.txt exists', section: 'Installation', line: 5 }],
  },
  skill_plan: skillPlan(),
};

const restoredDocument = {
  id: 'd1',
  project_id: 'p1',
  doc_type: 'readme',
  filename: 'README.md',
  title: 'README',
  template: 'standard',
  version: 2,
  content_length: 420,
  created_at: '2026-12-19T10:05:00Z',
  updated_at: '2026-12-19T10:06:00Z',
  last_generation_id: 'g1',
  verification_summary: { verified: 1 },
  source: 'generated',
};

describe('HistoryPage', () => {
  it('lists generations, opens a detail preview and restores it to a new document version', async () => {
    const { calls } = mockFetch([
      ['/api/projects', () => jsonResponse({ projects: [projectSummary()] })],
      ['/api/doc-types', () => jsonResponse(docTypesEnvelope())],
      ['/api/history/g1/restore', () => jsonResponse({ document_id: 'd1', document: restoredDocument, project_id: 'p1' })],
      ['/api/history/g1', () => jsonResponse({ generation: detail })],
      ['/api/history', () => jsonResponse({ items: [historyItem()], total: 1, limit: 20, offset: 0 })],
    ]);
    const user = userEvent.setup();
    renderWithProviders(<HistoryPage />, { route: '/history' });

    expect((await screen.findAllByText('sample-python-api')).length).toBeGreaterThan(0);
    expect(screen.getByText('acme/model-1')).toBeInTheDocument();
    expect(screen.getByText('1 generation')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'View generation' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByRole('heading', { name: 'Generated content' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('tab', { name: 'Claims' }));
    expect(await within(dialog).findByText('pip install -r requirements.txt')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('tab', { name: 'Stages & plan' }));
    expect(await within(dialog).findByText('500 ms')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Restore' }));
    await waitFor(() => {
      expect(calls.some((call) => call.url === '/api/history/g1/restore' && call.init.method === 'POST')).toBe(true);
    });
    expect(await screen.findByText('Document restored')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open restored document in Studio/ })).toHaveAttribute('href', '/studio?project=p1&document=d1');
    expect(screen.getByText('Restored README.md')).toBeInTheDocument();
  });

  it('shows an error state with retry when history cannot be loaded', async () => {
    mockFetch([
      ['/api/projects', () => jsonResponse({ projects: [] })],
      ['/api/doc-types', () => jsonResponse(docTypesEnvelope())],
      ['/api/history', () => errorResponse(500, 'internal_error', 'History database is offline')],
    ]);
    renderWithProviders(<HistoryPage />, { route: '/history' });
    expect(await screen.findByText('History database is offline')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('offers an empty state when no generations exist', async () => {
    mockFetch([
      ['/api/projects', () => jsonResponse({ projects: [] })],
      ['/api/doc-types', () => jsonResponse(docTypesEnvelope())],
      ['/api/history', () => jsonResponse({ items: [], total: 0, limit: 20, offset: 0 })],
    ]);
    renderWithProviders(<HistoryPage />, { route: '/history' });
    expect(await screen.findByText('No generations recorded')).toBeInTheDocument();
  });
});
