import type { ComponentType } from 'react';
import { UIManager } from 'react-native';
import Animated from 'react-native-reanimated';

import HostNativeComponent from '../specs/CollapsibleFluidTabsHostNativeComponent';
import PageNativeComponent from '../specs/CollapsibleFluidTabsPageNativeComponent';
import type { HeaderHostProps, HeaderPageProps } from './nativeHeaderViews';

// Expo Go, and an app built before the library was installed, has neither
// view. Rendering one anyway shows a red box in development and logs an error
// in every build, so a container only uses them once the app says it has them.
function isInBuild(name: string) {
  try {
    return UIManager.hasViewManagerConfig(name);
  } catch {
    return false;
  }
}

export const available: boolean =
  isInBuild('CollapsibleFluidTabsHost') &&
  isInBuild('CollapsibleFluidTabsPage');

// Animated, so the page index and paging flag reach the host from the UI
// thread without a React render.
export const Host: ComponentType<HeaderHostProps> | null =
  Animated.createAnimatedComponent(HostNativeComponent);
export const Page: ComponentType<HeaderPageProps> | null = PageNativeComponent;
