import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GithubPage } from '@/pages/GithubPage';
import { jsonResponse, mockFetch, renderWithProviders, requestBody } from '@/test/utils';
import { projectSummary } from '@/test/fixtures';

function githubStatus() {
  return {
    status: {
      connected: true,
      account: {
        login: 'octocat',
        auth_type: 'pat',
        scopes: 'repo',
        avatar_url: null,
        connected_at: '2026-12-19T10:00:00Z',
      },
      device_flow_enabled: false,
      setup_hint: 'Connect with a token.',
      required_scopes: ['repo'],
      device_flow_docs: 'https://docs.github.com/device',
    },
  };
}

function repo(overrides: Record<string, unknown>) {
  return {
    description: null,
    private: false,
    default_branch: 'main',
    language: 'TypeScript',
    stars: 3,
    updated_at: '2026-12-19T10:00:00Z',
    html_url: null,
    size_kb: 12,
    ...overrides,
  };
}

const REPOS = [
  repo({ full_name: 'acme/alpha', owner: 'acme', name: 'alpha', default_branch: 'main' }),
  repo({ full_name: 'beta/bravo', owner: 'beta', name: 'bravo', default_branch: 'develop' }),
];

function documentSummary(id: string, projectId: string) {
  return {
    id,
    project_id: projectId,
    doc_type: 'readme',
    filename: 'README.md',
    title: 'README',
    template: 'standard',
    version: 2,
    content_length: 120,
    created_at: '2026-12-19T10:00:00Z',
    updated_at: '2026-12-19T10:00:00Z',
    last_generation_id: null,
    verification_summary: {},
    source: null,
  };
}

function previewFor(body: Record<string, unknown>) {
  const owner = String(body.owner ?? 'acme');
  const target = String(body.repo ?? 'alpha');
  const branch = String(body.branch ?? 'main');
  return {
    owner,
    repo: target,
    branch,
    filename: 'README.md',
    remote_exists: true,
    remote_sha: 'abcdef1234567890',
    remote_html_url: `https://github.com/${owner}/${target}/blob/${branch}/README.md`,
    remote_content: '# Old\n',
    local_content: '# New\n',
    diff: '--- a/README.md\n+++ b/README.md\n@@ -1 +1 @@\n-# Old\n+# New\n',
    status: 'update',
    additions: 1,
    deletions: 1,
    confirm_required: `Confirm commit to ${owner}/${target}@${branch}`,
  };
}

function githubPageHandlers() {
  return [
    ['/api/github/status', () => jsonResponse(githubStatus())],
    ['/api/github/repositories', () => jsonResponse({ repositories: REPOS, count: REPOS.length })],
    [/\/api\/github\/repos\/[^/]+\/[^/]+\/branches/, () => jsonResponse({ branches: [{ name: 'main', sha: 'a' }, { name: 'develop', sha: 'b' }] })],
    [
      '/api/github/push-preview',
      (_url: string, init: RequestInit) => jsonResponse(previewFor(JSON.parse(String(init.body)) as Record<string, unknown>)),
    ],
    [
      '/api/github/push',
      () =>
        jsonResponse({
          pushed: true,
          result: { commit: '1234567890abcdef', html_url: 'https://github.com/beta/bravo/commit/1234567890abcdef', path: 'README.md' },
          note: 'Pushed.',
        }),
    ],
    ['/api/projects', () => jsonResponse({ projects: [projectSummary({ id: 'p1' }), projectSummary({ id: 'p2', name: 'second-project' })] })],
    ['/api/projects/p1/documents', () => jsonResponse({ documents: [documentSummary('d1', 'p1')] })],
    ['/api/projects/p2/documents', () => jsonResponse({ documents: [documentSummary('d2', 'p2')] })],
  ] as Parameters<typeof mockFetch>[0];
}

describe('GithubPage push targets', () => {
  it('sends the selected owner, repo and branch for preview and push, and resets state on project switch', async () => {
    const { calls } = mockFetch(githubPageHandlers());
    const user = userEvent.setup();
    renderWithProviders(<GithubPage />, { route: '/github' });

    await user.click(await screen.findByRole('button', { name: /beta\/bravo/ }));
    const documentSelect = await screen.findByLabelText('Document');
    await user.selectOptions(documentSelect, 'd1');
    const branchInput = screen.getByLabelText('Branch');
    await user.clear(branchInput);
    await user.type(branchInput, 'release/1.0');

    await user.click(screen.getByRole('button', { name: /Preview diff/ }));
    await waitFor(() => {
      const previewCall = calls.find((call) => call.url === '/api/github/push-preview');
      expect(previewCall).toBeTruthy();
      expect(requestBody(previewCall!)).toMatchObject({
        project_id: 'p1',
        document_id: 'd1',
        filename: 'README.md',
        owner: 'beta',
        repo: 'bravo',
        branch: 'release/1.0',
      });
    });

    const dialog = await screen.findByText(/Confirm commit to beta\/bravo@release\/1.0/);
    const checkbox = dialog.closest('label')?.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await user.click(checkbox);
    await user.click(screen.getByRole('button', { name: /Confirm & push commit/ }));

    await waitFor(() => {
      const pushCall = calls.find((call) => call.url === '/api/github/push');
      expect(pushCall).toBeTruthy();
      expect(requestBody(pushCall!)).toMatchObject({
        project_id: 'p1',
        document_id: 'd1',
        owner: 'beta',
        repo: 'bravo',
        branch: 'release/1.0',
        expected_remote_sha: 'abcdef1234567890',
        confirm: true,
      });
    });
    expect(await screen.findByText('Commit created')).toBeInTheDocument();

    // Recreate a preview, then switch the active project: stale push state must clear.
    await user.click(await screen.findByRole('button', { name: /Preview diff/ }));
    expect(await screen.findByText(/Confirm commit to beta\/bravo@release\/1.0/)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Active project'), 'p2');

    await waitFor(() => {
      expect((screen.getByLabelText('Document') as HTMLSelectElement).value).toBe('');
    });
    await waitFor(() => {
      expect(screen.queryByText(/Confirm commit to beta\/bravo@release\/1.0/)).not.toBeInTheDocument();
    });
    expect(screen.getByText('second-project')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Open the file on GitHub/ })).not.toBeInTheDocument();
  });

  it('shows all documents of the newly selected project after switching', async () => {
    mockFetch(githubPageHandlers());
    const user = userEvent.setup();
    renderWithProviders(<GithubPage />, { route: '/github' });

    await user.click(await screen.findByRole('button', { name: /acme\/alpha/ }));
    const documentSelect = await screen.findByLabelText('Document');
    await user.selectOptions(documentSelect, 'd1');
    expect((screen.getByLabelText('Branch') as HTMLInputElement).value).toBe('main');

    await user.selectOptions(screen.getByLabelText('Active project'), 'p2');
    await waitFor(() => {
      const select = screen.getByLabelText('Document') as HTMLSelectElement;
      expect(select.value).toBe('');
      expect(within(select).getByText(/README\.md/)).toBeInTheDocument();
    });
    // Branches still belong to the selected repo and are unaffected by project switch.
    expect((screen.getByLabelText('Branch') as HTMLInputElement).value).toBe('main');
  });
});
