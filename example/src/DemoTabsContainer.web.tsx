import { forwardRef, useCallback, useEffect, useRef } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Tabs,
  type HeaderRenderProps,
  type TabBarRenderProps,
  type TabsRef,
} from 'react-native-collapsible-fluid-tabs';
import type { DemoTabsContainerProps } from './DemoTabsContainer';
import { connectDemoRefresh } from './demoRefresh.web';

const css = `
.demo-refresh-preview { display: flex; flex: 1; flex-direction: column; min-height: 0; width: 100%; position: relative; overflow: hidden; --demo-refresh-pull: 0px; --demo-refresh-duration: 0ms; --demo-refresh-opacity: 0; }
.demo-refresh-preview [data-fluid-tabs-page]:not([aria-hidden="true"]) { translate: 0 var(--demo-refresh-pull); transition: translate var(--demo-refresh-duration) cubic-bezier(.2,.8,.2,1); }
.demo-refresh-preview[data-demo-refresh-mode="stretch"] [data-demo-refresh-header],
.demo-refresh-preview[data-demo-refresh-mode="stretch"] [data-demo-refresh-tabs] { translate: 0 var(--demo-refresh-pull); transition: translate var(--demo-refresh-duration) cubic-bezier(.2,.8,.2,1); }
.demo-refresh-preview [data-demo-refresh-tabs] { position: absolute; inset: 0 0 auto; }
.demo-refresh-preview[data-refresh-state="pulling"], .demo-refresh-preview[data-refresh-state="armed"] { cursor: grabbing; user-select: none; }
.demo-refresh-indicator { position: absolute; top: var(--demo-refresh-top, 0px); left: 0; right: 0; height: 22px; display: flex; justify-content: center; pointer-events: none; z-index: 50; color: #737373; opacity: var(--demo-refresh-opacity); translate: 0 calc(var(--demo-refresh-pull) / 2 + var(--demo-refresh-reveal, 0px) - 11px); transition: translate var(--demo-refresh-duration) cubic-bezier(.2,.8,.2,1), opacity 120ms; }
.demo-refresh-indicator svg { width: 22px; height: 22px; transform: rotate(var(--demo-refresh-rotation, 0deg)); }
.demo-refresh-preview[data-refresh-state="refreshing"] .demo-refresh-indicator svg { animation: demo-refresh-spin .75s linear infinite; }
.demo-refresh-status { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
@keyframes demo-refresh-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .demo-refresh-preview { --demo-refresh-duration: 0ms !important; } .demo-refresh-indicator, .demo-refresh-indicator svg { transition: none; animation: none !important; } }
`;

/** Illustrates native refresh in the browser without changing the library. */
export const DemoTabsContainer = forwardRef<TabsRef, DemoTabsContainerProps>(
  function DemoTabsContainerInner({ demoRefresh, ...props }, ref) {
    const { top: safeAreaTop } = useSafeAreaInsets();
    const root = useRef<HTMLDivElement>(null);
    const control = useRef<ReturnType<typeof connectDemoRefresh> | null>(null);
    const { refreshing, onRefresh } = demoRefresh;
    const {
      index,
      pullDownBehavior = 'static',
      renderHeader,
      renderTabBar,
    } = props;
    const refreshingRef = useRef(refreshing);

    useEffect(() => {
      refreshingRef.current = refreshing;
      control.current?.setRefreshing(refreshing);
    }, [refreshing]);

    useEffect(() => {
      if (!root.current) return undefined;
      const connected = connectDemoRefresh(root.current, {
        stretch: pullDownBehavior === 'stretch',
        refreshing: refreshingRef.current,
        safeAreaTop,
        onRefresh,
      });
      control.current = connected;
      return () => {
        connected.destroy();
        control.current = null;
      };
    }, [index, onRefresh, pullDownBehavior, safeAreaTop]);

    const header = useCallback(
      (values: HeaderRenderProps) => (
        <div data-demo-refresh-header="">{renderHeader?.(values)}</div>
      ),
      [renderHeader]
    );
    const tabBar = useCallback(
      (values: TabBarRenderProps) => (
        <div data-demo-refresh-tabs="">
          {renderTabBar ? (
            renderTabBar(values)
          ) : (
            <Tabs.DefaultTabBar {...values} />
          )}
        </div>
      ),
      [renderTabBar]
    );

    return (
      <div
        ref={root}
        className="demo-refresh-preview"
        data-demo-refresh-mode={pullDownBehavior}
        data-refresh-state="idle"
      >
        <style>{css}</style>
        <Tabs.Container
          {...props}
          ref={ref}
          renderHeader={renderHeader ? header : undefined}
          renderTabBar={tabBar}
        />
        <div className="demo-refresh-indicator" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none">
            <circle
              cx="12"
              cy="12"
              r="9"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray="42 15"
            />
          </svg>
        </div>
        <span
          className="demo-refresh-status"
          data-demo-refresh-status=""
          role="status"
          aria-live="polite"
        />
      </div>
    );
  }
);
