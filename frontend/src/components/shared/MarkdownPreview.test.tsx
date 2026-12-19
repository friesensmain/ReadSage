import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MarkdownPreview } from '@/components/shared/MarkdownPreview';

describe('MarkdownPreview', () => {
  it('renders GFM tables, code blocks and safe links', () => {
    const markdown = [
      '# Title',
      '',
      '| A | B |',
      '| - | - |',
      '| 1 | 2 |',
      '',
      '```ts',
      'const x = 1;',
      '```',
      '',
      '[docs](https://example.com/docs)',
    ].join('\n');
    const { container } = render(<MarkdownPreview markdown={markdown} />);
    expect(screen.getByRole('heading', { name: 'Title' })).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('const x = 1;')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'docs' });
    expect(link).toHaveAttribute('href', 'https://example.com/docs');
    expect(link).toHaveAttribute('rel', 'noreferrer noopener nofollow');
    expect(link).toHaveAttribute('target', '_blank');
    expect(container.querySelector('script')).toBeNull();
  });

  it('sanitises scripts, event handlers and javascript: URLs', () => {
    const markdown = [
      '<script>window.__pwned = true</script>',
      '',
      '<img src="x" onerror="alert(1)" />',
      '',
      '[click](javascript:alert(1))',
      '',
      '<iframe src="https://evil.example"></iframe>',
    ].join('\n');
    const { container } = render(<MarkdownPreview markdown={markdown} />);
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.innerHTML).not.toContain('onerror');
    expect(container.innerHTML).not.toContain('javascript:');
    expect((window as unknown as { __pwned?: boolean }).__pwned).toBeUndefined();
  });

  it('shows an empty state when there is no markdown', () => {
    render(<MarkdownPreview markdown="   " emptyText="Nothing here yet." />);
    expect(screen.getByText('Nothing here yet.')).toBeInTheDocument();
  });
});
