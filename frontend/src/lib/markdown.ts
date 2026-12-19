import { defaultSchema } from 'rehype-sanitize';
import type { Options as SanitizeOptions } from 'rehype-sanitize';

/**
 * Sanitisation schema for AI-generated and repository Markdown.
 * Based on GitHub's schema, extended with a small set of safe elements
 * (details/summary, task-list checkboxes, code language classes).
 */
export const markdownSanitizeSchema: SanitizeOptions = {
  ...defaultSchema,
  tagNames: [
    ...(defaultSchema.tagNames ?? []),
    'details',
    'summary',
    'kbd',
    'sup',
    'sub',
    'input',
    'picture',
    'source',
  ],
  attributes: {
    ...defaultSchema.attributes,
    code: [...(defaultSchema.attributes?.code ?? []), ['className', /^language-[\w+-]+$/]],
    span: [...(defaultSchema.attributes?.span ?? []), ['className', /^(hljs|token|kbd)/]],
    input: [['type', 'checkbox'], 'checked', 'disabled'],
    a: [...(defaultSchema.attributes?.a ?? []), 'rel'],
    img: [...(defaultSchema.attributes?.img ?? []), 'loading', 'width', 'height'],
    details: ['open'],
    th: [...(defaultSchema.attributes?.th ?? []), 'align'],
    td: [...(defaultSchema.attributes?.td ?? []), 'align'],
  },
  protocols: {
    ...defaultSchema.protocols,
    href: ['http', 'https', 'mailto', 'tel'],
    src: ['http', 'https', 'data'],
  },
};

export interface ParsedSection {
  /** Stable identifier used by the outline, reordering and regeneration. */
  id: string;
  title: string;
  /** Markdown body without the heading line. */
  body: string;
  /** Heading line including hashes. */
  heading: string;
  level: number;
}

export interface ParsedMarkdown {
  header: string;
  sections: ParsedSection[];
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[`*_~]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

function fenceMarkers(lines: string[]): boolean[] {
  const mask: boolean[] = [];
  let inFence = false;
  let marker = '';
  for (const line of lines) {
    const trimmed = line.trimStart();
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      const current = trimmed.slice(0, 3);
      mask.push(true);
      if (!inFence) {
        inFence = true;
        marker = current;
      } else if (current === marker) {
        inFence = false;
      }
      continue;
    }
    mask.push(inFence);
  }
  return mask;
}

/** Split a Markdown document into a header block and H2 sections. Code fences are respected. */
export function parseMarkdown(markdown: string): ParsedMarkdown {
  const lines = (markdown ?? '').replace(/\r\n/g, '\n').split('\n');
  const inFence = fenceMarkers(lines);
  const headerLines: string[] = [];
  const sections: { title: string; heading: string; lines: string[] }[] = [];
  let current: { title: string; heading: string; lines: string[] } | null = null;
  lines.forEach((line, index) => {
    if (!inFence[index]) {
      const match = /^##\s+(.+?)\s*#*\s*$/.exec(line);
      if (match) {
        current = { title: match[1].replace(/[`*_~]/g, '').trim(), heading: line, lines: [] };
        sections.push(current);
        return;
      }
    }
    if (current) current.lines.push(line);
    else headerLines.push(line);
  });
  const used = new Map<string, number>();
  return {
    header: headerLines.join('\n').trim(),
    sections: sections.map((section) => {
      const base = slugify(section.title) || 'section';
      const count = used.get(base) ?? 0;
      used.set(base, count + 1);
      const id = count === 0 ? base : `${base}-${count + 1}`;
      return {
        id,
        title: section.title,
        heading: section.heading,
        level: 2,
        body: section.lines.join('\n').trim(),
      };
    }),
  };
}

export function renderSection(section: Pick<ParsedSection, 'title' | 'body'>): string {
  return `## ${section.title}\n\n${section.body}`.trimEnd();
}

export function buildMarkdown(header: string, sections: Pick<ParsedSection, 'title' | 'body'>[]): string {
  const parts: string[] = [];
  if (header.trim()) parts.push(header.trim());
  for (const section of sections) parts.push(renderSection(section));
  return parts.join('\n\n').trimEnd() + '\n';
}

