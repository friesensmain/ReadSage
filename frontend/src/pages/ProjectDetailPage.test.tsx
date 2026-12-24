import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { ProjectDetailPage } from '@/pages/ProjectDetailPage';
import { jsonResponse, mockFetch, renderWithProviders } from '@/test/utils';
import { projectDetail, projectSummary } from '@/test/fixtures';

function analysisWithLanguages(count: number) {
  return {
    repo: { name: 'demo', source_url: null, description: null, total_bytes: 1000, has_git: false },
    languages: Array.from({ length: count }, (_, index) => ({
      name: `Language${index + 1}`,
      files: 1,
      bytes: 100,
      percentage: 10,
      color: '#123456',
    })),
    frameworks: ['FastAPI'],
    package_managers: [],
    build_tools: [],
    primary_language: 'Language1',
    license: null,
    tests: { frameworks: [], file_count: 0 },
    ci: { providers: [], commands: [] },
    scripts: {},
    tree_preview: [],
    docker: { has_docker: false, dockerfiles: [], compose_files: [] },
    api: { detected: false, routes: [] },
    entry_points: [],
    secrets: { redacted_count: 0, files_with_secrets: [] },
    prompt_injection_flags: [],
    env: { examples: [], variables: [] },
    docs: { files: [], readme: null },
  };
}

describe('ProjectDetailPage', () => {
  it('renders every detected language and surfaces detailed partial-import warnings', async () => {
    const project = projectDetail({
      ...projectSummary({
        languages: Array.from({ length: 11 }, (_, index) => ({
          name: `Language${index + 1}`,
          files: 1,
          bytes: 100,
          percentage: 10,
          color: '#123456',
        })),
        import_stats: {
          files: 3,
          skipped: 4,
          partial: true,
          truncated: true,
          failure_count: 2,
          failures: ['src/a.py: request timed out', 'src/b.py: request timed out'],
          import_method: 'blobs',
          fallback_reason: 'zipball too large',
        },
      }),
      analysis: analysisWithLanguages(11) as never,
    });
    mockFetch([['/api/projects/p1', () => jsonResponse({ project })]]);
    renderWithProviders(
      <Routes>
        <Route path="/projects/:projectId" element={<ProjectDetailPage />} />
      </Routes>,
      { route: '/projects/p1' },
    );

    expect((await screen.findAllByText('Language1')).length).toBeGreaterThan(0);
    for (let index = 1; index <= 11; index += 1) {
      expect(screen.getAllByText(`Language${index}`).length).toBeGreaterThan(0);
    }

    expect(screen.getByText('Import completed with issues')).toBeInTheDocument();
    expect(screen.getByText('2 file(s) could not be downloaded from GitHub.')).toBeInTheDocument();
    expect(
      screen.getByText('The repository file listing was truncated; some files were not imported.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Archive download failed (zipball too large); files were fetched individually instead.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('4 excluded or binary file(s) were skipped.')).toBeInTheDocument();
    expect(screen.getByText('src/a.py: request timed out')).toBeInTheDocument();
    expect(screen.getByText('src/b.py: request timed out')).toBeInTheDocument();
  });
});
