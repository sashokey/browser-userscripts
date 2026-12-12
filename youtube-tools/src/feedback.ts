import {
  activation,
  app,
  mobile,
  navigation,
  previewOriginAttribute,
  svg,
  visible,
} from "./dom.ts";
import { message } from "./language.ts";
import { feedbackIcons } from "./feedback-icons.ts";
import {
  actions,
  activeRoute,
  availableActions,
  createFeedbackMenu,
  menuMask,
} from "./feedback-menu.ts";

const cardSelector = mobile
  ? "yt-lockup-view-model,ytm-video-with-context-renderer,ytm-compact-video-renderer"
  : "yt-lockup-view-model,ytd-video-renderer,ytd-compact-video-renderer,ytd-grid-video-renderer,ytd-rich-item-renderer";
const desktopFeed = "ytd-page-manager,#page-manager";
const mobileTop = "ytm-mobile-topbar-renderer";
const mobileBars = `${mobileTop},ytm-pivot-bar-renderer`;
const thumbnail =
  'a.ytLockupViewModelContentImage,a#thumbnail,a.media-item-thumbnail-container,a[href^="/watch?v="]:has(img)';
const picture = "yt-thumbnail-view-model,ytd-thumbnail";
const nativeActions = "yt-thumbnail-hover-overlay-toggle-actions-view-model";
const legacyActions = "ytd-thumbnail-overlay-toggle-button-renderer";
const hiddenActions =
  ":is(.ytThumbnailHoverOverlayToggleActionsViewModelHidden,.ytThumbnailHoverOverlayToggleActionsViewModelHiddenGated)";
const nativeBackground =
  "ytThumbnailHoverOverlayToggleActionsViewModelOverlayBackground";
const tonalBackground = "ytSpecButtonShapeNextTonal";
const surfaceClasses = [
  nativeBackground,
  tonalBackground,
  "ytSpecButtonShapeNextEnableBackdropFilterExperiment",
  "ytSpecButtonShapeNextEnableLightTouchResponse",
];
const nativeSurface = `button:is(.${nativeBackground},.${tonalBackground})`;
const previewHost = "#video-preview";
const previewTag = "ytd-video-preview";
const previewActive = "ytdVideoPreviewActive";
const activePreview = `${previewTag}.${previewActive}`;
const loaderActive = "ytdVideoPreviewLoaderActive";
const loaderContainer = ".ytdVideoPreviewLoaderVideoPreviewContainer";
const previewContainer = `${previewTag},ytd-video-preview-loader,${loaderContainer}`;
const previewControls = "ytm-mute-button,ytm-closed-captioning-button";
const keyboardAttribute = "data-ytt-feedback-keyboard";
const historyRenderer =
  'ytd-browse[page-subtype="history"],ytm-browse[page-subtype="history"]';
const ignored =
  "ytd-ad-slot-renderer,ytd-promoted-sparkles-web-renderer,ytm-promoted-sparkles-web-renderer,ytd-display-ad-renderer,ytm-display-ad-renderer";

