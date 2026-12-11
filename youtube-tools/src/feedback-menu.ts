import { mobile, visible } from "./dom.ts";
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

export const icons = {
  interest:
    "M12 1C5.925 1 1 5.925 1 12s4.925 11 11 11 11-4.925 11-11S18.075 1 12 1Zm0 2a9 9 0 018.246 12.605L4.755 6.661A8.99 8.99 0 0112 3ZM3.754 8.393l15.491 8.944A9 9 0 013.754 8.393Z",
  channel:
    "M12 1C5.925 1 1 5.925 1 12s4.925 11 11 11 11-4.925 11-11S18.075 1 12 1Zm0 2a9 9 0 110 18.001A9 9 0 0112 3Zm4 8H8a1 1 0 000 2h8a1 1 0 000-2Z",
};
export type Action = keyof typeof icons;
export const actions = ["interest", "channel"] as const;
const menuIcons: Record<Action, string> = {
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
  if (menus.length === 1 && menu?.matches(legacyMenu)) return menu;
}

function property(value: unknown, key: string): unknown {
  try {
    if (value && typeof value === "object") return Reflect.get(value, key);
  } catch {}
  return undefined;
}

function path(value: unknown, ...keys: string[]): unknown {
  return keys.reduce(property, value);
}

function rowCommand(data: unknown): unknown {
  return path(
    data,
    "rendererContext",
    "commandContext",
    "onTap",
    "innertubeCommand",
  );
}

function feedbackToken(data: unknown): string | undefined {
  const token = path(rowCommand(data), "feedbackEndpoint", "feedbackToken");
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
          if (property(row, "targetId") === id)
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
  const items = path(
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
  const url = path(command, "commandMetadata", "webCommandMetadata", "apiUrl");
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
      const endpoint = property(command, name);
      return (
        endpoint !== null &&
        typeof endpoint === "object" &&
        !Array.isArray(endpoint)
      );
    } catch {
      return false;
    }
  }
  const signal = property(command, "signalServiceEndpoint");
  const clientActions = property(signal, "actions");
  const strategy = path(command, "showSheetCommand", "panelLoadingStrategy");
  return (
    (property(signal, "signal") === "CLIENT_SIGNAL" &&
      Array.isArray(clientActions) &&
      clientActions.length > 0) ||
    Boolean(
      strategy && typeof strategy === "object" && !Array.isArray(strategy),
    )
  );
}

export function availableActions(element: Element): Set<Action> | undefined {
  const trigger = element.querySelector(triggerSelector);
  const items = inlineMenuItems(trigger);
  if (!items?.length) return;
  const available = new Set<Action>();
  for (const item of items) {
    const download = property(item, "downloadListItemViewModel");
    if (download && typeof download === "object" && !Array.isArray(download))
      continue;
    const row = property(item, "listItemViewModel");
    const command = rowCommand(row);
    if (!command || typeof command !== "object") return;
    const image = path(
      row,
      "leadingImage",
      "sources",
      "0",
      "clientResource",
      "imageName",
    );
    const byIcon = actions.find((action) => image === menuIcons[action]);
    if (!property(command, "feedbackEndpoint")) {
      if (!byIcon && otherMenuCommand(command)) continue;
      return;
    }
    if (!feedbackToken(row)) return;
    const title = path(row, "title", "content");
    const label = typeof title === "string" ? normalize(title) : undefined;
    const action =
      byIcon ??
      actions.find((action) =>
        feedbackLabels(action).some((text) => normalize(text) === label),
      );
    if (!action) return;
    available.add(action);
  }
  return available;
}

function menuIdentity(trigger: HTMLElement): MenuIdentity {
  const tokens = new Set<string>();
  const candidates: object[] = [];
  for (const item of inlineMenuItems(trigger) ?? []) {
    const row = property(item, "listItemViewModel");
    if (!row || typeof row !== "object") continue;
    const token = feedbackToken(row);
    if (!token) continue;
    tokens.add(token);
    if (mobile) candidates.push(row);
  }
  const marker = markFeedbackRows(candidates);
  return marker ? { tokens, marker } : { tokens };
}

