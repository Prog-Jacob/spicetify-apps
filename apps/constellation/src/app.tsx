import React from 'react';
import { useAppReady } from '@shared/hooks';
import { t, loadTranslations } from './i18n';
import GraphWorkspace from './graph-workspace';
import { useGraphExplorer } from './hooks/use-graph-explorer';
import ConstellationArt from './components/constellation-art';
import { UpdateBanner, ErrorBoundary, EmptyState } from '@ui/components';

const ConstellationApp = () => {
  const explorer = useGraphExplorer();
  const { library, failed, crawlPhase, reload, recover } = explorer;

  const body = () => {
    if (failed && !library)
      return (
        <EmptyState
          art={<ConstellationArt />}
          title={t('app.error')}
          subtitle={t('app.errorSub')}
          action={{ label: t('app.retry'), onClick: reload }}
        />
      );
    if (!library)
      return (
        <EmptyState
          art={<ConstellationArt pulse />}
          title={t('app.loading')}
          subtitle={
            crawlPhase?.stage === 'profiles' && crawlPhase.total
              ? t('app.loadingProfiles', { done: crawlPhase.done, total: crawlPhase.total })
              : t('app.loadingSub')
          }
        />
      );
    return <GraphWorkspace explorer={explorer} library={library} />;
  };

  return (
    <ErrorBoundary title={t('app.error')} onReset={recover}>
      <div className="constellation-open tw:absolute tw:inset-0 tw:flex tw:flex-col tw:overflow-hidden">
        <UpdateBanner className="tw:shrink-0 tw:px-3 tw:pt-3" />
        <div className="tw:flex tw:min-h-0 tw:flex-1 tw:overflow-hidden">{body()}</div>
      </div>
    </ErrorBoundary>
  );
};

const App = () => (useAppReady(loadTranslations) ? <ConstellationApp /> : null);

export default App;
