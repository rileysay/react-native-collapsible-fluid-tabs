import { forwardRef } from 'react';
import {
  Tabs,
  type ContainerProps,
  type TabsRef,
} from 'react-native-collapsible-fluid-tabs';

export type DemoRefreshState = {
  refreshing: boolean;
  onRefresh: () => void;
};

export type DemoTabsContainerProps = ContainerProps & {
  demoRefresh: DemoRefreshState;
};

// Native examples keep the library's native refresh controls. Only the web
// counterpart uses demoRefresh to illustrate the two pull behaviours.
export const DemoTabsContainer = forwardRef<TabsRef, DemoTabsContainerProps>(
  function DemoTabsContainerInner(props, ref) {
    return <Tabs.Container {...props} ref={ref} />;
  }
);
