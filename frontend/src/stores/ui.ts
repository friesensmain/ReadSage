import { create } from 'zustand';

export type ToastVariant = 'default' | 'success' | 'error' | 'warning' | 'info';

export interface Toast {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
}

type Theme = 'dark' | 'light';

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

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.toggle('light', theme === 'light');
  root.classList.toggle('dark', theme === 'dark');
  root.style.colorScheme = theme;
}

interface UiState {
  theme: Theme;
  sidebarCollapsed: boolean;
  paletteOpen: boolean;
  activeProjectId: string | null;
  toasts: Toast[];
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  toggleSidebar: () => void;
  setPaletteOpen: (open: boolean) => void;
  setActiveProjectId: (id: string | null) => void;
  pushToast: (toast: Omit<Toast, 'id'> & { id?: string; duration?: number }) => string;
  dismissToast: (id: string) => void;
}

const initialTheme = (readStorage('readsage.theme') as Theme | null) ?? 'dark';

export const useUiStore = create<UiState>((set, get) => ({
  theme: initialTheme,
  sidebarCollapsed: readStorage('readsage.sidebar') === 'collapsed',
  paletteOpen: false,
  activeProjectId: readStorage('readsage.activeProject'),
  toasts: [],
  setTheme: (theme) => {
    writeStorage('readsage.theme', theme);
    applyTheme(theme);
    set({ theme });
  },
  toggleTheme: () => {
    const next: Theme = get().theme === 'dark' ? 'light' : 'dark';
    get().setTheme(next);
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

export function toastError(error: unknown, fallbackTitle = 'Something went wrong') {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : 'Unexpected error';
  return toast({ title: fallbackTitle, description: message, variant: 'error' });
}

export { applyTheme };
