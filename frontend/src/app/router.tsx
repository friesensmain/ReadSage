import { createBrowserRouter } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { RouteErrorPage, NotFoundPage } from '@/pages/NotFoundPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { ProjectsPage } from '@/pages/ProjectsPage';
import { ProjectDetailPage } from '@/pages/ProjectDetailPage';
import { ExplorerPage } from '@/pages/ExplorerPage';
import { StudioPage } from '@/pages/StudioPage';
import { SkillsPage } from '@/pages/SkillsPage';
import { AuditorPage } from '@/pages/AuditorPage';
import { ProvidersPage } from '@/pages/ProvidersPage';
import { GithubPage } from '@/pages/GithubPage';
import { HistoryPage } from '@/pages/HistoryPage';
import { TemplatesPage } from '@/pages/TemplatesPage';
import { SettingsPage } from '@/pages/SettingsPage';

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
      { path: 'skills', element: <SkillsPage /> },
      { path: 'auditor', element: <AuditorPage /> },
      { path: 'providers', element: <ProvidersPage /> },
      { path: 'github', element: <GithubPage /> },
      { path: 'history', element: <HistoryPage /> },
      { path: 'templates', element: <TemplatesPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
