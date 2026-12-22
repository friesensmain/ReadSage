import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  ChevronsLeft,
  ChevronsRight,
  Command,
  FolderGit2,
  LayoutDashboard,
  Plug,
  Settings,
  ShieldCheck,
  Wand2,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useUiStore } from '@/stores/ui';
import { useHealthQuery } from '@/hooks/queries';
import { useTranslation, type TranslationKey } from '@/i18n';
import { Kbd } from '@/components/ui/feedback';
import { CommandPalette } from './CommandPalette';

interface NavItem {
  to: string;
  labelKey: TranslationKey;
  icon: LucideIcon;
  end?: boolean;
  /** Additional path prefixes that should highlight this item (legacy routes). */
  match?: string[];
}

/** The six primary destinations. Sub-pages live as tabs inside Studio and Connections. */
const NAV: NavItem[] = [
  { to: '/', labelKey: 'nav.dashboard', icon: LayoutDashboard, end: true },
  { to: '/projects', labelKey: 'nav.projects', icon: FolderGit2 },
  { to: '/studio', labelKey: 'nav.studio', icon: Wand2 },
  { to: '/auditor', labelKey: 'nav.auditor', icon: ShieldCheck },
  { to: '/connections', labelKey: 'nav.connections', icon: Plug, match: ['/connections', '/providers', '/github'] },
  { to: '/settings', labelKey: 'nav.settings', icon: Settings },
];

function matchesPath(pathname: string, item: NavItem): boolean {
  const prefixes = item.match ?? [item.to];
  return prefixes.some((prefix) =>
    item.end ? pathname === prefix : pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function AppShell() {
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const setPaletteOpen = useUiStore((s) => s.setPaletteOpen);
  const health = useHealthQuery();
  const location = useLocation();
  const { t } = useTranslation();

  const sectionLabel = location.pathname.startsWith('/explorer')
    ? t('nav.explorer')
    : (() => {
        const item = NAV.find((candidate) => matchesPath(location.pathname, candidate));
        return item ? t(item.labelKey) : 'ReadSage';
      })();

  return (
    <div className="flex h-full w-full overflow-hidden bg-background text-foreground">
      <aside
        className={cn(
          'flex h-full shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200',
          collapsed ? 'w-[64px]' : 'w-[228px]',
        )}
        aria-label={t('shell.primaryNav')}
      >
        <div className={cn('flex h-14 items-center border-b border-sidebar-border px-3', collapsed ? 'justify-center' : 'gap-2.5')}>
          <img src="/logo.png" alt="ReadSage" className="h-8 w-8 shrink-0 rounded-md object-contain" />
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold leading-tight tracking-tight text-foreground">ReadSage</p>
              <p className="truncate text-[10px] uppercase tracking-[0.14em] text-sidebar-muted">{t('shell.tagline')}</p>
            </div>
          )}
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-2 py-3">
          {NAV.map((item) => {
            const active = matchesPath(location.pathname, item);
            const label = t(item.labelKey);
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={collapsed ? label : undefined}
                className={cn(
                  'group flex items-center rounded-md py-2 text-[12.5px] font-medium transition-colors',
                  collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5',
                  active
                    ? 'bg-primary/15 text-foreground ring-1 ring-inset ring-primary/30'
                    : 'text-sidebar-foreground/80 hover:bg-foreground/[0.06] hover:text-foreground',
                )}
              >
                <item.icon className={cn('h-4 w-4 shrink-0', active ? 'text-primary' : 'text-sidebar-muted group-hover:text-sidebar-foreground')} />
                {!collapsed && <span className="truncate">{label}</span>}
              </NavLink>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-sidebar-border p-2">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            title={t('shell.commandPalette', { shortcut: 'Ctrl+K' })}
            className={cn(
              'flex w-full items-center rounded-md border border-sidebar-border bg-foreground/[0.04] py-1.5 text-[11.5px] text-sidebar-muted transition-colors hover:text-sidebar-foreground',
              collapsed ? 'justify-center px-0' : 'gap-2 px-2',
            )}
          >
            <Command className="h-3.5 w-3.5" />
            {!collapsed && (
              <>
                <span className="flex-1 text-left">{t('shell.commands')}</span>
                <Kbd>⌘K</Kbd>
              </>
            )}
          </button>

          <div className={cn('flex items-center', collapsed ? 'flex-col gap-1.5' : 'justify-between')}>
            <button
              type="button"
              onClick={toggleSidebar}
              className="flex h-7 w-7 items-center justify-center rounded-md text-sidebar-muted transition-colors hover:bg-foreground/10 hover:text-foreground"
              aria-label={collapsed ? t('shell.expandSidebar') : t('shell.collapseSidebar')}
              title={collapsed ? t('shell.expandSidebar') : t('shell.collapseSidebar')}
            >
              {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
            </button>
            {!collapsed && (
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 text-[10.5px]',
                  health.data?.status === 'ok' ? 'text-success' : health.isError ? 'text-destructive' : 'text-sidebar-muted',
                )}
                title={
                  health.isError
                    ? t('shell.backendUnreachable')
                    : t('shell.backendStatus', {
                        status: health.data?.status ?? t('common.loading'),
                        host: health.data?.host ?? '',
                        port: health.data?.port ?? '',
                      })
                }
              >
                <span className={cn('h-1.5 w-1.5 rounded-full', health.data?.status === 'ok' ? 'bg-success' : health.isError ? 'bg-destructive' : 'bg-warning')} />
                {health.isError ? t('shell.offline') : (health.data?.status ?? '…')}
              </span>
            )}
          </div>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex h-10 shrink-0 items-center gap-3 border-b border-border bg-panel/60 px-5 text-[11.5px] text-muted-foreground">
          <span className="truncate">{sectionLabel}</span>
          <span className="ml-auto inline-flex items-center gap-1.5">
            <span className="hidden sm:inline">{t('shell.localOnly')}</span>
            <span className="font-mono text-[10.5px]">{health.data?.version ?? '—'}</span>
          </span>
          {!health.data?.ai_configured && (
            <Link
              to="/connections?tab=providers"
              className="inline-flex h-6 items-center rounded-md border border-warning/40 bg-warning/10 px-2 text-[11px] font-medium text-warning hover:bg-warning/15"
            >
              {t('shell.aiNotConfigured')}
            </Link>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Outlet />
        </div>
      </main>

      <CommandPalette />
    </div>
  );
}
