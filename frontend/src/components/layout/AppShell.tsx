import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Boxes,
  ChevronsLeft,
  ChevronsRight,
  Command,
  FileClock,
  FolderGit2,
  Github,
  LayoutDashboard,
  LayoutTemplate,
  Moon,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Wand2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useUiStore } from '@/stores/ui';
import { useHealthQuery } from '@/hooks/queries';
import { Kbd } from '@/components/ui/feedback';
import { CommandPalette } from './CommandPalette';

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/projects', label: 'Projects', icon: FolderGit2 },
  { to: '/explorer', label: 'Repository Explorer', icon: Search },
  { to: '/studio', label: 'Documentation Studio', icon: Wand2 },
  { to: '/skills', label: 'AI Skill Engine', icon: Sparkles },
  { to: '/auditor', label: 'Documentation Auditor', icon: ShieldCheck },
  { to: '/providers', label: 'AI Providers', icon: Boxes },
  { to: '/github', label: 'GitHub Integration', icon: Github },
  { to: '/history', label: 'Generation History', icon: FileClock },
  { to: '/templates', label: 'Templates', icon: LayoutTemplate },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function AppShell() {
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const setPaletteOpen = useUiStore((s) => s.setPaletteOpen);
  const health = useHealthQuery();
  const location = useLocation();

  return (
    <div className="flex h-full w-full overflow-hidden bg-background text-foreground">
      <aside
        className={cn(
          'flex h-full shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200',
          collapsed ? 'w-[64px]' : 'w-[228px]',
        )}
        aria-label="Primary navigation"
      >
        <div className={cn('flex h-14 items-center border-b border-sidebar-border px-3', collapsed ? 'justify-center' : 'gap-2.5')}>
          <img src="/logo.png" alt="ReadSage" className="h-8 w-8 shrink-0 rounded-md object-contain" />
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold leading-tight tracking-tight text-white">ReadSage</p>
              <p className="truncate text-[10px] uppercase tracking-[0.14em] text-sidebar-muted">Repo intelligence</p>
            </div>
          )}
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              title={collapsed ? item.label : undefined}
              className={({ isActive }) =>
                cn(
                  'group flex items-center rounded-md py-2 text-[12.5px] font-medium transition-colors',
                  collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5',
                  isActive
                    ? 'bg-primary/15 text-white ring-1 ring-inset ring-primary/30'
                    : 'text-sidebar-foreground/80 hover:bg-white/[0.045] hover:text-white',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <item.icon className={cn('h-4 w-4 shrink-0', isActive ? 'text-primary' : 'text-sidebar-muted group-hover:text-sidebar-foreground')} />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="space-y-2 border-t border-sidebar-border p-2">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            title="Command palette (Ctrl+K)"
            className={cn(
              'flex w-full items-center rounded-md border border-sidebar-border bg-black/20 py-1.5 text-[11.5px] text-sidebar-muted transition-colors hover:text-sidebar-foreground',
              collapsed ? 'justify-center px-0' : 'gap-2 px-2',
            )}
          >
            <Command className="h-3.5 w-3.5" />
            {!collapsed && (
              <>
                <span className="flex-1 text-left">Commands</span>
                <Kbd>⌘K</Kbd>
              </>
            )}
          </button>

          <div className={cn('flex items-center', collapsed ? 'flex-col gap-1.5' : 'justify-between')}>
            <button
              type="button"
              onClick={toggleTheme}
              className="flex h-7 w-7 items-center justify-center rounded-md text-sidebar-muted transition-colors hover:bg-white/5 hover:text-white"
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={toggleSidebar}
              className="flex h-7 w-7 items-center justify-center rounded-md text-sidebar-muted transition-colors hover:bg-white/5 hover:text-white"
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
            </button>
            {!collapsed && (
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 text-[10.5px]',
                  health.data?.status === 'ok' ? 'text-success' : health.isError ? 'text-destructive' : 'text-sidebar-muted',
                )}
                title={health.isError ? 'Backend unreachable' : `Backend ${health.data?.status ?? 'starting'} on ${health.data?.host}:${health.data?.port}`}
              >
                <span className={cn('h-1.5 w-1.5 rounded-full', health.data?.status === 'ok' ? 'bg-success' : health.isError ? 'bg-destructive' : 'bg-warning')} />
                {health.isError ? 'offline' : (health.data?.status ?? '…')}
              </span>
            )}
          </div>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex h-10 shrink-0 items-center gap-3 border-b border-border bg-panel/60 px-5 text-[11.5px] text-muted-foreground">
          <span className="truncate">
            {NAV.find((item) => (item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)))?.label ?? 'ReadSage'}
          </span>
          <span className="ml-auto inline-flex items-center gap-1.5">
            <span className="hidden sm:inline">Local only ·</span>
            <span className="font-mono text-[10.5px]">{health.data?.version ?? '—'}</span>
          </span>
          {!health.data?.ai_configured && (
            <Link
              to="/providers"
              className="inline-flex h-6 items-center rounded-md border border-warning/40 bg-warning/10 px-2 text-[11px] font-medium text-warning hover:bg-warning/15"
            >
              AI not configured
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