type Item = {
  element: Element;
  anchor: HTMLAnchorElement;
  href: string;
  surface: Element;
  panel: HTMLDivElement;
  clippers: Set<Element>;
  actionCount: number;
  nativeSurface?: { container: Element; observer: MutationObserver };
};
type PreviewOrigin = { item: Item; href: string };
type Hovered = PreviewOrigin & { gesture: symbol };
type Preview = PreviewOrigin & { target: HTMLElement };
type Ownership = Hovered & { ended: boolean };
type HorizontalBounds = {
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

const styles = `
  .ytt-feedback-card{position:relative!important${mobile ? ";isolation:isolate" : ""}}
  .ytt-feedback{position:absolute;z-index:8;display:flex;flex-direction:column;gap:${actionGap}px;opacity:0;visibility:hidden;pointer-events:none}
  .ytt-feedback[hidden]{display:none!important}
  .ytt-feedback-row{flex-direction:row}
  .ytt-feedback-compact>.ytt-action:first-child{display:none!important}
  .ytt-feedback:not(.ytt-feedback-row){align-items:flex-end}
  [${keyboardAttribute}] .ytt-feedback{visibility:visible}
  .ytt-feedback-card:hover:not(:has(.ytt-feedback-thumbnail:hover))>.ytt-feedback,
  .ytt-feedback-card:has(.ytt-feedback-thumbnail:hover):not(:has(${nativeActions}${hiddenActions}))>.ytt-feedback,
  .ytt-feedback-card:has(${nativeActions}:hover)>.ytt-feedback,
  .ytt-feedback-card:focus-within>.ytt-feedback,.ytt-feedback:hover,.ytt-feedback-preview{opacity:1;visibility:visible;--ytt-feedback-hit:auto}
  .ytt-feedback-card:has(>.ytt-feedback:hover,${nativeActions}:hover) ${nativeActions}${hiddenActions}{opacity:1;visibility:visible}
  .ytt-feedback-card:has(>.ytt-feedback:hover) ${legacyActions}:not([hidden]){opacity:1;visibility:visible}
  ${mobile ? `.ytt-feedback{opacity:1;visibility:visible;--ytt-feedback-hit:auto;padding:${panelPadding}px;pointer-events:auto}` : "@media(hover:none),(pointer:coarse){.ytt-feedback{opacity:1;visibility:visible;--ytt-feedback-hit:auto}}"}
  button.ytt-action{position:relative;box-sizing:border-box;display:grid;place-items:center;width:${actionSize}px;height:${actionSize}px;padding:0;border:0;border-radius:50%;color:var(--yt-spec-static-white,#fff);cursor:pointer;pointer-events:var(--ytt-feedback-hit,none)}
  button.ytt-action[hidden]{display:none!important}
  :where(button.ytt-action){background-color:rgba(0,0,0,.3)}
  :where(button.ytt-action:hover,button.ytt-action:active){background-color:rgba(40,40,40,.4)}
  button.ytt-action:focus-visible{outline:2px solid var(--yt-spec-static-white,#fff);outline-offset:2px;box-shadow:0 0 0 2px #171717}
  .ytt-action svg{width:${iconSize}px;height:${iconSize}px;fill:currentColor;pointer-events:none}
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
    !element ||
    element === document.body ||
    element === document.documentElement
  )
    return { left: 0, right: viewport, clippers: [] };
  const cached = cache.get(element);
  if (cached) return cached;
  const outer = clipBounds(element.parentElement, viewport, cache);
  let bounds = outer;
  if (
    getComputedStyle(element).overflowX !== "visible" &&
    element.getClientRects().length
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

function measure(
  item: Item,
  viewport: number,
  origin: Element,
  clips: Map<Element, HorizontalBounds>,
  clippers: Set<Element>,
  preview?: HTMLElement,
) {
  const surface = preview ?? item.surface;
  const imageClip = clipBounds(surface.parentElement, viewport, clips);
  const panelClip = clipBounds(origin, viewport, clips);
  for (const element of imageClip.clippers) clippers.add(element);
  for (const element of panelClip.clippers) clippers.add(element);
  if (!item.actionCount || item.anchor.closest("[hidden]")) return;
  if (getComputedStyle(surface).visibility === "hidden") return;
  const image = surface.getBoundingClientRect();
  const visibleLeft = Math.max(image.left, imageClip.left, panelClip.left);
  const visibleRight = Math.min(image.right, imageClip.right, panelClip.right);
  const visibleWidth = visibleRight - visibleLeft;
  const shortSide = actionSize + 2 * panelPadding;
  const step = actionSize + actionGap;
  const fullStack = shortSide + step * (item.actionCount - 1);
  const compact =
    item.actionCount > 1 &&
    !item.panel.firstElementChild?.hasAttribute("hidden") &&
    Math.max(visibleWidth, image.height) < fullStack;
  const stack = compact ? fullStack - step : fullStack;
  const horizontal = image.height < stack;
  const height = horizontal ? shortSide : stack;
  const labels = [...item.panel.children].filter(
    (button, index) =>
      (!compact || index !== 0) &&
      !button.hasAttribute("hidden") &&
      !button.firstElementChild,
  ).length;
  const columns = horizontal ? labels : Math.min(1, labels);
  const minimum = horizontal ? stack : shortSide;
  const extra = columns
    ? Math.max(
        0,
        Math.min(
          maxLabelWidth - actionSize,
          Math.floor((visibleWidth - minimum - 2 * panelInset) / columns),
        ),
      )
    : 0;
  const width = minimum + extra * columns;
  if (visibleWidth < width || image.height < height) return;
  const originBox = origin.getBoundingClientRect();
  const rtl = getComputedStyle(origin).direction === "rtl";
  const insetX = Math.min(panelInset, (visibleWidth - width) / 2);
  const insetY = Math.min(panelInset, (image.height - height) / 2);
  const left = visibleLeft + insetX;
  const right = visibleRight - width - insetX;
  const top = image.top + insetY;
  const bottom = image.bottom - height - insetY;
  const source = preview ?? item.anchor;
  const surfaceButton = source.querySelector(
    `${nativeActions} ${nativeSurface}`,
  );
  const surfaceContainer =
    surfaceButton?.closest(nativeActions) ??
    source.querySelector(nativeActions);
  const classes = surfaceButton
    ? surfaceClasses.filter((name) => surfaceButton.classList.contains(name))
    : [tonalBackground];
  const native = [
    ...(preview ?? item.anchor).querySelectorAll(
      preview
        ? `:is(${previewControls}) button`
        : `${nativeActions} button,${legacyActions}`,
    ),
  ]
    .map((button) => button.getBoundingClientRect())
    .filter(
      (box) =>
        box.width &&
        box.height &&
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
        left: `${x - originBox.left - origin.clientLeft}px`,
        top: `${y - originBox.top - origin.clientTop}px`,
        horizontal,
        compact,
        labelWidth: extra ? `${actionSize + extra}px` : "",
        classes,
        surfaceContainer,
      };
  }
}

function positionPanel(
  { panel, anchor }: Item,
  position: ReturnType<typeof measure>,
): void {
  const hidden = !position;
  if (
    hidden &&
    panel.contains(document.activeElement) &&
    anchor.getClientRects().length
  )
    anchor.focus({ preventScroll: true });
  if (panel.hidden !== hidden) panel.hidden = hidden;
  if (!position) return;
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

function movePanel(panel: HTMLDivElement, parent: Element): void {
  if (
    typeof parent.moveBefore === "function" &&
    panel.getRootNode({ composed: true }) ===
      parent.getRootNode({ composed: true })
  ) {
    parent.moveBefore(panel, null);
    return;
  }
  const active = document.activeElement;
  parent.append(panel);
  if (active instanceof HTMLElement && panel.contains(active))
    active.focus({ preventScroll: true });
}

export function feedback(): void {
  GM_addStyle(styles);
  app((root, signal) => {
    const items = new Map<Element, Item>();
    const renderIcon = feedbackIcons(signal, (action, path) => {
      const index = actions.indexOf(action);
      for (const item of items.values()) {
        item.panel.children.item(index)?.replaceChildren(svg(path));
        schedulePosition(item);
      }
    });
    const notices = new WeakMap<HTMLButtonElement, number>();
    const pendingPositions = new Set<Item>();
    const scrollPositions = new WeakMap<Element, number>();
    const changedScroll = new Set<Element>();
    const previewOwners = new WeakMap<HTMLElement, Ownership>();
    const visibleMobile = new Set<Item>();
    const observedMobileBars = new Set<Element>();
    let mobileFrame: number | undefined;
    const mobileBarChanges = mobile
      ? new MutationObserver(() => scheduleMobileClip())
      : undefined;
    const mobileThumbnails =
      mobile && typeof IntersectionObserver === "function"
        ? new IntersectionObserver((entries) => {
            for (const { target, isIntersecting } of entries) {
              const card = target.closest(cardSelector);
              const item = card && items.get(card);
              if (item?.surface !== target) continue;
              if (isIntersecting) visibleMobile.add(item);
              else if (visibleMobile.delete(item)) {
                item.panel.style.clipPath = "";
                for (const button of item.panel.querySelectorAll<HTMLButtonElement>(
                  "button[inert]",
                ))
                  button.inert = false;
              }
            }
            scheduleMobileClip();
          })
        : undefined;
    const clippedItems = new Map<Element, Set<Item>>();
    const clippingSizes =
      typeof ResizeObserver === "function"
        ? new ResizeObserver((entries) => {
            for (const { target } of entries)
              clippedItems.get(target)?.forEach(schedulePosition);
          })
        : undefined;
    let frame: number | undefined;
    const thumbnails =
      typeof ResizeObserver === "function"
        ? new ResizeObserver((entries) => {
            for (const { target, contentRect } of entries) {
              if (observedMobileBars.has(target)) {
                scheduleMobileClip();
                continue;
              }
              if (preview?.target === target) {
                schedulePosition(preview.item);
                continue;
              }
              const card = target.closest(cardSelector);
              const item = card && items.get(card);
              if (item?.surface !== target) continue;
              if (
                hovered?.item === item &&
                (!contentRect.width || !contentRect.height)
              )
                setHovered();
              schedulePosition(item);
            }
          })
        : undefined;
    let scope: Element | undefined;
    let route = location.href;
    let hovered: Hovered | undefined;
    let preview: Preview | undefined;
    let host: Element | null = null;
    let keyboardNavigation = false;
    const previewObserver = mobile
      ? undefined
      : new MutationObserver((records) => {
          let affected = false;
          for (const record of records) {
            const { target, addedNodes, removedNodes } = record;
            if (!(target instanceof Element)) continue;
            if (target === root)
              affected ||= [...addedNodes, ...removedNodes].some(
                (node) => node instanceof Element && node.matches(previewHost),
              );
            else if (target === host || target.closest(previewControls))
              affected = true;
            else if (target.matches(previewContainer)) {
              resetPreviewOwner(record, target);
              affected ||= !(
                target === preview?.target &&
                addedNodes.length === 1 &&
                addedNodes[0] === preview.item.panel &&
                !removedNodes.length
              );
            }
          }
          if (affected) syncPreview();
        });

    function resetPreviewOwner(record: MutationRecord, target: Element): void {
      if (record.attributeName === "class") {
        const old = record.oldValue?.split(/\s+/) ?? [];
        if (
          target instanceof HTMLElement &&
          target.matches(previewTag) &&
          old.includes(previewActive) !==
            target.classList.contains(previewActive)
        )
          endOwnership(target);
        if (
          !target.matches(loaderContainer) ||
          old.includes(loaderActive) === target.classList.contains(loaderActive)
        )
          return;
      } else if (record.attributeName === "style") {
        const hidden =
          /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse))\s*(?:!\s*important\s*)?(?:;|$)/i;
        if (
          !hidden.test(record.oldValue ?? "") &&
          !hidden.test(target.getAttribute("style") ?? "")
        )
          return;
      } else if (record.attributeName !== "hidden") {
        return;
      }
      if (target instanceof HTMLElement && target.matches(previewTag))
        endOwnership(target);
      for (const child of target.querySelectorAll<HTMLElement>(previewTag))
        endOwnership(child);
    }

    function endOwnership(target: HTMLElement): void {
      const owner = previewOwners.get(target);
      if (!owner || owner.ended) return;
      owner.ended = true;
      if (preview?.target === target) detachPreview();
    }

    function watchClipping(item: Item, next: Set<Element>): void {
      if (!clippingSizes) return;
      for (const element of item.clippers) {
        if (next.has(element)) continue;
        const entries = clippedItems.get(element);
        entries?.delete(item);
        if (!entries?.size) {
          clippingSizes.unobserve(element);
          clippedItems.delete(element);
        }
      }
      for (const element of next) {
        if (item.clippers.has(element)) continue;
        const entries = clippedItems.get(element);
        if (entries) entries.add(item);
        else {
          clippedItems.set(element, new Set([item]));
          clippingSizes.observe(element);
        }
      }
      item.clippers = next;
    }

    function watchMobileBars(next: readonly Element[]): void {
      if (
        next.length === observedMobileBars.size &&
        next.every((bar) => observedMobileBars.has(bar))
      )
        return;
      mobileBarChanges?.disconnect();
      for (const bar of observedMobileBars)
        if (!next.includes(bar)) thumbnails?.unobserve(bar);
      for (const bar of next) {
        if (!observedMobileBars.has(bar)) thumbnails?.observe(bar);
        mobileBarChanges?.observe(bar, {
          attributes: true,
          attributeFilter: ["class", "hidden", "style"],
        });
      }
      observedMobileBars.clear();
      next.forEach((bar) => observedMobileBars.add(bar));
    }

    function clipMobileControls(): void {
      mobileFrame = undefined;
      const nativeBars = [...root.querySelectorAll(mobileBars)];
      watchMobileBars(nativeBars);
      const bars = nativeBars
        .filter((bar) => {
          const { visibility, opacity } = getComputedStyle(bar);
          return visibility === "visible" && opacity !== "0";
        })
        .map((bar) => ({
          upper: bar.matches(mobileTop),
          box: bar.getBoundingClientRect(),
        }))
        .filter(({ box }) => box.width > 0 && box.height > 0);
      const masks = [...visibleMobile].map(({ panel, anchor }) => {
        const bounds = panel.getBoundingClientRect();
        let top = 0;
        let bottom = 0;
        for (const { upper, box } of bars) {
          if (
            bounds.right <= box.left ||
            bounds.left >= box.right ||
            bounds.bottom <= box.top ||
            bounds.top >= box.bottom
          )
            continue;
          if (upper) top = Math.max(top, box.bottom - bounds.top);
          else bottom = Math.max(bottom, bounds.bottom - box.top);
        }
        top = Math.min(top, bounds.height);
        bottom = Math.min(bottom, bounds.height - top);
        const clipped = top > 0 || bottom > 0;
        const buttons = [...panel.children]
          .filter((child) => child instanceof HTMLButtonElement)
          .map((button) => {
            const box = clipped ? button.getBoundingClientRect() : undefined;
            const inert = Boolean(
              box &&
              (box.bottom <= bounds.top + top ||
                box.top >= bounds.bottom - bottom),
            );
            return { button, inert };
          });
        return {
          panel,
          anchor,
          buttons,
          clip: clipped ? `inset(${top}px 0 ${bottom}px)` : "",
        };
      });
      for (const { panel, anchor, buttons, clip } of masks) {
        if (panel.style.clipPath !== clip) panel.style.clipPath = clip;
        for (const { button, inert } of buttons) {
          if (button.inert === inert) continue;
          if (inert && button === document.activeElement)
            anchor.focus({ preventScroll: true });
          button.inert = inert;
        }
      }
      if (
        typeof CSSTransition === "function" &&
        nativeBars.some((bar) =>
          bar
            .getAnimations()
            .some(
              (animation) =>
                animation instanceof CSSTransition &&
                animation.playState === "running",
            ),
        )
      )
        scheduleMobileClip();
    }

    function scheduleMobileClip(): void {
      if (visibleMobile.size)
        mobileFrame ??= window.requestAnimationFrame(clipMobileControls);
    }

    function setPosition(
      item: Item,
      position: ReturnType<typeof measure>,
    ): void {
      const container = position?.surfaceContainer ?? undefined;
      if (item.nativeSurface?.container !== container) {
        item.nativeSurface?.observer.disconnect();
        if (container) {
          const observer = new MutationObserver(() => schedulePosition(item));
          observer.observe(container, {
            attributes: true,
            attributeFilter: ["class"],
            subtree: true,
          });
          item.nativeSurface = { container, observer };
        } else {
          delete item.nativeSurface;
        }
      }
      positionPanel(item, position);
    }

    function positionBatch(): void {
      frame = undefined;
      for (const scroller of changedScroll) {
        if (!scope) break;
        const area = scroller.contains(scope) ? scope : scroller;
        if (!scope.contains(area)) continue;
        for (const card of area.querySelectorAll(".ytt-feedback-card")) {
          const item = items.get(card);
          if (item) pendingPositions.add(item);
        }
      }
      changedScroll.clear();
      const batch = [...pendingPositions];
      pendingPositions.clear();
      const viewport = document.documentElement.clientWidth;
      const clips = new Map<Element, HorizontalBounds>();
      const positions = batch.map((item) => {
        const target = preview?.item === item ? preview.target : undefined;
        const origin =
          target && item.panel.parentElement === target ? target : item.element;
        const clippers = new Set<Element>();
        return {
          item,
          clippers,
          position: measure(item, viewport, origin, clips, clippers, target),
        };
      });
      for (const { item, clippers, position } of positions) {
        watchClipping(item, clippers);
        setPosition(item, position);
      }
      scheduleMobileClip();
    }

    function schedulePosition(item: Item): void {
      if (signal.aborted) return;
      pendingPositions.add(item);
      frame ??= window.requestAnimationFrame(positionBatch);
    }

    function ownsPanel(item: Item): boolean {
      const parent = item.panel.parentElement;
      if (preview?.item !== item) return parent === item.element;
      return (
        preview.href === item.anchor.href &&
        (parent === item.element || parent === preview.target)
      );
    }

    function detachPreview(): void {
      if (!preview) return;
      const { item, target } = preview;
      preview = undefined;
      thumbnails?.unobserve(target);
      movePanel(item.panel, item.element);
      item.panel.classList.remove("ytt-feedback-preview");
      item.element.removeAttribute(previewOriginAttribute);
      schedulePosition(item);
    }

    function watchPreviewHost(): void {
      previewObserver?.disconnect();
      host = hovered ? root.querySelector(previewHost) : null;
      if (!hovered) return;
      previewObserver?.observe(root, { childList: true });
      if (host)
        previewObserver?.observe(host, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeOldValue: true,
          attributeFilter: ["class", "hidden", "style"],
        });
    }

    function setHovered(item?: Item): void {
      if (hovered?.item === item && hovered?.href === item?.anchor.href) return;
      hovered = item && { item, href: item.anchor.href, gesture: Symbol() };
      detachPreview();
      watchPreviewHost();
    }

    function syncPreview(): void {
      if (!hovered) return;
      const { item, href, gesture } = hovered;
      if (href !== item.anchor.href || !visible(item.anchor)) {
        setHovered();
        return;
      }
      if (root.querySelector(previewHost) !== host) watchPreviewHost();
      const target = host?.querySelector(activePreview);
      if (!(target instanceof HTMLElement) || target.closest("[hidden]")) {
        detachPreview();
        return;
      }
      if (!visible(target)) {
        endOwnership(target);
        return;
      }
      if (preview?.target !== target) {
        detachPreview();
        const owner = previewOwners.get(target);
        if (
          owner &&
          (owner.ended
            ? owner.gesture === gesture
            : owner.item !== item || owner.href !== href)
        )
          return;
        const image = item.surface.getBoundingClientRect();
        const box = target.getBoundingClientRect();
        const x = image.left + image.width / 2;
        const y = image.top + image.height / 2;
        if (x < box.left || x >= box.right || y < box.top || y >= box.bottom)
          return;
        preview = { item, target, href };
        item.element.setAttribute(previewOriginAttribute, "");
        previewOwners.set(target, { item, href, gesture, ended: false });
        thumbnails?.observe(target);
      }
      syncActions(item);
      const focused = document.activeElement;
      const keepCardOrder =
        keyboardNavigation ||
        item.element.contains(focused) ||
        (item.panel.contains(focused) &&
          Boolean(focused?.matches(":focus-visible")));
      const destination = keepCardOrder ? item.element : target;
      if (
        item.panel.parentElement !== destination ||
        !item.panel.classList.contains("ytt-feedback-preview")
      ) {
        const clippers = new Set<Element>();
        const position = measure(
          item,
          document.documentElement.clientWidth,
          destination,
          new Map(),
          clippers,
          target,
        );
        watchClipping(item, clippers);
        setPosition(item, position);
        item.panel.classList.add("ytt-feedback-preview");
        if (item.panel.parentElement !== destination)
          movePanel(item.panel, destination);
      } else {
        schedulePosition(item);
      }
    }

    function rename(button: HTMLButtonElement, text: string): void {
      button.title = text;
      button.setAttribute("aria-label", text);
      if (button.firstChild instanceof Text) button.firstChild.data = text;
    }

    function clearNotice(button: HTMLButtonElement): void {
      window.clearTimeout(notices.get(button));
      notices.delete(button);
      const title = button.dataset.unavailable;
      delete button.dataset.unavailable;
      if (title !== undefined) rename(button, title);
    }

    function unavailable(button: HTMLButtonElement): void {
      if (!button.isConnected) return;
      window.clearTimeout(notices.get(button));
      button.dataset.unavailable ??= button.title;
      rename(button, message("unavailable"));
      notices.set(
        button,
        window.setTimeout(() => clearNotice(button), 1550),
      );
    }

    const menu = createFeedbackMenu<Item>({
      isCurrent: (item) =>
        items.get(item.element) === item &&
        ownsPanel(item) &&
        Boolean(scope?.contains(item.element)) &&
        !item.element.closest(historyRenderer) &&
        item.element.querySelector(thumbnail) === item.anchor,
      refreshActions,
      unavailable,
    });

    function remove(item: Item): void {
      if (hovered?.item === item) setHovered();
      item.nativeSurface?.observer.disconnect();
      thumbnails?.unobserve(item.surface);
      watchClipping(item, new Set());
      mobileThumbnails?.unobserve(item.surface);
      visibleMobile.delete(item);
      if (!visibleMobile.size && mobileFrame !== undefined) {
        window.cancelAnimationFrame(mobileFrame);
        mobileFrame = undefined;
      }
      pendingPositions.delete(item);
      if (
        frame !== undefined &&
        !pendingPositions.size &&
        !changedScroll.size
      ) {
        window.cancelAnimationFrame(frame);
        frame = undefined;
      }
      for (const button of item.panel.querySelectorAll("button"))
        window.clearTimeout(notices.get(button));
      item.panel.remove();
      item.anchor.classList.remove("ytt-feedback-thumbnail");
      item.element.classList.remove("ytt-feedback-card");
      items.delete(item.element);
    }

    function hasWatchLaterButton(item: Item, title: string): boolean {
      const source = preview?.item === item ? preview.target : item.anchor;
      return [
        ...source.querySelectorAll(`${nativeActions} button,${legacyActions}`),
      ].some(
        (control) =>
          (control.getAttribute("aria-label") === title ||
            control.getAttribute("title") === title) &&
          visible(control),
      );
    }

    function syncActions(item: Item): void {
      const { feedback, watchLater } = availableActions(item);
      item.actionCount = 0;
      const focused = document.activeElement;
      let departing: HTMLButtonElement | undefined;
      for (const [index, action] of actions.entries()) {
        const button = item.panel.children.item(index);
        if (!(button instanceof HTMLButtonElement)) continue;
        const hidden =
          action === "watchLater"
            ? !watchLater || hasWatchLaterButton(item, watchLater)
            : feedback !== undefined && !feedback.has(action);
        if (!hidden) item.actionCount++;
        if (
          action === "watchLater" &&
          watchLater &&
          button.title !== watchLater &&
          !notices.has(button)
        )
          rename(button, watchLater);
        if (button.hidden === hidden) continue;
        if (hidden && button === focused) departing = button;
        else button.hidden = hidden;
      }
      if (departing) {
        const target = [
          ...item.panel.querySelectorAll<HTMLButtonElement>(
            "button:not([hidden])",
          ),
        ].find((button) => button !== departing);
        target?.focus({ preventScroll: true });
        if (!target || document.activeElement !== target)
          item.anchor.focus({ preventScroll: true });
        departing.hidden = true;
      }
    }

    function refreshActions(item: Item): void {
      syncActions(item);
      schedulePosition(item);
    }

    function mount(element: Element): void {
      const old = items.get(element);
      const anchor = element.querySelector(thumbnail);
      const surface =
        anchor?.querySelector(picture) ??
        (anchor?.closest("ytd-thumbnail")
          ? anchor.querySelector("img")
          : null) ??
        anchor;
      const suitable =
        anchor instanceof HTMLAnchorElement &&
        anchor.closest(cardSelector) === element &&
        Boolean(scope?.contains(element)) &&
        !element.closest(`${ignored},${historyRenderer}`) &&
        !element.querySelector(ignored);
      if (old) {
        if (hovered?.item === old && hovered.href !== old.anchor.href)
          setHovered();
        if (
          suitable &&
          anchor === old.anchor &&
          surface === old.surface &&
          ownsPanel(old)
        ) {
          if (old.href !== anchor.href) {
            old.href = anchor.href;
            for (const button of old.panel.children) {
              if (button instanceof HTMLButtonElement && notices.has(button))
                clearNotice(button);
            }
          }
          refreshActions(old);
          return;
        }
        remove(old);
      }
      if (!suitable || !surface) return;
      const panel = document.createElement("div");
      panel.className = "ytt-feedback";
      if (mobile) {
        panel.hidden = true;
        panel.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
        });
      }
      const item: Item = {
        element,
        anchor,
        href: anchor.href,
        surface,
        panel,
        clippers: new Set(),
        actionCount: actions.length,
      };
      for (const action of actions) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `ytt-action ytSpecButtonShapeNextHost ytSpecButtonShapeNextIconButton ytSpecButtonShapeNextOverlayDark ${tonalBackground}`;
        const label = action === "watchLater" ? "" : message(action);
        rename(button, label);
        button.append(renderIcon(action) ?? label);
        activation(
          button,
          () =>
            void menu.run(item, button, action).catch(() =>
              unavailable(button),
            ),
        );
        panel.append(button);
      }
      syncActions(item);
      items.set(element, item);
      element.classList.add("ytt-feedback-card");
      anchor.classList.add("ytt-feedback-thumbnail");
      element.append(panel);
      thumbnails?.observe(surface);
      mobileThumbnails?.observe(surface);
      schedulePosition(item);
    }

    const observer = new MutationObserver((records) => {
      menu.checkMutations(records);
      const updated = new Set<Element>();
      function updateTree(node: Node): void {
        if (!(node instanceof Element) || node.matches(".ytt-feedback")) return;
        if (node.matches(cardSelector)) updated.add(node);
        node
          .querySelectorAll(cardSelector)
          .forEach((card) => updated.add(card));
      }
      for (const record of records) {
        if (
          mobile &&
          record.type === "childList" &&
          [...record.addedNodes, ...record.removedNodes].some(
            (node) =>
              node instanceof Element &&
              (node.matches(mobileBars) ||
                (record.target === root && node.querySelector(mobileBars))),
          )
        )
          if (visibleMobile.size) scheduleMobileClip();
          else watchMobileBars([]);
        const card =
          record.target instanceof Element && items.get(record.target);
        if (
          record.type === "childList" &&
          card &&
          ownsPanel(card) &&
          [...record.addedNodes, ...record.removedNodes].every(
            (node) => node === card.panel,
          )
        )
          continue;
        record.addedNodes.forEach(updateTree);
        record.removedNodes.forEach(updateTree);
        if (
          record.target instanceof Element &&
          !record.target.closest(".ytt-feedback")
        ) {
          const parent = record.target.closest(cardSelector);
          if (parent) updated.add(parent);
          if (
            record.attributeName === "page-subtype" ||
            record.attributeName === "hidden"
          )
            updateTree(record.target);
        }
      }
      updated.forEach(mount);
    });

    const managers = mobile
      ? undefined
      : new MutationObserver((records) => {
          const addedManager =
            !scope &&
            records.some(({ addedNodes }) =>
              [...addedNodes].some(
                (node) =>
                  node instanceof Element &&
                  (node.matches(desktopFeed) ||
                    node.querySelector(desktopFeed)),
              ),
            );
          if ((scope || addedManager) && bindScope()) scanScope();
        });

    function bindScope(): boolean {
      const active = activeRoute();
      const nextScope = active
        ? mobile
          ? root
          : (root.querySelector(desktopFeed) ?? undefined)
        : undefined;
      const changed = nextScope !== scope;
      if (changed) {
        menu.cancel();
        observer.disconnect();
        if (mobile && !nextScope) watchMobileBars([]);
        for (const item of items.values())
          if (!nextScope?.contains(item.element)) remove(item);
        scope = nextScope;
        if (scope)
          observer.observe(scope, {
            subtree: true,
            attributes: true,
            attributeOldValue: true,
            attributeFilter: ["href", "hidden", "page-subtype"],
            childList: true,
          });
      }
      managers?.disconnect();
      if (active && managers) {
        if (!nextScope)
          managers.observe(root, { childList: true, subtree: true });
        else {
          for (
            let parent = nextScope.parentElement;
            parent && root.contains(parent);
            parent = parent.parentElement
          )
            managers.observe(parent, { childList: true });
        }
      }
      return changed;
    }

    function scanScope(): void {
      scope?.querySelectorAll(cardSelector).forEach(mount);
    }

    function sync(): void {
      menu.checkRoute();
      if (location.href !== route) {
        route = location.href;
        setHovered();
      }
      if (bindScope()) scanScope();
    }

    window.addEventListener("resize", () => items.forEach(schedulePosition), {
      passive: true,
      signal,
    });
    document.addEventListener(
      "scroll",
      (event) => {
        const scroller =
          event.target === document ? document.scrollingElement : event.target;
        if (
          !scope ||
          !(scroller instanceof Element) ||
          !(scope.contains(scroller) || scroller.contains(scope))
        )
          return;
        scheduleMobileClip();
        const left = scroller.scrollLeft;
        if (left === (scrollPositions.get(scroller) ?? 0)) return;
        scrollPositions.set(scroller, left);
        changedScroll.add(scroller);
        frame ??= window.requestAnimationFrame(positionBatch);
      },
      { capture: true, passive: true, signal },
    );
    if (mobile)
      for (const type of ["transitionrun", "transitionend", "transitioncancel"])
        root.addEventListener(
          type,
          (event) => {
            if (
              event.target instanceof Element &&
              event.target.matches(mobileBars)
            )
              scheduleMobileClip();
          },
          { signal },
        );
    root.addEventListener(
      "focusin",
      (event) => {
        if (preview) syncPreview();
        const selected =
          event.target instanceof Element
            ? event.target.closest(cardSelector)
            : null;
        const item = selected && items.get(selected);
        if (item) refreshActions(item);
      },
      { signal },
    );
    if (!mobile) {
      root.addEventListener(
        "keydown",
        (event) => {
          if (!(event instanceof KeyboardEvent) || event.key !== "Tab") return;
          if (!keyboardNavigation) {
            keyboardNavigation = true;
            root.setAttribute(keyboardAttribute, "");
          }
          if (preview) syncPreview();
        },
        { capture: true, signal },
      );
      root.addEventListener(
        "pointermove",
        () => {
          if (!keyboardNavigation) return;
          keyboardNavigation = false;
          root.removeAttribute(keyboardAttribute);
          if (preview) syncPreview();
        },
        { passive: true, signal },
      );
    }
    root.addEventListener(
      "pointerover",
      (event) => {
        if (!(event.target instanceof Element)) return;
        if (
          !mobile &&
          event.target.closest(`${previewHost} ${activePreview}`)
        ) {
          syncPreview();
          return;
        }
        const selected = event.target.closest(cardSelector);
        const item = selected && items.get(selected);
        if (!mobile)
          setHovered(
            item &&
              (item.anchor.contains(event.target) ||
                item.panel.contains(event.target))
              ? item
              : undefined,
          );
        if (item) refreshActions(item);
      },
      { capture: true, passive: true, signal },
    );
    if (!mobile)
      root.addEventListener("pointerleave", () => setHovered(), { signal });
    navigation(sync, signal);
    signal.addEventListener(
      "abort",
      () => {
        menu.cancel();
        if (keyboardNavigation) root.removeAttribute(keyboardAttribute);
        scope = undefined;
        observer.disconnect();
        managers?.disconnect();
        items.forEach(remove);
        previewObserver?.disconnect();
        thumbnails?.disconnect();
        clippingSizes?.disconnect();
        mobileThumbnails?.disconnect();
        mobileBarChanges?.disconnect();
        if (frame !== undefined) window.cancelAnimationFrame(frame);
        if (mobileFrame !== undefined) window.cancelAnimationFrame(mobileFrame);
      },
      { once: true },
    );
    sync();
  });
}
