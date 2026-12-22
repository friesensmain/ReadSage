import { useEffect, useState } from 'react';
import { applyLanguage, applyTheme, useUiStore } from '@/stores/ui';

/** Keeps the <html> theme classes, color scheme and lang attribute in sync with persisted preferences. */
export function useThemeSync() {
  const theme = useUiStore((s) => s.theme);
  const language = useUiStore((s) => s.language);
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);
  useEffect(() => {
    applyLanguage(language);
  }, [language]);
}

/** Global keyboard shortcuts: Ctrl/Cmd+K (command palette) and Ctrl/Cmd+B (sidebar). */
export function useGlobalShortcuts() {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;
      const target = event.target as HTMLElement | null;
      const typing =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable || target.closest('.monaco-editor'));
      if (event.key.toLowerCase() === 'k') {
        event.preventDefault();
        const state = useUiStore.getState();
        state.setPaletteOpen(!state.paletteOpen);
      } else if (event.key.toLowerCase() === 'b' && !typing) {
        event.preventDefault();
        useUiStore.getState().toggleSidebar();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);
}

/** Debounce a value (used for search inputs). */
export function useDebouncedValue<T>(value: T, delay = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