function menuOwner(
  menu: Element,
  operation: Operation,
  { tokens, marker }: MenuIdentity,
): "anchor" | "row" | "conflict" | undefined {
  const { item, trigger } = operation;
  const targets = [
    property(menu, "positionTarget"),
    property(menu.closest("tp-yt-iron-dropdown"), "positionTarget"),
  ];
  const anchor = targets.find(
    (node) =>
      node instanceof Element &&
      node !== document.body &&
      node !== document.documentElement,
  );
  if (
    anchor instanceof Element &&
    (!item.element.contains(anchor) ||
      !(anchor.contains(trigger) || trigger.contains(anchor)))
  )
    return "conflict";
  const present = tokens.size
    ? [...menu.querySelectorAll(nativeRow)]
        .filter(visible)
        .flatMap((row) => feedbackToken(property(row, "data")) ?? [])
    : [];
  if (present.some((token) => !tokens.has(token))) return "conflict";
  if (anchor instanceof Element) return "anchor";
  const markedRow = marker && menu.querySelector(marker.selector);
  if (present.length || (markedRow && visible(markedRow))) return "row";
}

function matchingAction(
  menu: Element,
  action: Action,
): HTMLElement | undefined {
  const rows = new Map<Element, HTMLElement>();
  for (const node of menu.querySelectorAll(nativeControl)) {
    if (!(node instanceof HTMLElement) || !visible(node)) continue;
    const row =
      node.closest(nativeRow) ?? node.closest("[role=menuitem]") ?? node;
    const prior = rows.get(row);
    if (!prior || prior.contains(node)) rows.set(row, node);
  }
  const enabled = [...rows].filter(([, control]) => !control.closest(disabled));
  const byIcon = enabled.filter(([row]) =>
    [...row.querySelectorAll("path")].some(
      (path) => path.getAttribute("d") === icons[action],
    ),
  );
  if (byIcon.length) return byIcon.length === 1 ? byIcon[0]?.[1] : undefined;
  const targets = new Set(feedbackLabels(action).map(normalize));
  const matched = enabled.filter(([row, control]) =>
    targets.has(
      normalize(
        control.innerText || (row instanceof HTMLElement ? row.innerText : ""),
      ),
    ),
  );
  return matched.length === 1 ? matched[0]?.[1] : undefined;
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
  const dismiss = property(dropdown, "close");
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
  unavailable,
}: {
  isCurrent: (item: Card) => boolean;
  refreshActions: (item: Card) => void;
  unavailable: (button: HTMLButtonElement, action: Action) => void;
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
    if (operation || !activeRoute()) return;
    refreshActions(item);
    if (button.hidden) return;
    const trigger = item.element.querySelector(triggerSelector);
    if (
      !(trigger instanceof HTMLElement) ||
      trigger.closest(disabled) ||
      openMenus().length
    ) {
      unavailable(button, action);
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
      const identity = menuIdentity(trigger);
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
        const entry = matchingAction(menu, action);
        if (!entry || owner === "conflict" || !owner) return;
        if (owner === "anchor") return entry;
        const row = entry.closest(nativeRow) ?? entry;
        const token = feedbackToken(property(row, "data"));
        if (
          token
            ? identity.tokens.has(token)
            : identity.marker && row.matches(identity.marker.selector)
        )
          return entry;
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
        if (!button.hidden) unavailable(button, action);
        return;
      }
      closing = true;
      entry.click();
      await releaseMenu();
      if (signal.aborted || !validTarget(current)) return;
      await waitForFeedbackResult(signal);
      if (
        !signal.aborted &&
        sameRoute(current.route, popup) &&
        validTarget(current)
      )
        unavailable(button, action);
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
