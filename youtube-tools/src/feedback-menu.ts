import { mobile, read, visible } from "./dom.ts";
import { feedbackLabels } from "./language.ts";

export const menuMask = "data-ytt-feedback-menu";
const menuTimeout = 1600;
const triggerSelector =
  '.ytLockupMetadataViewModelMenuButton button,ytd-menu-renderer button,ytm-menu button,#menu button,button[aria-label="Action menu"]';
const legacyMenu = "div#menu.menu-container:has(>.menu-content[role=dialog])";
const popups = `yt-sheet-view-model,ytd-menu-popup-renderer,ytm-menu-popup-renderer,bottom-sheet-container[role=dialog],${legacyMenu}`;
const nativeRow =
  "yt-list-item-view-model,ytd-menu-service-item-renderer,ytm-menu-service-item-renderer";
const nativeControl =
  "[role=menuitem],[role=menuitem] button,ytd-menu-service-item-renderer,ytd-menu-service-item-renderer>button,ytm-menu-service-item-renderer,ytm-menu-service-item-renderer>button,tp-yt-paper-item";
const disabled = ':disabled,[disabled],[aria-disabled="true" i],[inert]';

const feedbackActions = ["interest", "channel"] as const;
export const actions = ["watchLater", ...feedbackActions] as const;
export type Action = (typeof actions)[number];
export const menuIcons: Record<Action, string> = {
  watchLater: "WATCH_LATER",
  interest: "HIDE",
  channel: "REMOVE",
};

type FeedbackTarget = { element: Element; anchor: HTMLAnchorElement };
type Operation<Card extends FeedbackTarget = FeedbackTarget> = {
  item: Card;
  trigger: HTMLElement;
  route: string;
  href: string;
  hrefAttribute: string | null;
  controller: AbortController;
};

