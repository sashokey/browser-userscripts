import { activation, app, mobile, navigation } from "./dom.ts";
import { message } from "./language.ts";
import { actions, activeRoute, createFeedbackMenu } from "./feedback-menu.ts";
import {
  type Item,
  cardSelector,
  desktopFeed,
  mobileBars,
  thumbnail,
  picture,
  tonalBackground,
  previewHost,
  activePreview,
  keyboardAttribute,
  historyRenderer,
  ignored,
} from "./feedback-card.ts";
import { feedbackActions, rename } from "./feedback-actions.ts";
import { feedbackPosition } from "./feedback-position.ts";
import { feedbackPreview } from "./feedback-preview.ts";
import { styles } from "./feedback-layout.ts";
function feedbackTarget(element: Element, scope: Element | undefined) {
  const anchor = element.querySelector(thumbnail);
  const surface =
    anchor?.querySelector(picture) ??
    (anchor?.closest("ytd-thumbnail") != null
      ? anchor.querySelector("img")
      : null) ??
    anchor;
  const suitable =
    anchor instanceof HTMLAnchorElement &&
    anchor.closest(cardSelector) === element &&
    Boolean(scope?.contains(element)) &&
    element.closest(`${ignored},${historyRenderer}`) === null &&
    element.querySelector(ignored) === null;
  return suitable && surface !== null ? { anchor, surface } : undefined;
}
export function feedback(): void {
  GM_addStyle(styles);
  app((root, signal) => {
    const items = new Map<Element, Item>();
    let scope: Element | undefined;
    let route = location.href;
    let keyboardNavigation = false;

    const preview = feedbackPreview(root, signal, refreshActions);
    const { setHovered, syncPreview } = preview;
    const layout = feedbackPosition(root, signal, items, {
      scope: () => scope,
      leave: preview.leave,
    });
    const { schedulePosition } = layout;
    const { syncActions, reset, cancelSaves, startSave, unavailable } =
      feedbackActions(signal, items, schedulePosition, preview.isPreviewed);
    const menu = createFeedbackMenu<Item>({
      isCurrent: (item) =>
        items.get(item.element) === item &&
        item.panel.parentElement === item.element &&
        Boolean(scope?.contains(item.element)) &&
        item.element.closest(historyRenderer) === null &&
        item.element.querySelector(thumbnail) === item.anchor,
      refreshActions,
      startSave,
      unavailable,
    });

    function remove(item: Item): void {
      reset(item);
      preview.leave(item);
      layout.forget(item);
      item.panel.remove();
      item.anchor.classList.remove("ytt-feedback-thumbnail");
      item.element.classList.remove("ytt-feedback-card");
      items.delete(item.element);
    }

    function refreshActions(item: Item): void {
      syncActions(item);
      schedulePosition(item);
    }

    function mount(element: Element): void {
      const old = items.get(element);
      const target = feedbackTarget(element, scope);
      if (old !== undefined) {
        preview.check(old);
        if (
          target !== undefined &&
          target.anchor === old.anchor &&
          target.surface === old.surface &&
          old.panel.parentElement === element
        ) {
          if (old.href !== target.anchor.href) {
            reset(old);
            old.href = target.anchor.href;
          }
          refreshActions(old);
          return;
        }
        remove(old);
      }
      if (target !== undefined) attach(element, target.anchor, target.surface);
    }
    function attach(
      element: Element,
      anchor: HTMLAnchorElement,
      surface: Element,
    ) {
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
        button.append(label);
        activation(
          button,
          () =>
            void menu.run(item, button, action).catch(() => {
              unavailable(button);
            }),
        );
        panel.append(button);
      }
      syncActions(item);
      items.set(element, item);
      element.classList.add("ytt-feedback-card");
      anchor.classList.add("ytt-feedback-thumbnail");
      element.append(panel);

      layout.observe(item);
    }

    const observer = new MutationObserver((records) => {
      menu.checkMutations(records);
      const updated = new Set<Element>();
      function updateTree(node: Node): void {
        if (!(node instanceof Element) || node.matches(".ytt-feedback")) return;
        if (node.matches(cardSelector)) updated.add(node);
        node.querySelectorAll(cardSelector).forEach((card) => {
          updated.add(card);
        });
      }
      for (const record of records) {
        if (
          mobile &&
          record.type === "childList" &&
          [...record.addedNodes, ...record.removedNodes].some(
            (node) =>
              node instanceof Element &&
              (node.matches(mobileBars) ||
                (record.target === root &&
                  node.querySelector(mobileBars) !== null)),
          )
        )
          layout.refreshBars();
        const card =
          record.target instanceof Element
            ? items.get(record.target)
            : undefined;
        if (
          record.type === "childList" &&
          card !== undefined &&
          card.panel.parentElement === card.element &&
          [...record.addedNodes, ...record.removedNodes].every(
            (node) => node === card.panel,
          )
        )
          continue;
        record.addedNodes.forEach(updateTree);
        record.removedNodes.forEach(updateTree);
        if (
          record.target instanceof Element &&
          record.target.closest(".ytt-feedback") === null
        ) {
          const parent = record.target.closest(cardSelector);
          if (parent !== null) updated.add(parent);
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
            scope === undefined &&
            records.some(({ addedNodes }) =>
              [...addedNodes].some(
                (node) =>
                  node instanceof Element &&
                  (node.matches(desktopFeed) ||
                    node.querySelector(desktopFeed) !== null),
              ),
            );
          if ((scope !== undefined || addedManager) && bindScope()) scanScope();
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
        if (mobile && nextScope === undefined) layout.clearBars();
        for (const item of items.values())
          if (nextScope?.contains(item.element) !== true) remove(item);
        scope = nextScope;
        if (scope !== undefined)
          observer.observe(scope, {
            subtree: true,
            attributes: true,
            attributeOldValue: true,
            attributeFilter: ["href", "hidden", "page-subtype"],
            childList: true,
          });
      }
      managers?.disconnect();
      if (active && managers !== undefined) {
        if (nextScope === undefined)
          managers.observe(root, { childList: true, subtree: true });
        else {
          for (
            let parent = nextScope.parentElement;
            parent !== null && root.contains(parent);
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
        cancelSaves();
        route = location.href;
        setHovered();
      }
      if (bindScope()) scanScope();
    }

    root.addEventListener(
      "focusin",
      (event) => {
        const selected =
          event.target instanceof Element
            ? event.target.closest(cardSelector)
            : null;
        const item = selected === null ? undefined : items.get(selected);
        if (item != null) refreshActions(item);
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
        },
        { capture: true, signal },
      );
      root.addEventListener(
        "pointermove",
        () => {
          if (!keyboardNavigation) return;
          keyboardNavigation = false;
          root.removeAttribute(keyboardAttribute);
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
          event.target.closest(`${previewHost} ${activePreview}`) !== null
        ) {
          syncPreview();
          return;
        }
        const selected = event.target.closest(cardSelector);
        const item = selected === null ? undefined : items.get(selected);
        if (!mobile)
          setHovered(
            item != null &&
              (item.anchor.contains(event.target) ||
                item.panel.contains(event.target))
              ? item
              : undefined,
          );
        if (item != null) refreshActions(item);
      },
      { capture: true, passive: true, signal },
    );
    if (!mobile)
      root.addEventListener(
        "pointerleave",
        () => {
          setHovered();
        },
        { signal },
      );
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
      },
      { once: true },
    );
    sync();
  });
}
