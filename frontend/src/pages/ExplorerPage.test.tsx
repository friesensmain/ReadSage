import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ExplorerPage } from '@/pages/ExplorerPage';
import { jsonResponse, mockFetch, renderWithProviders } from '@/test/utils';
import { projectSummary } from '@/test/fixtures';

vi.mock('@monaco-editor/react', () => ({
  default: function MockEditor(props: { value?: string; options?: { ariaLabel?: string } }) {
    return <textarea aria-label={props.options?.ariaLabel ?? 'mock editor'} value={props.value ?? ''} readOnly />;
  },
}));

describe('ExplorerPage project switching', () => {
  it('clears the selected file and search filter when the active project changes', async () => {
    const treeP1 = [{ name: 'README.md', path: 'README.md', type: 'file', size: 10 }];
    const treeP2 = [
      { name: 'README.md', path: 'README.md', type: 'file', size: 20 },
      { name: 'GUIDE.md', path: 'docs/GUIDE.md', type: 'file', size: 30 },
    ];
    mockFetch([
      ['/api/projects', () => jsonResponse({ projects: [projectSummary({ id: 'p1' }), projectSummary({ id: 'p2', name: 'second-project' })] })],
      ['/api/projects/p1/tree', () => jsonResponse({ flat: false, total: 1, tree: treeP1, truncated: false })],
      ['/api/projects/p2/tree', () => jsonResponse({ flat: false, total: 2, tree: treeP2, truncated: false })],
      ['/api/projects/p1/file', () => jsonResponse({ path: 'README.md', content: '# Old explorer file\n', size: 20, language: 'markdown' })],
      ['/api/projects/p2/file', () => jsonResponse({ path: 'README.md', content: '# New project file\n', size: 20, language: 'markdown' })],
    ]);
    const user = userEvent.setup();
    renderWithProviders(<ExplorerPage />, { route: '/explorer' });

    await user.click(await screen.findByRole('button', { name: 'README.md' }));
    const editor = (await screen.findByLabelText('Contents of README.md')) as HTMLTextAreaElement;
    await waitFor(() => expect(editor.value).toBe('# Old explorer file\n'));

    const search = screen.getByLabelText('Filter repository files') as HTMLInputElement;
    await user.type(search, 'READ');
    expect(search.value).toBe('READ');

    await user.selectOptions(screen.getByLabelText('Active project'), 'p2');

    await waitFor(() => {
      expect((screen.getByLabelText('Filter repository files') as HTMLInputElement).value).toBe('');
    });
    await waitFor(() => {
      expect(screen.queryByLabelText('Contents of README.md')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Select a file')).toBeInTheDocument();
    expect(await screen.findByText('GUIDE.md')).toBeInTheDocument();
  });
});
