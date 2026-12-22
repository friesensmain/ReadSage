import { create } from 'zustand';
import { resolveInitialLanguage, type LanguageCode } from '@/i18n/languages';
import { translate } from '@/i18n/translate';

export type ToastVariant = 'default' | 'success' | 'error' | 'warning' | 'info';

export interface Toast {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
}

/** Color themes selectable in Settings → Appearance. */
export type Theme = 'navy' | 'black' | 'white' | 'darkred';

export const THEME_IDS: Theme[] = ['navy', 'black', 'white', 'darkred'];

export const DEFAULT_THEME: Theme = 'navy';

const LEGACY_THEMES: Record<string, Theme> = {
  dark: 'navy',
  light: 'white',
};

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // private mode / storage disabled — settings just won't persist
  }
}

function normalizeTheme(value: string | null): Theme {
  if (value && (THEME_IDS as string[]).includes(value)) return value as Theme;
  if (value && LEGACY_THEMES[value]) return LEGACY_THEMES[value];
  return DEFAULT_THEME;
}

/** Apply a theme to the document root. `white` is the only light theme. */
function applyTheme(theme: Theme) {
  const root = document.documentElement;
  for (const id of THEME_IDS) root.classList.toggle(`theme-${id}`, id === theme);
  // Keep the generic dark/light classes for third-party styles and tests.
  root.classList.toggle('light', theme === 'white');
  root.classList.toggle('dark', theme !== 'white');
  root.style.colorScheme = theme === 'white' ? 'light' : 'dark';
  root.dataset.theme = theme;
}

function applyLanguage(language: LanguageCode) {
  document.documentElement.lang = language;
}

interface UiState {
  theme: Theme;
  language: LanguageCode;
  sidebarCollapsed: boolean;
  paletteOpen: boolean;
  activeProjectId: string | null;
  toasts: Toast[];
  setTheme: (theme: Theme) => void;
  cycleTheme: () => void;
  setLanguage: (language: LanguageCode) => void;
  toggleSidebar: () => void;
  setPaletteOpen: (open: boolean) => void;
  setActiveProjectId: (id: string | null) => void;
  pushToast: (toast: Omit<Toast, 'id'> & { id?: string; duration?: number }) => string;
  dismissToast: (id: string) => void;
}

const initialTheme = normalizeTheme(readStorage('readsage.theme'));
const initialLanguage = resolveInitialLanguage(readStorage('readsage.language'));

// Apply persisted preferences as soon as the store module is evaluated so
// there is no flash of the wrong theme or language.
if (typeof document !== 'undefined') {
  applyTheme(initialTheme);
  applyLanguage(initialLanguage);
}

export const useUiStore = create<UiState>((set, get) => ({
  theme: initialTheme,
  language: initialLanguage,
  sidebarCollapsed: readStorage('readsage.sidebar') === 'collapsed',
  paletteOpen: false,
  activeProjectId: readStorage('readsage.activeProject'),
  toasts: [],
  setTheme: (theme) => {
    writeStorage('readsage.theme', theme);
    applyTheme(theme);
    set({ theme });
  },
  cycleTheme: () => {
    const index = THEME_IDS.indexOf(get().theme);
    const next = THEME_IDS[(index + 1) % THEME_IDS.length];
    get().setTheme(next);
  },
  setLanguage: (language) => {
    writeStorage('readsage.language', language);
    applyLanguage(language);
    set({ language });
  },
  toggleSidebar: () => {
    const next = !get().sidebarCollapsed;
    writeStorage('readsage.sidebar', next ? 'collapsed' : 'expanded');
    set({ sidebarCollapsed: next });
  },
  setPaletteOpen: (open) => set({ paletteOpen: open }),
  setActiveProjectId: (id) => {
    if (id) writeStorage('readsage.activeProject', id);
    else {
      try {
        window.localStorage.removeItem('readsage.activeProject');
      } catch {
        // ignore
      }
    }
    set({ activeProjectId: id });
  },
  pushToast: (toast) => {
    const id = toast.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const entry: Toast = { id, title: toast.title, description: toast.description, variant: toast.variant };
    set({ toasts: [...get().toasts.slice(-4), entry] });
    const duration = toast.duration ?? (toast.variant === 'error' ? 8000 : 4500);
    if (duration > 0) {
      window.setTimeout(() => {
        set({ toasts: get().toasts.filter((t) => t.id !== id) });
      }, duration);
    }
    return id;
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}));

/** Imperative toast helper usable from anywhere (components, hooks, route loaders). */
export function toast(input: { title: string; description?: string; variant?: ToastVariant; duration?: number }): string {
  return useUiStore.getState().pushToast({ variant: 'default', ...input });
}

export function toastError(error: unknown, fallbackTitle?: string) {
  const language = useUiStore.getState().language;
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : translate(language, 'common.unexpectedError');
  return toast({
    title: fallbackTitle ?? translate(language, 'common.somethingWentWrong'),
    description: message,
    variant: 'error',
  });
}

export { applyTheme, applyLanguage };
