import { mobile } from "./dom.ts";
import { menuMask } from "./feedback-menu.ts";
import {
  type Item,
  nativeBackground,
  tonalBackground,
  nativeActions,
  legacyActions,
  keyboardAttribute,
} from "./feedback-card.ts";
const hiddenActions =
  ":is(.ytThumbnailHoverOverlayToggleActionsViewModelHidden,.ytThumbnailHoverOverlayToggleActionsViewModelHiddenGated)";
const surfaceClasses = [
  nativeBackground,
  tonalBackground,
  "ytSpecButtonShapeNextEnableBackdropFilterExperiment",
  "ytSpecButtonShapeNextEnableLightTouchResponse",
];
const nativeSurface = `button:is(.${nativeBackground},.${tonalBackground})`;
export type HorizontalBounds = {
  left: number;
  right: number;
  clippers: readonly Element[];
};
const actionSize = mobile ? 44 : 32;
const actionGap = mobile ? 8 : 4;
const iconSize = mobile ? 28 : 24;
const panelPadding = mobile ? 3 : 0;
const panelInset = 4;
const maxLabelWidth = 116;

export const styles = `
  .ytt-feedback-card{position:relative!important${mobile ? ";isolation:isolate" : ""}}
  .ytt-feedback{position:absolute;z-index:8;display:flex;flex-direction:column;gap:${String(actionGap)}px;opacity:0;visibility:hidden;pointer-events:none}
  .ytt-feedback[hidden]{display:none!important}
  .ytt-feedback-row{flex-direction:row}
  .ytt-feedback-compact>.ytt-action:first-child{display:none!important}
  .ytt-feedback:not(.ytt-feedback-row){align-items:flex-end}
  [${keyboardAttribute}] .ytt-feedback{visibility:visible}
  .ytt-feedback-card:hover:not(:has(.ytt-feedback-thumbnail:hover))>.ytt-feedback,
  .ytt-feedback-card:has(.ytt-feedback-thumbnail:hover):not(:has(${nativeActions}${hiddenActions}))>.ytt-feedback,
  .ytt-feedback-card:has(${nativeActions}:hover)>.ytt-feedback,
  .ytt-feedback-card:focus-within>.ytt-feedback,.ytt-feedback:hover{opacity:1;visibility:visible;--ytt-feedback-hit:auto}
  .ytt-feedback-card:has(>.ytt-feedback:hover,${nativeActions}:hover) ${nativeActions}${hiddenActions}{opacity:1;visibility:visible}
  .ytt-feedback-card:has(>.ytt-feedback:hover) ${legacyActions}:not([hidden]){opacity:1;visibility:visible}
  ${mobile ? `.ytt-feedback{opacity:1;visibility:visible;--ytt-feedback-hit:auto;padding:${String(panelPadding)}px;pointer-events:auto}` : "@media(hover:none),(pointer:coarse){.ytt-feedback{opacity:1;visibility:visible;--ytt-feedback-hit:auto}}"}
  button.ytt-action{position:relative;box-sizing:border-box;display:grid;place-items:center;width:${String(actionSize)}px;height:${String(actionSize)}px;padding:0;border:0;border-radius:50%;color:var(--yt-spec-static-white,#fff);cursor:pointer;pointer-events:var(--ytt-feedback-hit,none)}
  button.ytt-action[hidden]{display:none!important}
  button.ytt-action[aria-disabled=true]{cursor:default}
  :where(button.ytt-action){background-color:rgba(0,0,0,.3)}
  :where(button.ytt-action:hover,button.ytt-action:active){background-color:rgba(40,40,40,.4)}
  button.ytt-action:focus-visible{outline:2px solid var(--yt-spec-static-white,#fff);outline-offset:2px;box-shadow:0 0 0 2px #171717}
  .ytt-action svg{width:${String(iconSize)}px;height:${String(iconSize)}px;fill:currentColor;pointer-events:none}
  button.ytt-action:not(:has(svg)){min-width:var(--ytt-label-width);border-radius:12px;padding:2px 6px;font:500 11px/1.1 Roboto,Arial,sans-serif;white-space:normal;overflow-wrap:anywhere;overflow:hidden;background-color:rgba(0,0,0,.68)}
  .ytt-action[data-unavailable]:has(svg)::after{content:attr(title);position:absolute;inset-inline-end:calc(100% + 6px);padding:4px 8px;border-radius:4px;background:var(--yt-spec-tooltip-background,#212121);color:#fff;font:400 12px Roboto,Arial,sans-serif;white-space:nowrap}
  [${menuMask}]{opacity:0!important;pointer-events:none!important}
`;

function clipBounds(
  element: Element | null,
  viewport: number,
  cache: Map<Element, HorizontalBounds>,
): HorizontalBounds {
  if (
    element === null ||
    element === document.body ||
    element === document.documentElement
  )
    return { left: 0, right: viewport, clippers: [] };
  const cached = cache.get(element);
  if (cached !== undefined) return cached;
  const outer = clipBounds(element.parentElement, viewport, cache);
  let bounds = outer;
  if (
    getComputedStyle(element).overflowX !== "visible" &&
    element.getClientRects().length > 0
  ) {
    const left = element.getBoundingClientRect().left + element.clientLeft;
    bounds = {
      left: Math.max(outer.left, left),
      right: Math.min(outer.right, left + element.clientWidth),
      clippers: [...outer.clippers, element],
    };
  }
  cache.set(element, bounds);
  return bounds;
}

