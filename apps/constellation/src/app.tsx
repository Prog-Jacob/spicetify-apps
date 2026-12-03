import React, { useLayoutEffect, useRef } from 'react';
import { useAppReady } from '@shared/hooks';
import { t, loadTranslations } from './i18n';
import GraphWorkspace from './graph-workspace';
import { useGraphExplorer } from './hooks/use-graph-explorer';
import ConstellationArt from './components/constellation-art';
import { UpdateBanner, ErrorBoundary, EmptyState } from '@ui/components';

const ConstellationApp = () => {
  const explorer = useGraphExplorer();
  const { library, failed, crawlPhase, reload, recover } = explorer;

  const surface = useRef<HTMLDivElement>(null);

  // The desktop header overlays the main view. Its native window-drag region can consume a
  // mouse click even when the canvas toolbar is the topmost element in the DOM hit test.
  useLayoutEffect(() => {
    const app = surface.current;
    const host = app?.closest('.main-view-container')?.parentElement;
    const header = host?.querySelector<HTMLElement>(':scope > .main-topBar-container');
    if (!app || !header) return;
    const reserveHeader = () => {
      const area = app.getBoundingClientRect();
      const bar = header.getBoundingClientRect();
      const overlap =
        bar.top <= area.top && bar.right > area.left && bar.left < area.right
          ? Math.max(0, bar.bottom - area.top)
          : 0;
      app.style.paddingTop = `${overlap}px`;
    };
    reserveHeader();
    const observer = new ResizeObserver(reserveHeader);
    observer.observe(header);
    observer.observe(app, { box: 'border-box' });
    return () => observer.disconnect();
  }, []);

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
              ? t('app.loadingProfiles', { done: crawlPhase.done ?? 0, total: crawlPhase.total })
              : t('app.loadingSub')
          }
        />
      );
    return <GraphWorkspace explorer={explorer} library={library} />;
  };

  return (
    <ErrorBoundary title={t('app.error')} onReset={recover}>
      <div ref={surface} className="absolute inset-0 box-border flex flex-col overflow-hidden">
        <UpdateBanner className="shrink-0 px-3 pt-3" />
        <div className="constellation-content relative flex min-h-0 flex-1 overflow-hidden">
          {body()}
        </div>
      </div>
    </ErrorBoundary>
  );
};

const App = () => (useAppReady(loadTranslations) ? <ConstellationApp /> : null);

export default App;