function normalize(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function openMenus(): Element[] {
  const menus = [...document.querySelectorAll(popups)].filter(visible);
  return menus.filter(
    (menu) => !menus.some((other) => other !== menu && menu.contains(other)),
  );
}

function openedLegacyMenu(
  trigger: HTMLElement,
  route: string,
): Element | undefined {
  if (!mobile || !trigger.closest("ytm-menu")) return;
  const destination = new URL("#menu", route).href;
  if (destination === route || destination !== location.href) return;
  const menus = openMenus();
  const [menu] = menus;
  return menus.length === 1 && menu?.matches(legacyMenu) ? menu : undefined;
}

function rowCommand(data: unknown): unknown {
  return read(
    data,
    "rendererContext",
    "commandContext",
    "onTap",
    "innertubeCommand",
  );
}

function feedbackToken(data: unknown): string | undefined {
  const token = read(rowCommand(data), "feedbackEndpoint", "feedbackToken");
  return typeof token === "string" && token ? token : undefined;
}

type MenuMarker = { selector: string; release(): void };
type MenuIdentity = { tokens: Set<string>; marker?: MenuMarker };

function markFeedbackRows(rows: object[]): MenuMarker | undefined {
  if (!rows.length || typeof globalThis.crypto?.randomUUID !== "function")
    return;
  const prefix = `ytt-feedback-${crypto.randomUUID()}-`;
  const marked: { row: object; id: string }[] = [];
  for (const [index, row] of rows.entries()) {
    try {
      if (Reflect.has(row, "targetId")) continue;
      const id = `${prefix}${index}`;
      if (
        !Reflect.defineProperty(row, "targetId", {
          configurable: true,
          enumerable: true,
          writable: true,
          value: id,
        })
      )
        continue;
      marked.push({ row, id });
    } catch {}
  }
  if (!marked.length) return;
  const selector = `[data-target-id^="${prefix}"]`;
  return {
    selector,
    release() {
      for (const { row, id } of marked) {
        try {
          if (read(row, "targetId") === id)
            Reflect.deleteProperty(row, "targetId");
        } catch {}
      }
      document
        .querySelectorAll(selector)
        .forEach((element) => element.removeAttribute("data-target-id"));
    },
  };
}

function inlineMenuItems(trigger: Element | null): unknown[] | undefined {
  const items = read(
    trigger?.closest("button-view-model"),
    "data",
    "onTap",
    "innertubeCommand",
    "showSheetCommand",
    "panelLoadingStrategy",
    "inlineContent",
    "sheetViewModel",
    "content",
    "listViewModel",
    "listItems",
  );
  return Array.isArray(items) ? items : undefined;
}

function otherMenuCommand(command: object): boolean {
  const url = read(command, "commandMetadata", "webCommandMetadata", "apiUrl");
  const api =
    typeof url === "string"
      ? /^\/youtubei\/v\d+\/([a-z_]+)(?:\/|$)/.exec(url)?.[1]
      : undefined;
  if (api) {
    if (api === "feedback") return false;
    try {
      const endpoints = Object.keys(command).filter((name) =>
        name.endsWith("Endpoint"),
      );
      const [name] = endpoints;
      if (endpoints.length !== 1 || !name) return false;
      const endpoint = read(command, name);
      return (
        endpoint !== null &&
        typeof endpoint === "object" &&
        !Array.isArray(endpoint)
      );
    } catch {
      return false;
    }
  }
  const signal = read(command, "signalServiceEndpoint");
  const clientActions = read(signal, "actions");
  const strategy = read(command, "showSheetCommand", "panelLoadingStrategy");
  return (
    (read(signal, "signal") === "CLIENT_SIGNAL" &&
      Array.isArray(clientActions) &&
      clientActions.length > 0) ||
    Boolean(
      strategy && typeof strategy === "object" && !Array.isArray(strategy),
    )
  );
}

function resourceName(row: unknown): unknown {
  return read(
    row,
    "leadingImage",
    "sources",
    "0",
    "clientResource",
    "imageName",
  );
}

function resourceAction(row: unknown): Action | undefined {
  const name = resourceName(row);
  return feedbackActions.find((action) => name === menuIcons[action]);
}

function addsToWatchLater(
  command: unknown,
  anchor: HTMLAnchorElement,
): boolean {
  const edit = read(command, "playlistEditEndpoint");
  if (read(edit, "playlistId") !== "WL") return false;
  if (!command || typeof command !== "object") return false;
  try {
    if (
      Object.keys(command).some(
        (key) =>
          key !== "playlistEditEndpoint" && /(?:Endpoint|Command)$/.test(key),
      )
    )
      return false;
  } catch {
    return false;
  }
  const edits = read(edit, "actions");
  if (!Array.isArray(edits) || edits.length !== 1) return false;
  const video = read(edits[0], "addedVideoId");
  if (
    read(edits[0], "action") !== "ACTION_ADD_VIDEO" ||
    typeof video !== "string" ||
    !video
  )
    return false;
  try {
    return new URL(anchor.href).searchParams.get("v") === video;
  } catch {
    return false;
  }
}

function isWatchLaterIcon(row: unknown): boolean {
  const name = resourceName(row);
  return (
    name === menuIcons.watchLater || (mobile && name === "ADD_TO_WATCH_LATER")
  );
}

function watchLaterTitle(
  items: unknown[] | undefined,
  anchor: HTMLAnchorElement,
): string | undefined {
  let title: string | undefined;
  for (const item of items ?? []) {
    const row = read(item, "listItemViewModel");
    if (!isWatchLaterIcon(row)) continue;
    if (title || !addsToWatchLater(rowCommand(row), anchor)) return;
    const text = read(row, "title", "content");
    if (typeof text !== "string" || !text.trim()) return;
    title = text.trim();
  }
  return title;
}

function labelAction(text: string): Action | undefined {
  const label = normalize(text);
  return feedbackActions.find((action) =>
    feedbackLabels(action).some((value) => normalize(value) === label),
  );
}

export function availableActions({ element, anchor }: FeedbackTarget) {
  const items = inlineMenuItems(element.querySelector(triggerSelector));
  return {
    watchLater: watchLaterTitle(items, anchor),
    feedback: availableFeedback(items),
  };
}

function availableFeedback(
  items: unknown[] | undefined,
): Set<Action> | undefined {
  if (!items?.length) return;
  const available = new Set<Action>();
  for (const item of items) {
    const download = read(item, "downloadListItemViewModel");
    if (download && typeof download === "object" && !Array.isArray(download))
      continue;
    const row = read(item, "listItemViewModel");
    const command = rowCommand(row);
    if (!command || typeof command !== "object") return;
    if (isWatchLaterIcon(row) && read(command, "playlistEditEndpoint"))
      continue;
    const byIcon = resourceAction(row);
    if (!read(command, "feedbackEndpoint")) {
      if (!byIcon && otherMenuCommand(command)) continue;
      return;
    }
    if (!feedbackToken(row)) return;
    const title = read(row, "title", "content");
    const action =
      byIcon ?? (typeof title === "string" ? labelAction(title) : undefined);
    if (!action) return;
    available.add(action);
  }
  return available;
}

function menuIdentity(
  trigger: HTMLElement,
  anchor: HTMLAnchorElement,
): MenuIdentity {
  const tokens = new Set<string>();
  const candidates: object[] = [];
  for (const item of inlineMenuItems(trigger) ?? []) {
    const row = read(item, "listItemViewModel");
    if (!row || typeof row !== "object") continue;
    const token = feedbackToken(row);
    if (token) tokens.add(token);
    else if (!addsToWatchLater(rowCommand(row), anchor)) continue;
    if (mobile) candidates.push(row);
  }
  const marker = markFeedbackRows(candidates);
  return marker ? { tokens, marker } : { tokens };
}

function menuAnchor(menu: Element): Element | undefined {
  return [
    read(menu, "positionTarget"),
    read(menu.closest("tp-yt-iron-dropdown"), "positionTarget"),
  ].find(
    (node): node is Element =>
      node instanceof Element &&
      node !== document.body &&
      node !== document.documentElement,
  );
}

function menuOwner(
  menu: Element,
  operation: Operation,
  { tokens, marker }: MenuIdentity,
): "anchor" | "row" | "conflict" | undefined {
  const { item, trigger } = operation;
  const anchor = menuAnchor(menu);
  if (
    anchor instanceof Element &&
    (!item.element.contains(anchor) ||
      !(anchor.contains(trigger) || trigger.contains(anchor)))
  )
    return "conflict";
  const present = tokens.size
    ? [...menu.querySelectorAll(nativeRow)]
        .filter(visible)
        .flatMap((row) => feedbackToken(read(row, "data")) ?? [])
    : [];
  if (present.some((token) => !tokens.has(token))) return "conflict";
  if (anchor instanceof Element) return "anchor";
  const markedRow = marker && menu.querySelector(marker.selector);
  return present.length || (markedRow && visible(markedRow)) ? "row" : undefined;
}

function inlineActions(trigger: Element, anchor: HTMLAnchorElement) {
  const titles = new Map<string, Action | undefined>();
  const items = inlineMenuItems(trigger);
  const watchLater = watchLaterTitle(items, anchor);
  for (const item of items ?? []) {
    const row = read(item, "listItemViewModel");
    const title = read(row, "title", "content");
    if (typeof title !== "string" || !title.trim()) continue;
    const key = normalize(title);
    let action: Action | undefined;
    if (!titles.has(key)) {
      if (title.trim() === watchLater) action = "watchLater";
      else if (feedbackToken(row))
        action = resourceAction(row) ?? labelAction(title);
    }
    titles.set(key, action);
  }
  return titles;
}

function feedbackRows(
  menu: Element,
  titles: ReadonlyMap<string, Action | undefined>,
  anchor: HTMLAnchorElement,
) {
  const rows = new Map<Element, HTMLElement>();
  for (const node of menu.querySelectorAll(nativeControl)) {
    if (!(node instanceof HTMLElement) || !visible(node)) continue;
    const row =
      node.closest(nativeRow) ?? node.closest("[role=menuitem]") ?? node;
    const prior = rows.get(row);
    if (!prior || prior.contains(node)) rows.set(row, node);
  }
  const matches = new Map<
    Action,
    { row: Element; control: HTMLElement } | undefined
  >();
  for (const [row, control] of rows) {
    if (control.closest(disabled)) continue;
    const data = read(row, "data");
    const token = feedbackToken(data);
    const title = normalize(control.innerText || row.textContent || "");
    const command = rowCommand(data);
    if (
      command &&
      !token &&
      !(titles.get(title) === "watchLater" && addsToWatchLater(command, anchor))
    )
      continue;
    if (token && titles.get(title) === "watchLater") continue;
    const label = labelAction(title);
    const action =
      (token && resourceAction(data)) ?? label ?? titles.get(title);
    if (!action || (label && label !== action)) continue;
    if (titles.has(title) && titles.get(title) !== action) continue;
    matches.set(action, matches.has(action) ? undefined : { row, control });
  }
  return matches;
}

export function watchMenuIcons(
  signal: AbortSignal,
  collect: (action: Action, row: Element) => void,
): void {
  let cancel: (() => void) | undefined;
  const options = {
    childList: true,
    subtree: true,
    attributeFilter: ["d", "hidden"],
  };

  function watch(event: MouseEvent): void {
    if (!(event.target instanceof Element)) return;
    const trigger = event.target.closest(triggerSelector);
    const anchor = trigger
      ?.closest(".ytt-feedback-card")
      ?.querySelector(".ytt-feedback-thumbnail");
    if (
      !trigger ||
      !(anchor instanceof HTMLAnchorElement) ||
      openMenus().length
    )
      return;
    cancel?.();
    const href = anchor.href;
    const route = location.href;
    const titles = inlineActions(trigger, anchor);
    const changes = new MutationObserver(() => {
      if (
        !anchor.isConnected ||
        anchor.href !== href ||
        !trigger.isConnected ||
        !sameRoute(route)
      )
        return stop();
      const menus = openMenus();
      const [menu] = menus;
      if (!menu || menus.length !== 1) return;
      const target = menuAnchor(menu);
      if (target && !target.contains(trigger) && !trigger.contains(target))
        return stop();
      changes.disconnect();
      changes.observe(menu, options);
      for (const [action, match] of feedbackRows(menu, titles, anchor)) {
        if (match) collect(action, match.row);
      }
    });
    const timer = window.setTimeout(stop, menuTimeout);
    function stop(): void {
      changes.disconnect();
      window.clearTimeout(timer);
      cancel = undefined;
    }
    cancel = stop;
    changes.observe(document.body, options);
  }

  document.addEventListener("click", watch, { capture: true, signal });
  signal.addEventListener("abort", () => cancel?.(), { once: true });
}

function waitForMenuAction(
  signal: AbortSignal,
  ownedMenus: () => Element[],
  selectedEntry: (menu: Element) => HTMLElement | undefined,
): Promise<{
  popup: Element | undefined;
  entry: HTMLElement | undefined;
  surface: Element | undefined;
}> {
  return new Promise((resolve) => {
    let popup: Element | undefined;
    let surface: Element | undefined;
    const changes = new MutationObserver(check);
    const timer = window.setTimeout(() => finish(), menuTimeout);

    function finish(entry?: HTMLElement): void {
      window.clearTimeout(timer);
      changes.disconnect();
      signal.removeEventListener("abort", cancel);
      document.removeEventListener("transitionend", check, true);
      resolve({ popup, entry, surface });
    }

    function cancel(): void {
      finish();
    }

    function check(): void {
      if (signal.aborted) {
        finish();
        return;
      }
      const owned = ownedMenus();
      const [open] = owned;
      if (popup && (owned.length !== 1 || open !== popup)) {
        finish();
        return;
      }
      if (!popup && owned.length === 1 && open) {
        popup = open;
        surface = exclusiveParent(
          open,
          `bottom-sheet-container,${legacyMenu},tp-yt-iron-dropdown`,
        ) ?? open;
        surface.setAttribute(menuMask, "");
      }
      if (!popup) return;
      const entry = selectedEntry(popup);
      if (entry) finish(entry);
    }

    signal.addEventListener("abort", cancel, { once: true });
    document.addEventListener("transitionend", check, true);
    changes.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: [
        "hidden",
        "class",
        "style",
        "aria-hidden",
        "aria-disabled",
        "disabled",
        "inert",
        "data-target-id",
      ],
    });
    check();
  });
}

