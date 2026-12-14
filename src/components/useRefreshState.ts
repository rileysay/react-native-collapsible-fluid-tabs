import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import { runOnUISync } from 'react-native-worklets';

import type { InternalTabsContextValue, PullDownBehavior } from '../types';
import { clampTabIndex } from '../utils/paging';
import type { RefreshTabState } from '../utils/refresh';

type RefreshConfig = Parameters<
  InternalTabsContextValue['reportRefreshConfig']
>[1];

/** Keep callbacks on the React Native thread and expose just their state to the pan. */
export function useRefreshState(
  activeIndex: SharedValue<number>,
  tabCount: number,
  pullDownBehavior: PullDownBehavior
) {
  const usesCustomPull =
    Platform.OS === 'android' && pullDownBehavior === 'stretch';
  const usesCustomPullSV = useSharedValue(usesCustomPull);
  useEffect(() => {
    usesCustomPullSV.value = usesCustomPull;
  }, [usesCustomPull, usesCustomPullSV]);

  const refreshConfigs = useRef<RefreshConfig[]>([]);
  const refreshingHold = useSharedValue(false);
  const refreshStates = useSharedValue<RefreshTabState[]>(
    Array.from({ length: tabCount }, () => ({
      canRefresh: false,
      refreshing: false,
      pending: false,
    }))
  );
  const isPulling = useSharedValue(false);

  const reportRefreshConfig = useCallback(
    (index: number, config: RefreshConfig) => {
      refreshConfigs.current[index] = config;
      const canRefresh = typeof config?.onRefresh === 'function';
      const nowRefreshing = !!config?.refreshing;
      // Native SharedValue setters are queued. Reading and replacing this
      // array on RN can lose registrations from sibling layout effects, or a
      // pending request set by a UI gesture. Reconcile the whole update on UI.
      const applyConfig = () => {
        'worklet';
        const next = [...refreshStates.value];
        const wasRefreshing = !!next[index]?.refreshing;
        next[index] = { canRefresh, refreshing: nowRefreshing, pending: false };
        refreshStates.value = next;
        if (index === clampTabIndex(activeIndex.value, tabCount)) {
          if (!nowRefreshing) refreshingHold.value = false;
          else if (!wasRefreshing) refreshingHold.value = true;
        }
      };
      if (Platform.OS === 'web') applyConfig();
      else runOnUISync(applyConfig);
    },
    [tabCount, activeIndex, refreshingHold, refreshStates]
  );

  const triggerActiveRefresh = useCallback(
    (index: number) => {
      // Preserve the originating tab across the asynchronous UI -> RN handoff.
      const config = refreshConfigs.current[index];
      if (config?.onRefresh && !config.refreshing) {
        // The adapter always reports again after the callback's React commit,
        // including when `refreshing` remains false or the callback throws.
        config.onRefresh();
      } else {
        // The control may have changed between the UI release and RN handoff.
        reportRefreshConfig(index, config ?? null);
      }
    },
    [reportRefreshConfig]
  );

  return {
    usesCustomPull,
    usesCustomPullSV,
    refreshingHold,
    refreshStates,
    isPulling,
    reportRefreshConfig,
    triggerActiveRefresh,
  };
}

export type RefreshState = ReturnType<typeof useRefreshState>;