function panelSize(item: Item, visibleWidth: number, image: DOMRect) {
  const shortSide = actionSize + 2 * panelPadding;
  const step = actionSize + actionGap;
  const fullStack = shortSide + step * (item.actionCount - 1);
  const compact =
    item.actionCount > 1 &&
    item.panel.firstElementChild?.hasAttribute("hidden") !== true &&
    Math.max(visibleWidth, image.height) < fullStack;
  const stack = compact ? fullStack - step : fullStack;
  const horizontal = image.height < stack;
  const height = horizontal ? shortSide : stack;
  const labels = [...item.panel.children].filter(
    (button, index) =>
      (!compact || index !== 0) &&
      !button.hasAttribute("hidden") &&
      button.firstElementChild === null,
  ).length;
  const columns = horizontal ? labels : Math.min(1, labels);
  const minimum = horizontal ? stack : shortSide;
  const extra =
    columns > 0
      ? Math.max(
          0,
          Math.min(
            maxLabelWidth - actionSize,
            Math.floor((visibleWidth - minimum - 2 * panelInset) / columns),
          ),
        )
      : 0;
  const width = minimum + extra * columns;

  return { width, height, compact, horizontal, extra };
}
export function measure(
  item: Item,
  viewport: number,
  clips: Map<Element, HorizontalBounds>,
  clippers: Set<Element>,
) {
  if (item.actionCount === 0 || item.anchor.closest("[hidden]") !== null)
    return;
  const { surface, element: origin, anchor } = item;
  const imageClip = clipBounds(surface.parentElement, viewport, clips);
  const panelClip = clipBounds(origin, viewport, clips);
  for (const element of imageClip.clippers) clippers.add(element);
  for (const element of panelClip.clippers) clippers.add(element);
  if (getComputedStyle(surface).visibility === "hidden") return;
  const image = surface.getBoundingClientRect();
  const visibleLeft = Math.max(image.left, imageClip.left, panelClip.left);
  const visibleRight = Math.min(image.right, imageClip.right, panelClip.right);
  const visibleWidth = visibleRight - visibleLeft;

  const { width, height, compact, horizontal, extra } = panelSize(
    item,
    visibleWidth,
    image,
  );
  if (visibleWidth < width || image.height < height) return;
  const originBox = origin.getBoundingClientRect();
  const rtl = getComputedStyle(origin).direction === "rtl";
  const insetX = Math.min(panelInset, (visibleWidth - width) / 2);
  const insetY = Math.min(panelInset, (image.height - height) / 2);
  const left = visibleLeft + insetX;
  const right = visibleRight - width - insetX;
  const top = image.top + insetY;
  const bottom = image.bottom - height - insetY;
  const surfaceButton = anchor.querySelector(
    `${nativeActions} ${nativeSurface}`,
  );
  const surfaceContainer =
    surfaceButton?.closest(nativeActions) ??
    anchor.querySelector(nativeActions);
  const classes =
    surfaceButton !== null
      ? surfaceClasses.filter((name) => surfaceButton.classList.contains(name))
      : [tonalBackground];
  const native = [
    ...anchor.querySelectorAll(`${nativeActions} button,${legacyActions}`),
  ]
    .map((button) => button.getBoundingClientRect())
    .filter(
      (box) =>
        box.width > 0 &&
        box.height > 0 &&
        box.top < image.bottom &&
        box.bottom > image.top,
    );
  for (const x of rtl ? [left, right] : [right, left]) {
    let y = top;
    for (const box of native
      .filter((box) => x < box.right && x + width > box.left)
      .sort((a, b) => a.top - b.top)) {
      if (y + height + panelInset <= box.top) break;
      if (y < box.bottom + panelInset) y = box.bottom + panelInset;
    }
    if (y <= bottom)
      return {
        left: `${String(x - originBox.left - origin.clientLeft)}px`,
        top: `${String(y - originBox.top - origin.clientTop)}px`,
        horizontal,
        compact,
        labelWidth: extra > 0 ? `${String(actionSize + extra)}px` : "",
        classes,
        surfaceContainer,
      };
  }
  return undefined;
}

export function positionPanel(
  { panel, anchor }: Item,
  position: ReturnType<typeof measure>,
): void {
  const hidden = position == null;
  if (
    hidden &&
    panel.contains(document.activeElement) &&
    anchor.getClientRects().length > 0
  )
    anchor.focus({ preventScroll: true });
  if (panel.hidden !== hidden) panel.hidden = hidden;
  if (position == null) return;
  if (position.compact && panel.firstElementChild === document.activeElement)
    anchor.focus({ preventScroll: true });
  panel.classList.toggle("ytt-feedback-compact", position.compact);
  panel.classList.toggle("ytt-feedback-row", position.horizontal);
  if (panel.style.getPropertyValue("--ytt-label-width") !== position.labelWidth)
    panel.style.setProperty("--ytt-label-width", position.labelWidth);
  if (panel.style.left !== position.left) panel.style.left = position.left;
  if (panel.style.top !== position.top) panel.style.top = position.top;
  for (const button of panel.children)
    for (const name of surfaceClasses)
      button.classList.toggle(name, position.classes.includes(name));
}
