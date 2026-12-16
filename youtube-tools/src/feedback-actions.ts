import { mobile, svg, visible } from "./dom.ts";
import { message } from "./language.ts";
import { feedbackIcons } from "./feedback-icons.ts";
import { waitForWatchLater } from "./watch-later.ts";
import {
  type Item,
  nativeActions,
  legacyActions,
  staticThumbnail,
  previewId,
} from "./feedback-card.ts";
import { actions, availableActions } from "./feedback-menu.ts";
export function rename(button: HTMLButtonElement, text: string): void {
  button.title = text;
  button.setAttribute("aria-label", text);
  if (button.firstChild instanceof Text) button.firstChild.data = text;
}

export function feedbackActions(
  signal: AbortSignal,
  items: ReadonlyMap<Element, Item>,
  schedulePosition: (item: Item) => void,
  isPreviewed: (item: Item) => boolean,
) {
  const resetSaves = new Map<Item, () => void>();
  const renderIcon = feedbackIcons(signal, (action, path) => {
    const index = actions.indexOf(action);
    for (const item of items.values()) {
      const button = item.panel.children.item(index);
      if (button?.getAttribute("aria-pressed") === "true") continue;
      button?.replaceChildren(svg(path));
      schedulePosition(item);
    }
  });
  const notices = new WeakMap<HTMLButtonElement, number>();
  function clearNotice(button: HTMLButtonElement): void {
    window.clearTimeout(notices.get(button));
    notices.delete(button);
    const title = button.dataset["unavailable"];
    delete button.dataset["unavailable"];
    if (title !== undefined) rename(button, title);
  }

  function unavailable(button: HTMLButtonElement): void {
    if (!button.isConnected) return;
    window.clearTimeout(notices.get(button));
    button.dataset["unavailable"] ??= button.title;
    rename(button, message("unavailable"));
    notices.set(
      button,
      window.setTimeout(() => {
        clearNotice(button);
      }, 1550),
    );
  }

  function startSave(item: Item, button: HTMLButtonElement): void {
    const { href } = item.anchor;
    const video = new URL(href).searchParams.get("v");
    if (video === null || video === "") return;
    const saveRoute = location.href;
    clearNotice(button);
    button.setAttribute("aria-busy", "true");
    button.setAttribute("aria-disabled", "true");
    const stop = waitForWatchLater(video, confirm, reset);
    resetSaves.set(item, reset);

    function confirm(): void {
      if (
        !button.isConnected ||
        item.anchor.href !== href ||
        location.href !== saveRoute
      ) {
        reset();
        return;
      }
      button.removeAttribute("aria-busy");
      button.setAttribute("aria-pressed", "true");
      button.replaceChildren(
        svg("M4 12.5 9.5 18 21 6.5 19.5 5 9.5 15 5.5 11Z"),
      );
      schedulePosition(item);
    }

    function reset(): void {
      stop();
      resetSaves.delete(item);
      button.removeAttribute("aria-busy");
      button.removeAttribute("aria-disabled");
      if (button.hasAttribute("aria-pressed")) {
        button.removeAttribute("aria-pressed");
        button.replaceChildren(renderIcon("watchLater") ?? button.title);
        schedulePosition(item);
      }
    }
  }

  function hasWatchLaterButton(item: Item, title: string): boolean {
    return [
      ...item.anchor.querySelectorAll(
        `${nativeActions} button,${legacyActions}`,
      ),
    ].some(
      (control) =>
        (control.getAttribute("aria-label") === title ||
          control.getAttribute("title") === title) &&
        (!mobile || visible(control)),
    );
  }

  function actionVisibility(item: Item) {
    const related = !mobile && item.element.closest("#related") !== null;
    const hidePanel =
      isPreviewed(item) ||
      (!mobile &&
        !related &&
        document.getElementById(previewId) !== null &&
        item.anchor.querySelector(staticThumbnail) === null);
    const { feedback, watchLater } = availableActions(item);
    const showClock =
      (mobile || related) &&
      watchLater !== undefined &&
      !hasWatchLaterButton(item, watchLater);

    return { hidePanel, feedback, watchLater, showClock };
  }
  function syncActions(item: Item) {
    const { hidePanel, feedback, watchLater, showClock } =
      actionVisibility(item);
    item.actionCount = 0;
    const focused = document.activeElement;
    let departing: HTMLButtonElement | undefined;
    for (const [index, action] of actions.entries()) {
      const button = item.panel.children.item(index);
      if (!(button instanceof HTMLButtonElement)) continue;
      const hidden =
        hidePanel ||
        (action === "watchLater"
          ? !showClock
          : feedback !== undefined && !feedback.has(action));
      if (!hidden) item.actionCount++;
      if (
        action === "watchLater" &&
        watchLater !== undefined &&
        button.title !== watchLater &&
        !notices.has(button)
      )
        rename(button, watchLater);
      if (!hidden && button.firstElementChild === null) {
        const icon = renderIcon(action);
        if (icon !== undefined) button.replaceChildren(icon);
      }
      if (button.hidden === hidden) continue;
      if (hidden && button === focused) departing = button;
      else button.hidden = hidden;
    }

    if (departing !== undefined) moveFocus(item, departing);
    if (item.actionCount === 0 && item.panel.hidden === false)
      item.panel.hidden = true;
  }

  function moveFocus(item: Item, departing: HTMLButtonElement) {
    const target = [
      ...item.panel.querySelectorAll<HTMLButtonElement>("button:not([hidden])"),
    ].find((button) => button !== departing);
    target?.focus({ preventScroll: true });
    if (target === undefined || document.activeElement !== target)
      item.anchor.focus({ preventScroll: true });
    departing.hidden = true;
  }

  function reset(item: Item) {
    resetSaves.get(item)?.();
    for (const button of item.panel.querySelectorAll("button"))
      if (notices.has(button)) clearNotice(button);
  }
  function cancelSaves() {
    resetSaves.forEach((reset) => {
      reset();
    });
  }
  return { syncActions, reset, cancelSaves, startSave, unavailable };
}