/** Return the Markdown of a single section (heading + body) by id or title. */
export function extractSection(markdown: string, sectionIdOrTitle: string): string | null {
  const parsed = parseMarkdown(markdown);
  const target = sectionIdOrTitle.toLowerCase();
  const section = parsed.sections.find((s) => s.id === target || s.title.toLowerCase() === target || slugify(s.title) === slugify(sectionIdOrTitle));
  return section ? renderSection(section) : null;
}

/** Patch a single section in a document by id/title, keeping everything else intact. */
export function replaceSectionInMarkdown(markdown: string, sectionIdOrTitle: string, newSectionMarkdown: string): string {
  const parsed = parseMarkdown(markdown);
  const target = sectionIdOrTitle.toLowerCase();
  const idx = parsed.sections.findIndex(
    (s) => s.id === target || s.title.toLowerCase() === target || slugify(s.title) === slugify(sectionIdOrTitle),
  );
  const newParsed = parseMarkdown(newSectionMarkdown);
  const replacement =
    newParsed.sections.length > 0
      ? { title: newParsed.sections[0].title, body: newParsed.sections[0].body }
      : { title: sectionIdOrTitle, body: newSectionMarkdown.replace(/^##?\s+.*\n+/, '').trim() };
  const next = [...parsed.sections];
  if (idx >= 0) next[idx] = { ...next[idx], ...replacement };
  else next.push({ id: slugify(replacement.title), heading: `## ${replacement.title}`, level: 2, ...replacement });
  return buildMarkdown(parsed.header, next);
}

export function reorderSections(markdown: string, orderedIds: string[]): string {
  const parsed = parseMarkdown(markdown);
  const byId = new Map(parsed.sections.map((s) => [s.id, s]));
  const ordered: ParsedSection[] = [];
  for (const id of orderedIds) {
    const section = byId.get(id);
    if (section) {
      ordered.push(section);
      byId.delete(id);
    }
  }
  // Anything not mentioned keeps its original relative order at the end.
  for (const section of parsed.sections) {
    if (byId.has(section.id)) ordered.push(section);
  }
  return buildMarkdown(parsed.header, ordered);
}

export function removeSection(markdown: string, sectionId: string): string {
  const parsed = parseMarkdown(markdown);
  return buildMarkdown(
    parsed.header,
    parsed.sections.filter((s) => s.id !== sectionId),
  );
}

const SECTION_TITLES: Record<string, string> = {
  title: 'Title',
  description: 'Description',
  badges: 'Badges',
  screenshots: 'Screenshots',
  features: 'Features',
  tech_stack: 'Tech Stack',
  architecture: 'Architecture',
  requirements: 'Requirements',
  installation: 'Installation',
  configuration: 'Configuration',
  env_vars: 'Environment Variables',
  usage: 'Usage',
  examples: 'Examples',
  api: 'API Reference',
  structure: 'Project Structure',
  testing: 'Testing',
  deployment: 'Deployment',
  contributing: 'Contributing',
  security: 'Security',
  license: 'License',
  acknowledgements: 'Acknowledgements',
};

const TITLE_ALIASES: Record<string, string> = {
  'tech stack': 'tech_stack',
  'technology stack': 'tech_stack',
  'technologies': 'tech_stack',
  'api reference': 'api',
  'api documentation': 'api',
  'project structure': 'structure',
  'folder structure': 'structure',
  'environment variables': 'env_vars',
  'environment': 'env_vars',
  'prerequisites': 'requirements',
  'getting started': 'installation',
  'quick start': 'usage',
  'architecture overview': 'architecture',
  'contributing guide': 'contributing',
  'license': 'license',
  'licence': 'license',
  'screenshots': 'screenshots',
  'acknowledgements': 'acknowledgements',
  'acknowledgments': 'acknowledgements',
  'table of contents': 'toc',
};

export function canonicalSectionId(title: string): string {
  const norm = title.toLowerCase().replace(/[`*_~]/g, '').trim();
  if (TITLE_ALIASES[norm]) return TITLE_ALIASES[norm];
  for (const [id, label] of Object.entries(SECTION_TITLES)) {
    if (label.toLowerCase() === norm) return id;
  }
  return slugify(title);
}

/**
 * Re-order existing sections so they follow a template's structure.
 * Content is never dropped: sections the template does not list are kept
 * at the end under their original headings.
 */
export function applyTemplateOrder(markdown: string, templateStructure: string[], templateId?: string): string {
  const parsed = parseMarkdown(markdown);
  const orderIndex = new Map<string, number>();
  templateStructure.forEach((sid, i) => orderIndex.set(sid, i));
  const known: ParsedSection[] = [];
  const unknown: ParsedSection[] = [];
  for (const section of parsed.sections) {
    const canonical = canonicalSectionId(section.title);
    if (orderIndex.has(canonical)) known.push(section);
    else unknown.push(section);
  }
  // Insert "Table of Contents" right after the intro when the template uses one.
  const wantsToc = templateId !== undefined;
  known.sort((a, b) => {
    const ia = orderIndex.get(canonicalSectionId(a.title)) ?? 999;
    const ib = orderIndex.get(canonicalSectionId(b.title)) ?? 999;
    return ia - ib;
  });
  let sections = [...known, ...unknown];
  if (wantsToc) {
    const tocIndex = sections.findIndex((s) => canonicalSectionId(s.title) === 'toc');
    if (tocIndex > 1) {
      const [toc] = sections.splice(tocIndex, 1);
      sections = [sections[0], toc, ...sections.slice(1)];
    }
  }
  return buildMarkdown(parsed.header, sections);
}

/** Insert or replace a section at a specific position (0-based among H2 sections). */
export function insertSectionAt(markdown: string, title: string, body: string, position?: number): string {
  const parsed = parseMarkdown(markdown);
  const existing = parsed.sections.findIndex((s) => canonicalSectionId(s.title) === canonicalSectionId(title));
  const section = { id: slugify(title), title, heading: `## ${title}`, level: 2, body: body.trim() };
  const next = [...parsed.sections];
  if (existing >= 0) next[existing] = { ...next[existing], body: body.trim() };
  else if (position !== undefined && position >= 0 && position <= next.length) next.splice(position, 0, section);
  else next.push(section);
  return buildMarkdown(parsed.header, next);
}

// ---------------------------------------------------------------------------
// Simple line diff (LCS) for version comparison and summaries
// ---------------------------------------------------------------------------

export interface DiffOp {
  type: 'same' | 'add' | 'del';
  text: string;
}

export function computeLineDiff(oldText: string, newText: string): DiffOp[] {
  const a = (oldText ?? '').replace(/\r\n/g, '\n').split('\n');
  const b = (newText ?? '').replace(/\r\n/g, '\n').split('\n');
  // Trim common prefix/suffix to keep the DP table small for long documents.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA + 1);
  const midB = b.slice(start, endB + 1);
  const ops: DiffOp[] = [];
  for (let i = 0; i < start; i++) ops.push({ type: 'same', text: a[i] });

  const n = midA.length;
  const m = midB.length;
  if (n * m > 4_000_000) {
    // Too large for LCS: fall back to a naive replacement block.
    for (const line of midA) ops.push({ type: 'del', text: line });
    for (const line of midB) ops.push({ type: 'add', text: line });
  } else {
    const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = midA[i] === midB[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (midA[i] === midB[j]) {
        ops.push({ type: 'same', text: midA[i] });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        ops.push({ type: 'del', text: midA[i] });
        i++;
      } else {
        ops.push({ type: 'add', text: midB[j] });
        j++;
      }
    }
    while (i < n) ops.push({ type: 'del', text: midA[i++] });
    while (j < m) ops.push({ type: 'add', text: midB[j++] });
  }

  for (let k = endA + 1; k < a.length; k++) ops.push({ type: 'same', text: a[k] });
  return ops;
}

export function diffStats(ops: DiffOp[]): { additions: number; deletions: number } {
  return {
    additions: ops.filter((o) => o.type === 'add').length,
    deletions: ops.filter((o) => o.type === 'del').length,
  };
}

export interface UnifiedDiffLine {
  kind: 'add' | 'del' | 'hunk' | 'context' | 'meta';
  text: string;
}

/** Parse a unified diff string (as produced by the GitHub push preview) for rendering. */
export function parseUnifiedDiff(diff: string): UnifiedDiffLine[] {
  return (diff || '').split('\n').map((line) => {
    if (line.startsWith('+++') || line.startsWith('---')) return { kind: 'meta', text: line };
    if (line.startsWith('@@')) return { kind: 'hunk', text: line };
    if (line.startsWith('+')) return { kind: 'add', text: line };
    if (line.startsWith('-')) return { kind: 'del', text: line };
    return { kind: 'context', text: line };
  });
}

/** Extract an estimated token count (rough) for display in evidence previews. */
export function estimateTokens(text: string): number {
  return Math.ceil((text?.length ?? 0) / 4);
}
