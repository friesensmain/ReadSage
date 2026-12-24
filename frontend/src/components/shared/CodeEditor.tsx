import { useMemo } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import { useUiStore } from '@/stores/ui';
import { cn } from '@/lib/utils';
import { useTranslation } from '@/i18n';
import { configureMonacoThemes, EDITOR_THEMES } from '@/components/shared/monacoThemes';

export interface CodeEditorProps {
  value: string;
  onChange?: (value: string) => void;
  language?: string;
  readOnly?: boolean;
  height?: string | number;
  className?: string;
  /** Called once the editor instance is ready — useful for imperative scroll/reveal. */
  onMount?: OnMount;
  'aria-label'?: string;
}

/**
 * Thin Monaco wrapper. Loaded lazily by Vite (its own chunk) so the rest of the
 * application stays fast; Monaco itself is bundled locally, never from a CDN.
 */
export function CodeEditor({
  value,
  onChange,
  language = 'markdown',
  readOnly = false,
  height = '100%',
  className,
  onMount,
  'aria-label': ariaLabel,
}: CodeEditorProps) {
  const theme = useUiStore((s) => s.theme);
  const { t } = useTranslation();
  const options = useMemo(
    () => ({
      readOnly,
      domReadOnly: readOnly,
      minimap: { enabled: false },
      fontSize: 12.5,
      lineHeight: 19,
      fontFamily: "'JetBrains Mono', 'Cascadia Code', Consolas, monospace",
      wordWrap: 'on' as const,
      scrollBeyondLastLine: false,
      smoothScrolling: true,
      renderLineHighlight: 'line' as const,
      automaticLayout: true,
      padding: { top: 10, bottom: 10 },
      scrollbar: { verticalScrollbarSize: 9, horizontalScrollbarSize: 9 },
      overviewRulerLanes: 0,
      hideCursorInOverviewRuler: true,
      tabSize: 2,
      ariaLabel,
    }),
    [readOnly, ariaLabel],
  );

  return (
    <div className={cn('h-full w-full overflow-hidden', className)} data-testid="code-editor">
      <Editor
        height={height}
        language={language}
        value={value}
        theme={EDITOR_THEMES[theme] ?? EDITOR_THEMES.navy}
        beforeMount={configureMonacoThemes}
        onChange={(next) => onChange?.(next ?? '')}
        onMount={onMount}
        options={options}
        loading={<div className="flex h-full items-center justify-center text-[12px] text-muted-foreground">{t('common.loadingEditor')}</div>}
      />
    </div>
  );
}
