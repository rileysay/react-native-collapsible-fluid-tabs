import type { ComponentType } from 'react';
import type { ViewProps } from 'react-native';

/** What the host is told about the pager, through animated props. */
export type HeaderHostState = { activePageIndex: number; paging: boolean };
export type HeaderHostProps = ViewProps & {
  animatedProps?: Partial<HeaderHostState>;
};
export type HeaderPageProps = ViewProps & { pageIndex: number };

// The native views behind nativeHeaderScroll are iOS only (see
// nativeHeaderViews.ios.ts). Android and web have none, so their containers
// keep the header they already draw.
export const Host: ComponentType<HeaderHostProps> | null = null;
export const Page: ComponentType<HeaderPageProps> | null = null;
export const available: boolean = false;
