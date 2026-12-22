import { useMemo } from 'react';
import Editor, { type BeforeMount, type OnMount } from '@monaco-editor/react';
import { useUiStore } from '@/stores/ui';
import { cn } from '@/lib/utils';
import { useTranslation } from '@/i18n';

let themesRegistered = false;

const beforeMount: BeforeMount = (monaco) => {
  if (themesRegistered) return;
  themesRegistered = true;
  monaco.editor.defineTheme('readsage-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '6b7a90', fontStyle: 'italic' },
      { token: 'keyword', foreground: 'c4a7ff' },
      { token: 'string', foreground: '8fd6a8' },
      { token: 'number', foreground: 'f0b072' },
    ],
    colors: {
      'editor.background': '#0d1117',
      'editor.lineHighlightBackground': '#161b26',
      'editorLineNumber.foreground': '#46536b',
      'editorLineNumber.activeForeground': '#94a3b8',
      'editor.selectionBackground': '#4c3d8a66',
      'editorCursor.foreground': '#a78bfa',
      'editorGutter.background': '#0d1117',
      'editorWidget.background': '#111827',
      'editorWidget.border': '#263042',
    },
  });
  monaco.editor.defineTheme('readsage-light', {
    base: 'vs',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#ffffff',
      'editor.lineHighlightBackground': '#f1f5f9',
      'editorLineNumber.foreground': '#94a3b8',
      'editor.selectionBackground': '#c4b5fd66',
      'editorGutter.background': '#ffffff',
    },
  });
};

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
        theme={theme === 'white' ? 'readsage-light' : 'readsage-dark'}
        beforeMount={beforeMount}
        onChange={(next) => onChange?.(next ?? '')}
        onMount={onMount}
        options={options}
        loading={<div className="flex h-full items-center justify-center text-[12px] text-muted-foreground">{t('common.loadingEditor')}</div>}
      />
    </div>
  );
}