function waitForMenuClose(surface: Element): Promise<void> {
  if (!surface.isConnected || !visible(surface)) return Promise.resolve();
  return new Promise((resolve) => {
    const changes = new MutationObserver(check);
    const timer = window.setTimeout(finish, menuTimeout);
    const animationEvents = ["transitionend", "animationend"];
    function check(): void {
      if (!surface.isConnected || !visible(surface)) finish();
    }
    function finish(): void {
      window.clearTimeout(timer);
      changes.disconnect();
      for (const type of animationEvents)
        surface.removeEventListener(type, check, true);
      resolve();
    }
    for (const type of animationEvents)
      surface.addEventListener(type, check, true);
    changes.observe(surface, {
      attributes: true,
      attributeFilter: ["hidden", "class", "style", "aria-hidden", "opened"],
      childList: true,
      subtree: true,
    });
    const parent = surface.parentElement;
    if (parent) changes.observe(parent, { childList: true });
  });
}

function waitForFeedbackResult(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(finish, 2400);
    function finish(): void {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }
    signal.addEventListener("abort", finish, { once: true });
    if (signal.aborted) finish();
  });
}

function exclusiveParent(menu: Element, selector: string): Element | null {
  const parent = menu.closest(selector);
  return parent &&
    !openMenus().some((popup) => popup !== menu && parent.contains(popup))
    ? parent
    : null;
}

