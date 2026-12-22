import { usePersistentState } from '@shared/hooks';
import { useRef, useState, useLayoutEffect } from 'react';

// The widths from which the dock fits, first alone and then beside the inspector.
const PANELS_FIT_PX = [512, 784];

// With no room beside the inspector, the dock or help card opened last wins.
export const useDockCollapse = (inspecting: boolean, closeInspector: () => void) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const [saved, setSaved] = usePersistentState('dockCollapsed', false);
  const [panelsFit, setPanelsFit] = useState(0);
  const [openedByHand, setOpenedByHand] = useState(false);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () =>
      setPanelsFit(PANELS_FIT_PX.filter((width) => root.clientWidth >= width).length);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  const cramped = panelsFit < (inspecting ? 2 : 1);
  // Opening the dock or help closes the inspector, so an inspector open here was opened last.
  const yields = cramped && inspecting;
  const openStart = () => {
    if (yields) closeInspector();
  };
  const setCollapsed = (next: boolean) => {
    setSaved(next);
    setOpenedByHand(!next && cramped);
    if (!next) openStart();
  };

  const collapsed = saved || (cramped && (inspecting || !openedByHand));
  return { rootRef, yields, openStart, collapsed, setCollapsed };
};
