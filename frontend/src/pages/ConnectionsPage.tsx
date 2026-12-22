import { useSearchParams } from 'react-router-dom';
import { Boxes, Github, Plug } from 'lucide-react';
import { PageHeader } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ProvidersPage } from '@/pages/ProvidersPage';
import { GithubPage } from '@/pages/GithubPage';
import { useTranslation } from '@/i18n';

type ConnectionsTab = 'providers' | 'github';

/**
 * Single destination for external connections. AI provider keys and the GitHub
 * account live in tabs here instead of separate sidebar entries.
 */
export function ConnectionsPage() {
  const [params, setParams] = useSearchParams();
  const { t } = useTranslation();
  const tab: ConnectionsTab = params.get('tab') === 'github' ? 'github' : 'providers';

  function changeTab(next: string) {
    const nextParams = new URLSearchParams(params);
    if (next === 'providers') nextParams.delete('tab');
    else nextParams.set('tab', next);
    setParams(nextParams, { replace: true });
  }

  return (
    <div className="pb-10">
      <PageHeader icon={Plug} title={t('connections.title')} description={t('connections.description')} />
      <div className="px-6 pt-3">
        <Tabs value={tab} onValueChange={changeTab}>
          <TabsList>
            <TabsTrigger value="providers">
              <Boxes className="h-3.5 w-3.5" /> {t('connections.tab.providers')}
            </TabsTrigger>
            <TabsTrigger value="github">
              <Github className="h-3.5 w-3.5" /> {t('connections.tab.github')}
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      {tab === 'providers' && <ProvidersPage embedded />}
      {tab === 'github' && <GithubPage embedded />}
    </div>
  );
}
