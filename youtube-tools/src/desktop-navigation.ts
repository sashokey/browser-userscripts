import { app, navigation, ready } from "./dom.ts";

const createIcon =
  "M12 3a1 1 0 00-1 1v7H4a1 1 0 000 2h7v7a1 1 0 002 0v-7h7a1 1 0 000-2h-7V4a1 1 0 00-1-1Z";

const shortcutAttribute = "data-ytt-compact-shortcut";
const shortcutEntry = `ytd-mini-guide-entry-renderer:has(> a[${shortcutAttribute}])`;
const endpoint = "ytd-mini-guide-entry-renderer > a#endpoint";
const watchLaterHref = "/playlist?list=WL";
type Shortcut = {
  entry: string;
  href: string;
  icon: string;
  labels: Record<"en" | "ru", string>;
};
const shortcuts: readonly Shortcut[] = [
  {
    entry: ':is([href="/shorts/"],[href="/shorts"])',
    href: watchLaterHref,
    icon: "yt-icons:watch_later",
    labels: { en: "Watch later", ru: "Смотреть позже" },
  },
  {
    entry: '[href="/feed/subscriptions"]',
    href: "/feed/history",
    icon: "yt-icons:history",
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
     ${shortcut} > tp-yt-paper-tooltip {
       width: max-content;
     }
     ${shortcutEntry} #ally-menu-button {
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
          attributeFilter: ["href", "title"],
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
  const title =
    nativeTitle(expanded, href) ??
    (installed ? undefined : fallbackTitle(shortcut));
  const label = original.querySelector(":scope > span.title");
  if (title === undefined || label === null) return;
  const caption =
    href === watchLaterHref
      ? title.replace(/^(\S+)\s+(\S+)$/u, "$1\n$2")
      : title;

  if (installed) {
    if (original.getAttribute("aria-label") !== title) {
      original.setAttribute("aria-label", title);
      label.textContent = caption;
      original
        .querySelector(":scope > tp-yt-paper-tooltip")
        ?.replaceWith(shortcutTooltip(title));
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
  replacement.setAttribute("aria-label", title);
  replacement.addEventListener("click", (event) => {
    event.stopPropagation();
  });

  const graphic = document.createElement("yt-icon");
  graphic.setAttribute("icon", shortcut.icon);
  graphic.setAttribute("aria-hidden", "true");
  graphic.id = icon.id;
  graphic.setAttribute("class", icon.getAttribute("class") ?? "");

  const text = document.createElement("span");
  text.className = label.className;
  text.textContent = caption;
  replacement.append(graphic, text, shortcutTooltip(title));
  original.parentElement?.addEventListener(
    "mouseenter",
    preventShortcutMenu,
    true,
  );
  original.replaceWith(replacement);
}

function preventShortcutMenu(event: Event): void {
  if (event.target instanceof Element && event.target.matches(shortcutEntry))
    event.stopImmediatePropagation();
}

function shortcutTooltip(title: string): HTMLElement {
  const tooltip = document.createElement("tp-yt-paper-tooltip");
  tooltip.className = "style-scope ytd-mini-guide-entry-renderer";
  tooltip.setAttribute("animation-delay", "0");
  tooltip.setAttribute("offset", "0");
  tooltip.setAttribute("position", "right");
  tooltip.textContent = title;
  return tooltip;
}

function nativeTitle(guide: Element | null, href: string): string | undefined {
  const sources = guide?.querySelectorAll(
    `ytd-guide-collapsible-section-entry-renderer ytd-guide-entry-renderer > a#endpoint[href="${href}"]`,
  );
  if (sources?.length !== 1) return;
  const title = sources[0]?.getAttribute("title")?.trim();
  return title === "" ? undefined : title;
}

function fallbackTitle({ labels }: Shortcut): string | undefined {
  const locale = document.documentElement.lang.toLowerCase().split("-")[0];
  if (locale !== "en" && locale !== "ru") return;
  return labels[locale];
}
