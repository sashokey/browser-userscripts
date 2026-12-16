import { mobile } from "./dom.ts";
import {
  type Item,
  cardSelector,
  mobileBars,
  mobileTop,
} from "./feedback-card.ts";
import {
  measure,
  positionPanel,
  type HorizontalBounds,
} from "./feedback-layout.ts";
function visibleBars(nativeBars: readonly Element[]) {
  return nativeBars
    .filter((bar) => {
      const { visibility, opacity } = getComputedStyle(bar);
      return visibility === "visible" && opacity !== "0";
    })
    .map((bar) => ({
      upper: bar.matches(mobileTop),
      box: bar.getBoundingClientRect(),
    }))
    .filter(({ box }) => box.width > 0 && box.height > 0);
}
export function feedbackPosition(
  root: Element,
  signal: AbortSignal,
  items: ReadonlyMap<Element, Item>,
  state: { scope: () => Element | undefined; leave: (item: Item) => void },
) {
  const pendingPositions = new Set<Item>();
  const scrollPositions = new WeakMap<Element, number>();
  const changedScroll = new Set<Element>();
  const visibleMobile = new Set<Item>();
  const observedMobileBars = new Set<Element>();
  let mobileFrame: number | undefined;
  const mobileBarChanges = mobile
    ? new MutationObserver(() => {
        scheduleMobileClip();
      })
    : undefined;
  const mobileThumbnails =
    mobile && typeof IntersectionObserver === "function"
      ? new IntersectionObserver((entries) => {
          for (const { target, isIntersecting } of entries) {
            const card = target.closest(cardSelector);
            const item = card === null ? undefined : items.get(card);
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
            const card = target.closest(cardSelector);
            const item = card === null ? undefined : items.get(card);
            if (item?.surface !== target) continue;

            if (contentRect.width === 0 || contentRect.height === 0)
              state.leave(item);
            schedulePosition(item);
          }
        })
      : undefined;
  function watchClipping(item: Item, next: Set<Element>): void {
    if (clippingSizes === undefined) return;
    for (const element of item.clippers) {
      if (next.has(element)) continue;
      const entries = clippedItems.get(element);
      entries?.delete(item);
      if (entries === undefined || entries.size === 0) {
        clippingSizes.unobserve(element);
        clippedItems.delete(element);
      }
    }
    for (const element of next) {
      if (item.clippers.has(element)) continue;
      const entries = clippedItems.get(element);
      if (entries !== undefined) entries.add(item);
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
    next.forEach((bar) => {
      observedMobileBars.add(bar);
    });
  }

  function clipMobileControls(): void {
    mobileFrame = undefined;
    const nativeBars = [...root.querySelectorAll(mobileBars)];
    watchMobileBars(nativeBars);
    const bars = visibleBars(nativeBars);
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
          const inert =
            box !== undefined &&
            (box.bottom <= bounds.top + top ||
              box.top >= bounds.bottom - bottom);
          return { button, inert };
        });
      return {
        panel,
        anchor,
        buttons,
        clip: clipped ? `inset(${String(top)}px 0 ${String(bottom)}px)` : "",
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
    if (visibleMobile.size > 0)
      mobileFrame ??= window.requestAnimationFrame(clipMobileControls);
  }

  function setPosition(item: Item, position: ReturnType<typeof measure>): void {
    const container = position?.surfaceContainer ?? undefined;
    if (item.nativeSurface?.container !== container) {
      item.nativeSurface?.observer.disconnect();
      if (container !== undefined) {
        const observer = new MutationObserver(() => {
          schedulePosition(item);
        });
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

    const scope = state.scope();
    for (const scroller of changedScroll) {
      if (scope === undefined) break;
      const area = scroller.contains(scope) ? scope : scroller;
      if (!scope.contains(area)) continue;
      for (const card of area.querySelectorAll(".ytt-feedback-card")) {
        const item = items.get(card);
        if (item !== undefined) pendingPositions.add(item);
      }
    }
    changedScroll.clear();
    const batch = [...pendingPositions];
    pendingPositions.clear();
    const viewport = document.documentElement.clientWidth;
    const clips = new Map<Element, HorizontalBounds>();
    const positions = batch.map((item) => {
      const clippers = new Set<Element>();
      return {
        item,
        clippers,
        position: measure(item, viewport, clips, clippers),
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

  function observe(item: Item) {
    thumbnails?.observe(item.surface);
    mobileThumbnails?.observe(item.surface);
    schedulePosition(item);
  }
  function forget(item: Item) {
    item.nativeSurface?.observer.disconnect();
    thumbnails?.unobserve(item.surface);
    watchClipping(item, new Set());
    mobileThumbnails?.unobserve(item.surface);
    visibleMobile.delete(item);
    if (visibleMobile.size === 0 && mobileFrame !== undefined) {
      window.cancelAnimationFrame(mobileFrame);
      mobileFrame = undefined;
    }
    pendingPositions.delete(item);
    if (
      frame !== undefined &&
      pendingPositions.size === 0 &&
      changedScroll.size === 0
    ) {
      window.cancelAnimationFrame(frame);
      frame = undefined;
    }
  }
  function refreshBars() {
    if (visibleMobile.size > 0) scheduleMobileClip();
    else watchMobileBars([]);
  }
  function clearBars() {
    watchMobileBars([]);
  }
  window.addEventListener(
    "resize",
    () => {
      items.forEach(schedulePosition);
    },
    {
      passive: true,
      signal,
    },
  );
  document.addEventListener(
    "scroll",
    (event) => {
      const scope = state.scope();
      const scroller =
        event.target === document ? document.scrollingElement : event.target;
      if (
        scope === undefined ||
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

  signal.addEventListener(
    "abort",
    () => {
      thumbnails?.disconnect();
      clippingSizes?.disconnect();
      mobileThumbnails?.disconnect();
      mobileBarChanges?.disconnect();
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      if (mobileFrame !== undefined) window.cancelAnimationFrame(mobileFrame);
    },
    { once: true },
  );
  return { observe, forget, refreshBars, clearBars, schedulePosition };
}
