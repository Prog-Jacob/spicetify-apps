import { toggleInSet } from '@shared/lib';
import { useMemo, useCallback } from 'react';
import { ALL_NODE_TYPES } from '../constants';
import type { NodeType } from '../types/graph';
import { setCodec, usePersistentState } from '@shared/hooks';
import { FOLLOW_GROUPS, type FollowGroup } from '../graph/follows';

const TYPES_CODEC = setCodec(ALL_NODE_TYPES);
const FOLLOW_GROUPS_CODEC = setCodec(FOLLOW_GROUPS);

export type LensKey = 'sizeByDegree' | 'colorByCluster' | 'showCollaborations' | 'connectedOnly';
export type Lenses = Record<LensKey, boolean>;

export const useGraphControls = () => {
  const [visibleTypes, setVisibleTypes] = usePersistentState(
    'visibleTypes',
    new Set(ALL_NODE_TYPES),
    TYPES_CODEC,
  );
  const toggleType = useCallback(
    (type: NodeType) => setVisibleTypes((prev) => toggleInSet(prev, type)),
    [setVisibleTypes],
  );

  const [sizeByDegree, setSizeByDegree] = usePersistentState('sizeByDegree', false);
  const [colorByCluster, setColorByCluster] = usePersistentState('colorByCluster', false);
  const [showCollaborations, setShowCollaborations] = usePersistentState(
    'showCollaborations',
    false,
  );
  const [connectedOnly, setConnectedOnly] = usePersistentState('connectedOnly', false);
  const lenses = useMemo<Lenses>(
    () => ({ sizeByDegree, colorByCluster, showCollaborations, connectedOnly }),
    [sizeByDegree, colorByCluster, showCollaborations, connectedOnly],
  );
  const toggleLens = useCallback(
    (key: LensKey) =>
      ({
        sizeByDegree: setSizeByDegree,
        colorByCluster: setColorByCluster,
        showCollaborations: setShowCollaborations,
        connectedOnly: setConnectedOnly,
      })[key]((on) => !on),
    [setSizeByDegree, setColorByCluster, setShowCollaborations, setConnectedOnly],
  );

  const [since, setSince] = usePersistentState('since', 0);
  const [hiddenGroups, setHiddenGroups] = usePersistentState(
    'hiddenGroups',
    new Set<FollowGroup>(),
    FOLLOW_GROUPS_CODEC,
  );
  const toggleGroup = useCallback(
    (group: FollowGroup) => setHiddenGroups((prev) => toggleInSet(prev, group)),
    [setHiddenGroups],
  );

  const resetFilters = useCallback(() => {
    setVisibleTypes(new Set(ALL_NODE_TYPES));
    setSince(0);
    setConnectedOnly(false);
  }, [setVisibleTypes, setSince, setConnectedOnly]);

  const filtersActive = visibleTypes.size !== ALL_NODE_TYPES.length || since > 0 || connectedOnly;

  return {
    visibleTypes,
    toggleType,
    lenses,
    toggleLens,
    since,
    setSince,
    hiddenGroups,
    toggleGroup,
    resetFilters,
    filtersActive,
  };
};

export type GraphControls = ReturnType<typeof useGraphControls>;
