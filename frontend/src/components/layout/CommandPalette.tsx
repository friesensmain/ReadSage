import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Command,
  FolderGit2,
  LayoutDashboard,
  Palette,
  Plug,
  Search,
  Settings,
  ShieldCheck,
  Wand2,
} from 'lucide-react';
import { useUiStore, type Theme } from '@/stores/ui';
import { useProjectsQuery } from '@/hooks/queries';
import { cn } from '@/lib/utils';
import { useTranslation, type TranslationKey } from '@/i18n';
import { Kbd } from '@/components/ui/feedback';

interface PaletteEntry {
  id: string;
  label: string;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
  group: string;
}

const THEME_LABEL_KEYS: Record<Theme, TranslationKey> = {
  navy: 'theme.navy',
  black: 'theme.black',
  white: 'theme.white',
  darkred: 'theme.darkred',
};

export function CommandPalette() {
  const open = useUiStore((s) => s.paletteOpen);
  const setOpen = useUiStore((s) => s.setPaletteOpen);
  const cycleTheme = useUiStore((s) => s.cycleTheme);
  const theme = useUiStore((s) => s.theme);
  const setActiveProject = useUiStore((s) => s.setActiveProjectId);
  const navigate = useNavigate();
  const projectsQuery = useProjectsQuery();
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setCursor(0);
    }
  }, [open]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const go = (path: string) => () => {
      setOpen(false);
      navigate(path);
    };
    const navigateGroup = t('palette.group.navigate');
    const actionsGroup = t('palette.group.actions');
    const navigation: PaletteEntry[] = [
      { id: 'nav-dashboard', label: t('nav.dashboard'), icon: LayoutDashboard, run: go('/'), group: navigateGroup },
      { id: 'nav-projects', label: t('nav.projects'), icon: FolderGit2, run: go('/projects'), group: navigateGroup },
      { id: 'nav-explorer', label: t('nav.explorer'), icon: Search, run: go('/explorer'), group: navigateGroup },
      { id: 'nav-studio', label: t('nav.studio'), icon: Wand2, run: go('/studio'), group: navigateGroup },
      { id: 'nav-auditor', label: t('nav.auditor'), icon: ShieldCheck, run: go('/auditor'), group: navigateGroup },
      { id: 'nav-connections', label: t('nav.connections'), icon: Plug, run: go('/connections'), group: navigateGroup },
      { id: 'nav-settings', label: t('nav.settings'), icon: Settings, run: go('/settings'), group: navigateGroup },
    ];
    const actions: PaletteEntry[] = [
      {
        id: 'action-theme',
        label: t('palette.action.cycleTheme'),
        hint: t('palette.action.cycleThemeHint', { theme: t(THEME_LABEL_KEYS[theme]) }),
        icon: Palette,
        run: () => {
          cycleTheme();
          setOpen(false);
        },
        group: actionsGroup,
      },
      {
        id: 'action-import',
        label: t('palette.action.import'),
        hint: t('palette.action.importHint'),
        icon: FolderGit2,
        run: go('/projects?import=1'),
        group: actionsGroup,
      },
    ];
    const projectEntries: PaletteEntry[] = (projectsQuery.data?.projects ?? []).slice(0, 12).map((project) => ({
      id: `project-${project.id}`,
      label: project.name,
      hint: [project.primary_language, project.source_type].filter(Boolean).join(' · '),
      icon: FolderGit2,
      group: t('palette.group.projects'),
      run: () => {
        setActiveProject(project.id);
        setOpen(false);
        navigate(`/projects/${project.id}`);
      },
    }));
    return [...navigation, ...actions, ...projectEntries];
  }, [navigate, projectsQuery.data, setActiveProject, setOpen, cycleTheme, theme, t]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((entry) => `${entry.label} ${entry.hint ?? ''} ${entry.group}`.toLowerCase().includes(q));
  }, [entries, query]);

  useEffect(() => setCursor(0), [query]);

  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setCursor((c) => Math.min(c + 1, Math.max(filtered.length - 1, 0)));
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setCursor((c) => Math.max(c - 1, 0));
      } else if (event.key === 'Enter') {
        event.preventDefault();
        filtered[cursor]?.run();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, filtered, cursor, setOpen]);

  if (!open) return null;

  let lastGroup = '';
  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center bg-black/60 p-4 pt-[12vh] backdrop-blur-[2px] animate-fade-in"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setOpen(false);
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-border bg-panel shadow-2xl animate-slide-in" role="dialog" aria-modal="true" aria-label={t('palette.title')}>
        <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
          <Command className="h-4 w-4 text-primary" />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('palette.searchPlaceholder')}
            aria-label={t('palette.searchCommands')}
            className="h-6 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted-foreground/70"
          />
          <Kbd>Esc</Kbd>
        </div>
        <div className="max-h-[52vh] overflow-y-auto py-2">
          {filtered.length === 0 && <p className="px-4 py-6 text-center text-[12.5px] text-muted-foreground">{t('palette.noMatches', { query })}</p>}
          {filtered.map((entry, index) => {
            const showGroup = entry.group !== lastGroup;
            lastGroup = entry.group;
            const active = index === cursor;
            return (
              <div key={entry.id}>
                {showGroup && <p className="mono-label px-4 pb-1 pt-2">{entry.group}</p>}
                <button
                  type="button"
                  onMouseEnter={() => setCursor(index)}
                  onClick={entry.run}
                  className={cn(
                    'flex w-full items-center gap-3 px-4 py-2 text-left text-[12.5px] transition-colors',
                    active ? 'bg-primary/15 text-foreground' : 'text-foreground/85 hover:bg-secondary/60',
                  )}
                >
                  <entry.icon className={cn('h-4 w-4 shrink-0', active ? 'text-primary' : 'text-muted-foreground')} />
                  <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                  {entry.hint && <span className="max-w-[45%] truncate text-[11px] text-muted-foreground">{entry.hint}</span>}
                  {active && <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                </button>
              </div>
            );
          })}
        </div>
        <div className="flex items-center gap-3 border-t border-border bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> {t('palette.footer.navigate')}
          </span>
          <span className="inline-flex items-center gap-1">
            <Kbd>↵</Kbd> {t('palette.footer.open')}
          </span>
          <span className="ml-auto inline-flex items-center gap-1">
            <Kbd>Ctrl</Kbd>+<Kbd>K</Kbd> {t('palette.footer.anywhere')}
          </span>
        </div>
      </div>
    </div>
  );
}
