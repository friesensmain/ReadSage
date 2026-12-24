import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CodeEditor } from '@/components/shared/CodeEditor';
import { EDITOR_THEMES } from '@/components/shared/monacoThemes';
import { THEME_IDS, useUiStore, type Theme } from '@/stores/ui';

vi.mock('@monaco-editor/react', () => ({
  default: function MockEditor(props: { theme?: string; value?: string }) {
    return <div data-testid="mock-monaco" data-theme={props.theme} data-value={props.value} />;
  },
}));

describe('CodeEditor themes', () => {
  it.each(THEME_IDS)('selects a distinct Monaco theme for the %s app theme', (theme: Theme) => {
    act(() => {
      useUiStore.getState().setTheme(theme);
    });
    render(<CodeEditor value="# Doc" />);
    expect(screen.getByTestId('mock-monaco')).toHaveAttribute('data-theme', EDITOR_THEMES[theme]);
  });

  it('maps every app theme to its own registered Monaco theme', () => {
    const names = THEME_IDS.map((theme) => EDITOR_THEMES[theme]);
    expect(new Set(names).size).toBe(THEME_IDS.length);
    expect(EDITOR_THEMES).toEqual({
      navy: 'readsage-navy',
      black: 'readsage-black',
      darkred: 'readsage-darkred',
      white: 'readsage-light',
    });
  });
});
