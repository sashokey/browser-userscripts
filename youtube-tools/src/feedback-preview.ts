import { mobile, previewOriginAttribute, visible } from "./dom.ts";
import {
  type Item,
  previewHost,
  previewTag,
  previewActive,
  activePreview,
} from "./feedback-card.ts";
const loaderActive = "ytdVideoPreviewLoaderActive";
const loaderContainer = ".ytdVideoPreviewLoaderVideoPreviewContainer";
const previewContainer = `${previewTag},ytd-video-preview-loader,${loaderContainer}`;
type PreviewOrigin = { item: Item; href: string };
type Hovered = PreviewOrigin & { gesture: symbol };
type Preview = { item: Item; target: HTMLElement };
type Ownership = Hovered & { ended: boolean };

export function feedbackPreview(
  root: Element,
  signal: AbortSignal,
  refreshActions: (item: Item) => void,
) {
  const previewOwners = new WeakMap<HTMLElement, Ownership>();
  let hovered: Hovered | undefined;
  let preview: Preview | undefined;
  let host: Element | null = null;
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
          else if (target === host) affected = true;
          else if (target.matches(previewContainer)) {
            resetPreviewOwner(record, target);
            affected = true;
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
        old.includes(previewActive) !== target.classList.contains(previewActive)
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
    if (owner === undefined || owner.ended) return;
    owner.ended = true;
    if (preview?.target === target) detachPreview();
  }

  function detachPreview(): void {
    if (preview === undefined) return;
    const { item } = preview;
    preview = undefined;
    item.element.removeAttribute(previewOriginAttribute);
    refreshActions(item);
  }

  function watchPreviewHost(): void {
    previewObserver?.disconnect();
    host = hovered !== undefined ? root.querySelector(previewHost) : null;
    if (hovered === undefined) return;
    previewObserver?.observe(root, { childList: true });
    if (host !== null)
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
    hovered =
      item === undefined
        ? undefined
        : { item, href: item.anchor.href, gesture: Symbol() };
    detachPreview();
    watchPreviewHost();
  }

  function syncPreview(): void {
    if (hovered === undefined) return;
    const { item, href, gesture } = hovered;
    if (href !== item.anchor.href || !visible(item.anchor)) {
      setHovered();
      return;
    }
    if (root.querySelector(previewHost) !== host) watchPreviewHost();
    const target = host?.querySelector(activePreview);
    if (
      !(target instanceof HTMLElement) ||
      target.closest("[hidden]") !== null
    ) {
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
        owner !== undefined &&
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
      preview = { item, target };
      item.element.setAttribute(previewOriginAttribute, "");
      previewOwners.set(target, { item, href, gesture, ended: false });
      refreshActions(item);
    }
  }

  signal.addEventListener(
    "abort",
    () => {
      previewObserver?.disconnect();
    },
    { once: true },
  );
  return {
    setHovered,
    syncPreview,
    leave: (item: Item) => {
      if (hovered?.item === item) setHovered();
    },
    check: (item: Item) => {
      if (hovered?.item === item && hovered.href !== item.anchor.href)
        setHovered();
    },
    isPreviewed: (item: Item) => preview?.item === item,
  };
}
