import { describe, expect, it } from 'vitest';
import {
  applyTemplateOrder,
  buildMarkdown,
  canonicalSectionId,
  computeLineDiff,
  diffStats,
  extractSection,
  insertSectionAt,
  parseMarkdown,
  removeSection,
  reorderSections,
  replaceSectionInMarkdown,
  slugify,
} from '@/lib/markdown';

const SAMPLE = `# Demo

Intro paragraph.

## Installation

\`\`\`bash
## Not a heading inside a fence
npm install
\`\`\`

## Usage

Run it.

## License

MIT
`;

describe('markdown helpers', () => {
  it('parses H2 sections while ignoring headings inside code fences', () => {
    const parsed = parseMarkdown(SAMPLE);
    expect(parsed.header).toBe('# Demo\n\nIntro paragraph.');
    expect(parsed.sections.map((s) => s.title)).toEqual(['Installation', 'Usage', 'License']);
    expect(parsed.sections[0].body).toContain('## Not a heading inside a fence');
    expect(parsed.sections[0].id).toBe('installation');
  });

  it('builds stable unique ids for repeated headings', () => {
    const parsed = parseMarkdown('## Notes\n\nA\n\n## Notes\n\nB\n');
    expect(parsed.sections.map((s) => s.id)).toEqual(['notes', 'notes-2']);
  });

  it('extracts and replaces a section without touching others', () => {
    const usage = extractSection(SAMPLE, 'Usage');
    expect(usage).toBe('## Usage\n\nRun it.');
    const replaced = replaceSectionInMarkdown(SAMPLE, 'Usage', '## Usage\n\nRun it better.');
    expect(replaced).toContain('## Usage\n\nRun it better.');
    expect(replaced).toContain('## Installation');
    expect(replaced).not.toContain('Run it.');
  });

  it('round-trips buildMarkdown(parseMarkdown(x)) for a clean document', () => {
    const clean = '# Demo\n\nIntro.\n\n## A\n\nAlpha\n\n## B\n\nBeta\n';
    const parsed = parseMarkdown(clean);
    expect(buildMarkdown(parsed.header, parsed.sections)).toBe(clean);
  });

  it('reorders sections by id and keeps sections omitted from the order', () => {
    const reordered = reorderSections(SAMPLE, ['license', 'installation']);
    const parsed = parseMarkdown(reordered);
    expect(parsed.sections.map((s) => s.title)).toEqual(['License', 'Installation', 'Usage']);
    expect(parsed.sections[1].body).toContain('npm install');
  });

  it('removes a section', () => {
    const parsed = parseMarkdown(removeSection(SAMPLE, 'usage'));
    expect(parsed.sections.map((s) => s.title)).toEqual(['Installation', 'License']);
  });

  it('inserts a section at a position and replaces an existing one', () => {
    const inserted = parseMarkdown(insertSectionAt('# T\n\n## A\n\nA\n\n## C\n\nC\n', 'B', 'Bee', 1));
    expect(inserted.sections.map((s) => s.title)).toEqual(['A', 'B', 'C']);
    const replaced = parseMarkdown(insertSectionAt('# T\n\n## A\n\nA\n', 'A', 'New A'));
    expect(replaced.sections).toHaveLength(1);
    expect(replaced.sections[0].body).toBe('New A');
  });

  it('maps template section ids to canonical ids and orders known sections first', () => {
    expect(canonicalSectionId('API Reference')).toBe('api');
    expect(canonicalSectionId('Environment Variables')).toBe('env_vars');
    expect(canonicalSectionId('Prerequisites')).toBe('requirements');
    expect(slugify('Hello, World!')).toBe('hello-world');

    const ordered = applyTemplateOrder(SAMPLE, ['license', 'usage']);
    expect(parseMarkdown(ordered).sections.map((s) => s.title)).toEqual(['License', 'Usage', 'Installation']);
  });

  it('computes a line diff with additions and deletions', () => {
    const ops = computeLineDiff('a\nb\nc\n', 'a\nB\nc\nd\n');
    const stats = diffStats(ops);
    expect(stats.additions).toBe(2);
    expect(stats.deletions).toBe(1);
    expect(ops.map((o) => `${o.type}:${o.text}`)).toEqual(['same:a', 'del:b', 'add:B', 'same:c', 'add:d', 'same:']);
  });
});