function close(menu: Element): void {
  const sheet = exclusiveParent(menu, `bottom-sheet-container,${legacyMenu}`);
  const button =
    sheet?.querySelector("button.close-button") ??
    sheet?.querySelector("button.ytWebScrimHiddenButton");
  if (button instanceof HTMLButtonElement) {
    button.click();
    return;
  }
  const dropdown = exclusiveParent(menu, "tp-yt-iron-dropdown");
  const dismiss = read(dropdown, "close");
  if (typeof dismiss === "function") Reflect.apply(dismiss, dropdown, []);
}

export function activeRoute(): boolean {
  return /^(?:\/(?:results|watch)?\/?|\/feed\/(?:subscriptions|trending|explore)\/?)$/.test(
    location.pathname,
  );
}

function sameRoute(route: string, popup?: Element): boolean {
  if (location.href === route) return true;
  if (!mobile) return false;
  const overlays = popup
    ? [popup.matches(legacyMenu) ? "#menu" : "#bottom-sheet"]
    : ["#menu", "#bottom-sheet"];
  return overlays.some((hash) => new URL(hash, route).href === location.href);
}

export function createFeedbackMenu<Card extends FeedbackTarget>({
  isCurrent,
  refreshActions,
  startSave,
  unavailable,
}: {
  isCurrent: (item: Card) => boolean;
  refreshActions: (item: Card) => void;
  startSave: (item: Card, button: HTMLButtonElement) => void;
  unavailable: (button: HTMLButtonElement) => void;
}) {
  let operation: Operation<Card> | undefined;

  function cancelOperation(): void {
    operation?.controller.abort();
  }

  function validTarget({ item, trigger, href }: Operation<Card>): boolean {
    return (
      isCurrent(item) &&
      !item.anchor.closest("[hidden]") &&
      visible(item.anchor) &&
      item.element.querySelector(triggerSelector) === trigger &&
      item.anchor.href === href
    );
  }

  async function run(
    item: Card,
    button: HTMLButtonElement,
    action: Action,
  ): Promise<void> {
    if (operation || !activeRoute() || button.matches(disabled)) return;
    refreshActions(item);
    if (button.hidden) return;
    const trigger = item.element.querySelector(triggerSelector);
    if (
      !(trigger instanceof HTMLElement) ||
      trigger.closest(disabled) ||
      openMenus().length
    ) {
      unavailable(button);
      return;
    }
    const controller = new AbortController();
    const current = {
      item,
      trigger,
      route: location.href,
      href: item.anchor.href,
      hrefAttribute: item.anchor.getAttribute("href"),
      controller,
    };
    if (!validTarget(current)) return;
    operation = current;
    function interrupt(event: Event): void {
      if (
        !event.isTrusted ||
        (event.target instanceof Element &&
          event.target.closest(".ytt-feedback .ytt-action"))
      )
        return;
      cancelOperation();
    }
    for (const type of ["pointerdown", "keydown", "click"])
      document.addEventListener(type, interrupt, {
        capture: true,
        signal: controller.signal,
      });
    let maskedSurface: Element | undefined;
    let marker: MenuMarker | undefined;
    let closing = false;
    async function releaseMenu(): Promise<void> {
      marker?.release();
      marker = undefined;
      const surface = maskedSurface;
      maskedSurface = undefined;
      if (!surface) return;
      if (closing) await waitForMenuClose(surface);
      surface.removeAttribute(menuMask);
    }
    function closeOwned(menu: Element): void {
      closing = true;
      close(menu);
    }
    try {
      const identity = menuIdentity(trigger, item.anchor);
      const titles = inlineActions(trigger, item.anchor);
      marker = identity.marker;
      trigger.click();
      const legacy = openedLegacyMenu(trigger, current.route);
      const { signal } = controller;
      const ownership = (menu: Element) =>
        menuOwner(menu, current, identity) ??
        (menu === legacy ? "anchor" : undefined);
      const ownedMenus = () =>
        openMenus().filter((menu) => {
          const owner = ownership(menu);
          return owner === "anchor" || owner === "row";
        });
      function selectedEntry(menu: Element): HTMLElement | undefined {
        const owner = ownership(menu);
        const entry = feedbackRows(menu, titles, item.anchor).get(action)?.control;
        if (!entry || owner === "conflict" || !owner) return;
        if (owner === "anchor") return entry;
        const row = entry.closest(nativeRow) ?? entry;
        const token = feedbackToken(read(row, "data"));
        if (
          token
            ? identity.tokens.has(token)
            : identity.marker && row.matches(identity.marker.selector)
        )
          return entry;
        return undefined;
      }
      const { popup, entry, surface } = await waitForMenuAction(
        signal,
        ownedMenus,
        selectedEntry,
      );
      maskedSurface = surface;
      const samePage = sameRoute(current.route, popup);
      const stillValid = validTarget(current);
      if (!samePage || !stillValid || signal.aborted) {
        if (popup && samePage && !stillValid && ownedMenus().includes(popup))
          closeOwned(popup);
        return;
      }
      refreshActions(item);
      const owned = popup ? ownedMenus() : [];
      if (popup && (owned.length !== 1 || owned[0] !== popup)) return;
      if (
        button.hidden ||
        !entry ||
        !popup ||
        selectedEntry(popup) !== entry
      ) {
        if (popup) closeOwned(popup);
        if (!button.hidden) unavailable(button);
        return;
      }
      closing = true;
      if (action === "watchLater" && !mobile) startSave(item, button);
      entry.click();
      await releaseMenu();
      if (action === "watchLater") return;
      if (signal.aborted || !validTarget(current)) return;
      await waitForFeedbackResult(signal);
      if (
        !signal.aborted &&
        sameRoute(current.route, popup) &&
        validTarget(current)
      )
        unavailable(button);
    } finally {
      cancelOperation();
      await releaseMenu();
      operation = undefined;
    }
  }

  function checkMutations(records: MutationRecord[]): void {
    const pending = operation;
    if (
      pending &&
      !pending.controller.signal.aborted &&
      (!validTarget(pending) ||
        records.some(
          (record) =>
            (record.target === pending.item.anchor &&
              record.attributeName === "href" &&
              record.oldValue !== pending.hrefAttribute) ||
            [...record.removedNodes].some(
              (node) =>
                node.contains(pending.item.anchor) ||
                node.contains(pending.trigger),
            ),
        ))
    )
      cancelOperation();
  }

  function checkRoute(): void {
    if (operation && !sameRoute(operation.route)) cancelOperation();
  }

  return { run, checkMutations, checkRoute, cancel: cancelOperation };
}
