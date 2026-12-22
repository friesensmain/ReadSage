import { useMemo } from 'react';
import { computeLineDiff, parseUnifiedDiff, type DiffOp } from '@/lib/markdown';
import { cn } from '@/lib/utils';
import { useTranslation } from '@/i18n';

const MAX_RENDERED_LINES = 2500;

/** Render a unified diff (e.g. the GitHub push preview) with add/remove colours. */
export function UnifiedDiffView({ diff, className }: { diff: string; className?: string }) {
  const { t } = useTranslation();
  const lines = useMemo(() => parseUnifiedDiff(diff), [diff]);
  const truncated = lines.length > MAX_RENDERED_LINES;
  const visible = truncated ? lines.slice(0, MAX_RENDERED_LINES) : lines;
  return (
    <div className={cn('overflow-auto rounded-md border border-border bg-[hsl(222_24%_7%)] font-mono text-[11.5px] leading-[1.55]', className)}>
      <pre className="min-w-full">
        {visible.map((line, index) => (
          <div
            key={index}
            className={cn(
              'whitespace-pre px-3',
              line.kind === 'add' && 'diff-line-add',
              line.kind === 'del' && 'diff-line-del',
              line.kind === 'hunk' && 'diff-line-hunk',
              line.kind === 'meta' && 'text-muted-foreground',
              line.kind === 'context' && 'text-slate-300/80',
            )}
          >
            {line.text || ' '}
          </div>
        ))}
      </pre>
      {truncated && <p className="border-t border-border px-3 py-2 text-[11px] text-muted-foreground">{t('common.diffTruncated', { count: MAX_RENDERED_LINES })}</p>}
    </div>
  );
}

function opClass(op: DiffOp): string {
  if (op.type === 'add') return 'diff-line-add';
  if (op.type === 'del') return 'diff-line-del';
  return 'text-slate-300/80';
}

function opPrefix(op: DiffOp): string {
  if (op.type === 'add') return '+';
  if (op.type === 'del') return '−';
  return ' ';
}

/** Render a line diff between two in-memory strings (version comparison). */
export function LineDiffView({ oldText, newText, className }: { oldText: string; newText: string; className?: string }) {
  const { t } = useTranslation();
  const ops = useMemo(() => computeLineDiff(oldText, newText), [oldText, newText]);
  const truncated = ops.length > MAX_RENDERED_LINES;
  const visible = truncated ? ops.slice(0, MAX_RENDERED_LINES) : ops;
  return (
    <div className={cn('overflow-auto rounded-md border border-border bg-[hsl(222_24%_7%)] font-mono text-[11.5px] leading-[1.55]', className)}>
      <pre className="min-w-full">
        {visible.map((op, index) => (
          <div key={index} className={cn('whitespace-pre px-3', opClass(op))}>
            <span className="mr-2 inline-block w-3 select-none opacity-60">{opPrefix(op)}</span>
            {op.text || ' '}
          </div>
        ))}
      </pre>
      {truncated && <p className="border-t border-border px-3 py-2 text-[11px] text-muted-foreground">{t('common.diffTruncated', { count: MAX_RENDERED_LINES })}</p>}
    </div>
  );
}
