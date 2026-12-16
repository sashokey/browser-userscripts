import { mobile } from "./dom.ts";
export const cardSelector = mobile
  ? "yt-lockup-view-model,ytm-video-with-context-renderer,ytm-compact-video-renderer"
  : "yt-lockup-view-model,ytd-video-renderer,ytd-compact-video-renderer,ytd-grid-video-renderer,ytd-rich-item-renderer";
export const desktopFeed = "ytd-page-manager,#page-manager";
export const mobileTop = "ytm-mobile-topbar-renderer";
export const mobileBars = `${mobileTop},ytm-pivot-bar-renderer`;
export const thumbnail =
  'a.ytLockupViewModelContentImage,a#thumbnail,a.media-item-thumbnail-container,a[href^="/watch?v="]:has(img)';
export const picture = "yt-thumbnail-view-model,ytd-thumbnail";
export const nativeActions =
  "yt-thumbnail-hover-overlay-toggle-actions-view-model";
export const legacyActions = "ytd-thumbnail-overlay-toggle-button-renderer";
export const staticThumbnail = `${nativeActions},${legacyActions},yt-collection-thumbnail-view-model`;
export const nativeBackground =
  "ytThumbnailHoverOverlayToggleActionsViewModelOverlayBackground";
export const tonalBackground = "ytSpecButtonShapeNextTonal";
export const previewId = "video-preview";
export const previewHost = `#${previewId}`;
export const previewTag = "ytd-video-preview";
export const previewActive = "ytdVideoPreviewActive";
export const activePreview = `${previewTag}.${previewActive}`;
export const keyboardAttribute = "data-ytt-feedback-keyboard";
export const historyRenderer =
  'ytd-browse[page-subtype="history"],ytm-browse[page-subtype="history"]';
export const ignored =
  "ytd-ad-slot-renderer,ytd-promoted-sparkles-web-renderer,ytm-promoted-sparkles-web-renderer,ytd-display-ad-renderer,ytm-display-ad-renderer";

export type Item = {
  element: Element;
  anchor: HTMLAnchorElement;
  href: string;
  surface: Element;
  panel: HTMLDivElement;
  clippers: Set<Element>;
  actionCount: number;
  nativeSurface?: { container: Element; observer: MutationObserver };
};
