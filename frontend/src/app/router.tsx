import { createBrowserRouter, Navigate } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { RouteErrorPage, NotFoundPage } from '@/pages/NotFoundPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { ProjectsPage } from '@/pages/ProjectsPage';
import { ProjectDetailPage } from '@/pages/ProjectDetailPage';
import { ExplorerPage } from '@/pages/ExplorerPage';
import { StudioPage } from '@/pages/StudioPage';
import { AuditorPage } from '@/pages/AuditorPage';
import { ConnectionsPage } from '@/pages/ConnectionsPage';
import { SettingsPage } from '@/pages/SettingsPage';

/**
 * Routes. The sidebar exposes six primary destinations; legacy bookmarks for
 * the former standalone pages redirect to their new home as tabs.
 */
export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppShell />,
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'projects', element: <ProjectsPage /> },
      { path: 'projects/:projectId', element: <ProjectDetailPage /> },
      { path: 'explorer', element: <ExplorerPage /> },
      { path: 'studio', element: <StudioPage /> },
      { path: 'auditor', element: <AuditorPage /> },
      { path: 'connections', element: <ConnectionsPage /> },
      { path: 'settings', element: <SettingsPage /> },
      // Legacy routes kept as redirects so old links keep working.
      { path: 'history', element: <Navigate to="/studio?tab=history" replace /> },
      { path: 'skills', element: <Navigate to="/studio?tab=skills" replace /> },
      { path: 'templates', element: <Navigate to="/studio?tab=templates" replace /> },
      { path: 'providers', element: <Navigate to="/connections?tab=providers" replace /> },
      { path: 'github', element: <Navigate to="/connections?tab=github" replace /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
