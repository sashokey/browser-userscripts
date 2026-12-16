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
  if (!mobile || trigger.closest("ytm-menu") === null) return;
  const destination = new URL("#menu", route).href;
  if (destination === route || destination !== location.href) return;
  const menus = openMenus();
  const [menu] = menus;
  return menus.length === 1 && menu?.matches(legacyMenu) === true
    ? menu
    : undefined;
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
  return typeof token === "string" && token.length > 0 ? token : undefined;
}

type MenuMarker = { selector: string; release(): void };
type MenuIdentity = { tokens: Set<string>; marker?: MenuMarker };

function markFeedbackRows(rows: object[]): MenuMarker | undefined {
  if (
    rows.length === 0 ||
    typeof globalThis.crypto === "undefined" ||
    typeof globalThis.crypto.randomUUID !== "function"
  )
    return;
  const prefix = `ytt-feedback-${crypto.randomUUID()}-`;
  const marked: { row: object; id: string }[] = [];
  for (const [index, row] of rows.entries()) {
    try {
      if (Reflect.has(row, "targetId")) continue;
      const id = `${prefix}${String(index)}`;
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
    } catch {
      continue;
    }
  }
  if (marked.length === 0) return;
  const selector = `[data-target-id^="${prefix}"]`;
  return {
    selector,
    release() {
      for (const { row, id } of marked) {
        try {
          if (read(row, "targetId") === id)
            Reflect.deleteProperty(row, "targetId");
        } catch {
          continue;
        }
      }
      document.querySelectorAll(selector).forEach((element) => {
        element.removeAttribute("data-target-id");
      });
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
  if (api !== undefined) {
    if (api === "feedback") return false;
    try {
      const endpoints = Object.keys(command).filter((name) =>
        name.endsWith("Endpoint"),
      );
      const [name] = endpoints;
      if (endpoints.length !== 1 || name === undefined) return false;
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
    (strategy !== null &&
      typeof strategy === "object" &&
      !Array.isArray(strategy))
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
  if (command === null || typeof command !== "object") return false;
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
    video.length === 0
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
    if (title !== undefined || !addsToWatchLater(rowCommand(row), anchor))
      return;
    const text = read(row, "title", "content");
    if (typeof text !== "string" || text.trim().length === 0) return;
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
  if (items === undefined || items.length === 0) return;
  const available = new Set<Action>();
  for (const item of items) {
    const download = read(item, "downloadListItemViewModel");
    if (
      download !== null &&
      typeof download === "object" &&
      !Array.isArray(download)
    )
      continue;
    const row = read(item, "listItemViewModel");
    const command = rowCommand(row);
    if (command === null || typeof command !== "object") return;
    if (isWatchLaterIcon(row) && Boolean(read(command, "playlistEditEndpoint")))
      continue;
    const byIcon = resourceAction(row);
    const hasFeedback = Boolean(read(command, "feedbackEndpoint"));
    if (!hasFeedback) {
      if (byIcon === undefined && otherMenuCommand(command)) continue;
      return;
    }
    if (feedbackToken(row) === undefined) return;
    const title = read(row, "title", "content");
    const action =
      byIcon ?? (typeof title === "string" ? labelAction(title) : undefined);
    if (action === undefined) return;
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
    if (row === null || typeof row !== "object") continue;
    const token = feedbackToken(row);
    if (token !== undefined) tokens.add(token);
    else if (!addsToWatchLater(rowCommand(row), anchor)) continue;
    if (mobile) candidates.push(row);
  }
  const marker = markFeedbackRows(candidates);
  return marker !== undefined ? { tokens, marker } : { tokens };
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
  const present =
    tokens.size > 0
      ? [...menu.querySelectorAll(nativeRow)]
          .filter(visible)
          .flatMap((row) => feedbackToken(read(row, "data")) ?? [])
      : [];
  if (present.some((token) => !tokens.has(token))) return "conflict";
  if (anchor instanceof Element) return "anchor";
  const markedRow =
    marker === undefined ? null : menu.querySelector(marker.selector);
  return present.length > 0 || (markedRow !== null && visible(markedRow))
    ? "row"
    : undefined;
}

function inlineActions(trigger: Element, anchor: HTMLAnchorElement) {
  const titles = new Map<string, Action | undefined>();
  const items = inlineMenuItems(trigger);
  const watchLater = watchLaterTitle(items, anchor);
  for (const item of items ?? []) {
    const row = read(item, "listItemViewModel");
    const title = read(row, "title", "content");
    if (typeof title !== "string" || title.trim().length === 0) continue;
    const key = normalize(title);
    let action: Action | undefined;
    if (!titles.has(key)) {
      if (title.trim() === watchLater) action = "watchLater";
      else if (feedbackToken(row) !== undefined)
        action = resourceAction(row) ?? labelAction(title);
    }
    titles.set(key, action);
  }
  return titles;
}

function menuRows(menu: Element) {
  const rows = new Map<Element, HTMLElement>();
  for (const node of menu.querySelectorAll(nativeControl)) {
    if (!(node instanceof HTMLElement) || !visible(node)) continue;
    const row =
      node.closest(nativeRow) ?? node.closest("[role=menuitem]") ?? node;
    const prior = rows.get(row);
    if (prior === undefined || prior.contains(node)) rows.set(row, node);
  }
  return rows;
}
function feedbackRows(
  menu: Element,
  titles: ReadonlyMap<string, Action | undefined>,
  anchor: HTMLAnchorElement,
) {
  const matches = new Map<
    Action,
    { row: Element; control: HTMLElement } | undefined
  >();
  for (const [row, control] of menuRows(menu)) {
    if (control.closest(disabled) !== null) continue;
    const data = read(row, "data");
    const token = feedbackToken(data);
    const text = control.innerText;
    const title = normalize(
      typeof text === "string" && text.length > 0 ? text : row.textContent,
    );
    const command = rowCommand(data);
    if (
      Boolean(command) &&
      token === undefined &&
      !(titles.get(title) === "watchLater" && addsToWatchLater(command, anchor))
    )
      continue;
    if (token !== undefined && titles.get(title) === "watchLater") continue;
    const label = labelAction(title);
    const action =
      (token === undefined ? undefined : resourceAction(data)) ??
      label ??
      titles.get(title);
    if (action === undefined || (label !== undefined && label !== action))
      continue;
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
      trigger === null ||
      !(anchor instanceof HTMLAnchorElement) ||
      openMenus().length > 0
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
      ) {
        stop();
        return;
      }
      const menus = openMenus();
      const [menu] = menus;
      if (menu === undefined || menus.length !== 1) return;
      const target = menuAnchor(menu);
      if (
        target !== undefined &&
        !target.contains(trigger) &&
        !trigger.contains(target)
      ) {
        stop();
        return;
      }
      changes.disconnect();
      changes.observe(menu, options);
      for (const [action, match] of feedbackRows(menu, titles, anchor)) {
        if (match !== undefined) collect(action, match.row);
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
    const timer = window.setTimeout(() => {
      finish();
    }, menuTimeout);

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
      if (popup !== undefined && (owned.length !== 1 || open !== popup)) {
        finish();
        return;
      }
      if (popup === undefined && owned.length === 1 && open !== undefined) {
        popup = open;
        surface =
          exclusiveParent(
            open,
            `bottom-sheet-container,${legacyMenu},tp-yt-iron-dropdown`,
          ) ?? open;
        surface.setAttribute(menuMask, "");
      }
      if (popup === undefined) return;
      const entry = selectedEntry(popup);
      if (entry !== undefined) finish(entry);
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
    if (parent !== null) changes.observe(parent, { childList: true });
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
  return parent !== null &&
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

function isHidden(button: HTMLButtonElement): boolean {
  return button.hidden === true || button.hidden === "until-found";
}

export function activeRoute(): boolean {
  return /^(?:\/(?:results|watch)?\/?|\/feed\/(?:subscriptions|trending|explore)\/?)$/.test(
    location.pathname,
  );
}

function sameRoute(route: string, popup?: Element): boolean {
  if (location.href === route) return true;
  if (!mobile) return false;
  const overlays =
    popup !== undefined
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
      item.anchor.closest("[hidden]") === null &&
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
    if (operation !== undefined || !activeRoute() || button.matches(disabled))
      return;
    refreshActions(item);
    if (isHidden(button)) return;
    const trigger = item.element.querySelector(triggerSelector);
    if (
      !(trigger instanceof HTMLElement) ||
      trigger.closest(disabled) !== null ||
      openMenus().length > 0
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
          event.target.closest(".ytt-feedback .ytt-action") !== null)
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
      if (surface === undefined) return;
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
      const wasCancelled = () => signal.aborted;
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
        const entry = feedbackRows(menu, titles, item.anchor).get(
          action,
        )?.control;
        if (entry === undefined || owner === "conflict" || owner === undefined)
          return;
        if (owner === "anchor") return entry;
        const row = entry.closest(nativeRow) ?? entry;
        const token = feedbackToken(read(row, "data"));
        if (
          token !== undefined
            ? identity.tokens.has(token)
            : identity.marker !== undefined &&
              row.matches(identity.marker.selector)
        )
          return entry;
        return undefined;
      }
      async function checkFeedback(popup: Element): Promise<void> {
        if (action === "watchLater") return;
        if (wasCancelled() || !validTarget(current)) return;
        await waitForFeedbackResult(signal);
        if (
          !wasCancelled() &&
          sameRoute(current.route, popup) &&
          validTarget(current)
        )
          unavailable(button);
      }
      async function resolveAction(): Promise<void> {
        const { popup, entry, surface } = await waitForMenuAction(
          signal,
          ownedMenus,
          selectedEntry,
        );
        maskedSurface = surface;
        const samePage = sameRoute(current.route, popup);
        const stillValid = validTarget(current);
        if (!samePage || !stillValid || wasCancelled()) {
          if (
            popup !== undefined &&
            samePage &&
            !stillValid &&
            ownedMenus().includes(popup)
          )
            closeOwned(popup);
          return;
        }
        refreshActions(item);
        const owned = popup !== undefined ? ownedMenus() : [];
        if (popup !== undefined && (owned.length !== 1 || owned[0] !== popup))
          return;
        if (
          isHidden(button) ||
          entry === undefined ||
          popup === undefined ||
          selectedEntry(popup) !== entry
        ) {
          if (popup !== undefined) closeOwned(popup);
          if (!isHidden(button)) unavailable(button);
          return;
        }
        closing = true;
        if (action === "watchLater" && !mobile) startSave(item, button);
        entry.click();
        await releaseMenu();
        await checkFeedback(popup);
      }
      await resolveAction();
    } finally {
      cancelOperation();
      await releaseMenu();
      operation = undefined;
    }
  }

  function checkMutations(records: MutationRecord[]): void {
    const pending = operation;
    if (
      pending !== undefined &&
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
    if (operation !== undefined && !sameRoute(operation.route))
      cancelOperation();
  }

  return { run, checkMutations, checkRoute, cancel: cancelOperation };
}
