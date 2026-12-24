import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProjectsPage } from '@/pages/ProjectsPage';
import { errorResponse, jsonResponse, mockFetch, renderWithProviders, requestBody } from '@/test/utils';
import { projectDetail, projectSummary } from '@/test/fixtures';

describe('ProjectsPage import flow', () => {
  it('flags projects whose import finished with missing files', async () => {
    mockFetch([
      [
        '/api/projects',
        () =>
          jsonResponse({
            projects: [
              projectSummary({
                import_stats: { partial: true, failure_count: 2, truncated: false, failures: ['a', 'b'] },
              }),
            ],
          }),
      ],
    ]);
    renderWithProviders(<ProjectsPage />, { route: '/projects' });

    expect(await screen.findByText('sample-python-api')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Some files could not be imported' })).toBeInTheDocument();
  });

  it('opens the import dialog from ?import=1 and keeps importing disabled until a source is chosen', async () => {
    mockFetch([['/api/projects', () => jsonResponse({ projects: [] })]]);
    renderWithProviders(<ProjectsPage />, { route: '/projects?import=1' });

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Import a repository')).toBeInTheDocument();
    expect(within(dialog).getByRole('tab', { name: /ZIP/ })).toBeInTheDocument();
    expect(within(dialog).getByRole('tab', { name: /Folder/ })).toBeInTheDocument();
    expect(within(dialog).getByRole('tab', { name: /Files/ })).toBeInTheDocument();
    expect(within(dialog).getByRole('tab', { name: /GitHub/ })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Import project' })).toBeDisabled();
  });

  it('validates and imports a GitHub repository through the real API client', async () => {
    const imported = projectDetail({ id: 'p2', name: 'imported-repo' });
    const { calls } = mockFetch([
      [
        '/api/projects/github',
        (_url, init) => {
          if (init.method === 'POST') return jsonResponse({ project: imported });
          return undefined;
        },
      ],
      ['/api/projects', () => jsonResponse({ projects: [] })],
      ['/api/catalog/stats', () => jsonResponse({ projects: 1, documents: 0, generations: 0, templates: 12, doc_types: 7 })],
    ]);
    const user = userEvent.setup();
    renderWithProviders(<ProjectsPage />, { route: '/projects?import=1' });

    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('tab', { name: /GitHub/ }));
    const importButton = within(dialog).getByRole('button', { name: 'Import project' });
    expect(importButton).toBeDisabled();

    await user.type(within(dialog).getByLabelText('Repository URL'), 'https://github.com/acme/demo');
    await user.type(within(dialog).getByLabelText(/Branch/), 'develop');
    expect(importButton).toBeEnabled();
    await user.click(importButton);

    await waitFor(() => {
      const post = calls.find((call) => call.url === '/api/projects/github' && call.init.method === 'POST');
      expect(post).toBeTruthy();
      expect(requestBody(post!)).toEqual({ url: 'https://github.com/acme/demo', branch: 'develop' });
    });
    expect(await screen.findByText('Project imported')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText(/12 files indexed/)).toBeInTheDocument();
  });

  it('keeps the dialog open and reports backend import errors', async () => {
    mockFetch([
      ['/api/projects/github', () => errorResponse(422, 'validation_error', 'Only public GitHub repository URLs are supported.')],
      ['/api/projects', () => jsonResponse({ projects: [] })],
    ]);
    const user = userEvent.setup();
    renderWithProviders(<ProjectsPage />, { route: '/projects?import=1' });

    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('tab', { name: /GitHub/ }));
    await user.type(within(dialog).getByLabelText('Repository URL'), 'https://gitlab.com/acme/demo');
    await user.click(within(dialog).getByRole('button', { name: 'Import project' }));

    expect((await screen.findAllByText('Import failed')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Only public GitHub repository URLs are supported.').length).toBeGreaterThan(0);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('lists imported projects with source, language and audit score', async () => {
    mockFetch([
      [
        '/api/projects',
        () =>
          jsonResponse({
            projects: [
              {
                ...projectDetail({ latest_audit_score: 88, latest_audit_at: '2026-12-19T11:00:00Z' }),
              },
            ],
          }),
      ],
    ]);
    renderWithProviders(<ProjectsPage />, { route: '/projects' });

    expect(await screen.findByText('sample-python-api')).toBeInTheDocument();
    expect(screen.getByText('ZIP archive')).toBeInTheDocument();
    expect(screen.getByText('Python')).toBeInTheDocument();
    expect(screen.getByText('88 / 100')).toBeInTheDocument();
  });
});
