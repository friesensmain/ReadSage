import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuditorPage } from '@/pages/AuditorPage';
import { jsonResponse, mockFetch, renderWithProviders } from '@/test/utils';
import { docTypesEnvelope, projectSummary, templatesEnvelope } from '@/test/fixtures';

describe('AuditorPage project switching', () => {
  it('clears document, content, audit filters and document type when switching projects', async () => {
    const doc = {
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
    mockFetch([
      ['/api/projects', () => jsonResponse({ projects: [projectSummary({ id: 'p1' }), projectSummary({ id: 'p2', name: 'second-project' })] })],
      ['/api/projects/p1/documents', () => jsonResponse({ documents: [doc] })],
      ['/api/projects/p2/documents', () => jsonResponse({ documents: [] })],
      ['/api/documents/d1', () => jsonResponse({ document: { ...doc, content: '# Old auditor doc\n', versions: [] } })],
      ['/api/doc-types', () => jsonResponse(docTypesEnvelope())],
      ['/api/templates', () => jsonResponse(templatesEnvelope())],
    ]);
    const user = userEvent.setup();
    renderWithProviders(<AuditorPage />, { route: '/auditor' });

    const docSelect = (await screen.findByLabelText('Saved document')) as HTMLSelectElement;
    await user.selectOptions(docSelect, 'd1');
    const textarea = (await screen.findByLabelText('Markdown to audit')) as HTMLTextAreaElement;
    await waitFor(() => expect(textarea.value).toBe('# Old auditor doc\n'));

    const docTypeSelect = screen.getByLabelText('Document type') as HTMLSelectElement;
    await user.selectOptions(docTypeSelect, 'security');
    expect(docTypeSelect.value).toBe('security');

    await user.selectOptions(screen.getByLabelText('Active project'), 'p2');

    await waitFor(() => {
      expect((screen.getByLabelText('Saved document') as HTMLSelectElement).value).toBe('');
    });
    expect((screen.getByLabelText('Markdown to audit') as HTMLTextAreaElement).value).toBe('');
    expect((screen.getByLabelText('Document type') as HTMLSelectElement).value).toBe('readme');
    expect(screen.queryByText('second-project')).toBeInTheDocument();
  });
});
