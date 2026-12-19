import { app, navigation, ready, svg } from "./dom.ts";

const createIcon =
  "M12 3a1 1 0 00-1 1v7H4a1 1 0 000 2h7v7a1 1 0 002 0v-7h7a1 1 0 000-2h-7V4a1 1 0 00-1-1Z";

const shortcutAttribute = "data-ytt-compact-shortcut";
const endpoint = "ytd-mini-guide-entry-renderer > a#endpoint";
const watchLaterHref = "/playlist?list=WL";
type ShortcutContent = { title: string; path: string };
type Shortcut = {
  entry: string;
  href: string;
  path: string;
  labels: Record<"en" | "ru", string>;
};
const shortcuts: readonly Shortcut[] = [
  {
    entry: ':is([href="/shorts/"],[href="/shorts"])',
    href: watchLaterHref,
    path: "M12 1C5.925 1 1 5.925 1 12s4.925 11 11 11 11-4.925 11-11S18.075 1 12 1Zm0 2a9 9 0 110 18.001A9 9 0 0112 3Zm0 3a1 1 0 00-1 1v5.565l.485.292 3.33 2a1 1 0 001.03-1.714L13 11.435V7a1 1 0 00-1-1Z",
    labels: { en: "Watch later", ru: "Смотреть позже" },
  },
  {
    entry: '[href="/feed/subscriptions"]',
    href: "/feed/history",
    path: "M8.76 1.487a11 11 0 11-7.54 12.706 1 1 0 011.96-.4 9 9 0 0014.254 5.38A9 9 0 0016.79 4.38 9 9 0 004.518 7H7a1 1 0 010 2H1V3a1 1 0 012 0v2.678a11 11 0 015.76-4.192ZM12 6a1 1 0 00-1 1v5.58l.504.288 3.5 2a1 1 0 10.992-1.736L13 11.42V7a1 1 0 00-1-1Z",
    labels: { en: "History", ru: "История" },
  },
];

export function desktopNavigation(): void {
  const shortcut = `${endpoint}[${shortcutAttribute}]`;
  const watchLaterShortcut = `ytd-mini-guide-renderer:not([no-labels]) ${shortcut}[href="${watchLaterHref}"]`;
  GM_addStyle(
    `ytd-masthead #buttons > ytd-button-renderer:has(> yt-button-shape > button path[d="${createIcon}"]){display:none!important}
     ytd-mini-guide-renderer[no-labels] ${shortcut} > .title {
       display: none !important;
     }
     ytd-mini-guide-entry-renderer:has(> a[${shortcutAttribute}]) #ally-menu-button {
       display: none !important;
     }
     ${watchLaterShortcut} {
       padding-top: 8px;
       padding-bottom: 6px;
     }
     ${watchLaterShortcut} > .title {
       -webkit-line-clamp: 2;
       min-height: 2lh;
       white-space: pre-line;
       text-align: center;
     }`,
  );
  ready(() => {
    app(watchGuides);
  });
}

function watchGuides(root: Element, signal: AbortSignal): void {
  const observer = new MutationObserver(update);

  function update(): void {
    observer.disconnect();
    const compact = root.querySelector("ytd-mini-guide-renderer");
    const expanded = root.querySelector("ytd-guide-renderer");
    const guideContent = root.querySelector("#guide-inner-content") ?? expanded;
    if (compact !== null && guideContent !== null) {
      for (const guide of [compact, guideContent]) {
        observer.observe(guide, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["href", "title", "d"],
        });
        for (
          let parent = guide.parentElement;
          parent !== null && root.contains(parent);
          parent = parent.parentElement
        )
          observer.observe(parent, { childList: true });
      }
    } else {
      observer.observe(root, { childList: true, subtree: true });
    }

    if (compact === null) return;
    for (const shortcut of shortcuts)
      replaceShortcut(compact, expanded, shortcut);
    placeHistoryBeforeYou(compact);
  }

  signal.addEventListener(
    "abort",
    () => {
      observer.disconnect();
    },
    { once: true },
  );
  navigation(update, signal);
  update();
}

function placeHistoryBeforeYou(compact: Element): void {
  const links = compact.querySelectorAll(
    `${endpoint}[href="/feed/you"],${endpoint}[${shortcutAttribute}][href="/feed/history"]`,
  );
  if (
    links.length !== 2 ||
    links[0]?.getAttribute("href") !== "/feed/you" ||
    links[1]?.getAttribute("href") !== "/feed/history"
  )
    return;
  const account = links[0].parentElement;
  const history = links[1].parentElement;
  if (
    account !== null &&
    history !== null &&
    account.parentElement === history.parentElement
  )
    account.before(history);
}

function replaceShortcut(
  compact: Element,
  expanded: Element | null,
  shortcut: Shortcut,
): void {
  const { entry, href } = shortcut;
  const originals = compact.querySelectorAll<HTMLAnchorElement>(
    `${endpoint}${entry},${endpoint}[${shortcutAttribute}][href="${href}"]`,
  );
  if (originals.length !== 1) return;
  const original = originals[0];
  if (original === undefined) return;

  const installed = original.hasAttribute(shortcutAttribute);
  const content =
    nativeShortcut(expanded, href) ??
    (installed ? undefined : fallbackShortcut(shortcut));
  const label = original.querySelector(":scope > span.title");
  if (content === undefined || label === null) return;
  const { title, path } = content;
  const caption =
    href === watchLaterHref
      ? title.replace(/^(\S+)\s+(\S+)$/u, "$1\n$2")
      : title;

  if (installed) {
    const shape = original.querySelector(":scope > svg path");
    if (shape !== null && shape.getAttribute("d") !== path)
      shape.setAttribute("d", path);
    if (original.title !== title) {
      original.title = title;
      original.setAttribute("aria-label", title);
      label.textContent = caption;
    }
    return;
  }

  const icon = original.querySelector(':scope > yt-icon[id="icon"]');
  if (icon === null) return;
  const replacement = document.createElement("a");
  replacement.id = original.id;
  replacement.className = original.className;
  replacement.setAttribute(shortcutAttribute, "");
  replacement.setAttribute("href", href);
  replacement.title = title;
  replacement.setAttribute("aria-label", title);
  replacement.addEventListener("click", (event) => {
    event.stopPropagation();
  });

  const graphic = svg(path);
  graphic.id = icon.id;
  graphic.setAttribute("class", icon.getAttribute("class") ?? "");
  graphic.setAttribute("width", "24");
  graphic.setAttribute("height", "24");
  graphic.setAttribute("fill", "currentColor");
  graphic.setAttribute("focusable", "false");

  const text = document.createElement("span");
  text.className = label.className;
  text.textContent = caption;
  replacement.append(graphic, text);
  original.replaceWith(replacement);
}

function nativeShortcut(
  guide: Element | null,
  href: string,
): ShortcutContent | undefined {
  const sources = guide?.querySelectorAll(
    `ytd-guide-collapsible-section-entry-renderer ytd-guide-entry-renderer > a#endpoint[href="${href}"]`,
  );
  if (sources?.length !== 1) return;
  const source = sources[0];
  const title = source?.getAttribute("title")?.trim();
  const path = source?.querySelector("yt-icon svg path")?.getAttribute("d");
  return title !== undefined && title !== "" && path != null && path !== ""
    ? { title, path }
    : undefined;
}

function fallbackShortcut({
  labels,
  path,
}: Shortcut): ShortcutContent | undefined {
  const locale = document.documentElement.lang.toLowerCase().split("-")[0];
  if (locale !== "en" && locale !== "ru") return;
  return { title: labels[locale], path };
}
