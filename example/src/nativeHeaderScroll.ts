/**
 * What the examples' containers with a header pass as `nativeHeaderScroll`,
 * for comparing the two ways iOS draws the header. True matches the library's
 * default: the header is drawn once, above the pages. False shows the
 * fallback: a copy of the header inside each tab's list. Android, web, and an
 * iOS build made without the library's native views draw the header the same
 * either way.
 */
export const NATIVE_HEADER_SCROLL = true;
