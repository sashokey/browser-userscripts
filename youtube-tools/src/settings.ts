import {
  activation,
  app,
  mobile,
  navigation,
  read,
  svg,
  visible,
} from "./dom.ts";
import { message } from "./language.ts";
import { enabled, flip, listen } from "./state.ts";
import { audioControl } from "./audio-control.ts";

const popupSelector = "ytd-popup-container";
const menuSelector =
  'ytd-multi-page-menu-renderer:is([menu-style="multi-page-menu-style-type-system"],:not([menu-style]))';
const watchedIcon =
  "M12 4.5C6.5 4.5 2 8 2 12s4.5 7.5 10 7.5S22 16 22 12 17.5 4.5 12 4.5Zm0 12a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9Z";

const desktopRules = `
  .ytt-setting-group{--ytt-setting-accent:var(--yt-sys-color-baseline--call-to-action,var(--yt-spec-call-to-action,Highlight));display:block}
  .ytt-setting{box-sizing:border-box;display:flex;align-items:center;gap:16px;inline-size:100%;block-size:40px;padding:0 16px;border:0;text-align:start;color:var(--yt-sys-color-baseline--text-primary,var(--yt-spec-text-primary,currentColor));background:transparent;cursor:pointer;font:400 14px/20px Roboto,Arial,sans-serif}
  .ytt-setting:hover,.ytt-setting:focus-visible{background:var(--yt-sys-color-baseline--state-mono-standard-hovered,var(--yt-spec-badge-chip-background,rgba(127,127,127,.16)))}
  .ytt-setting:focus-visible{outline:2px solid var(--ytt-setting-accent);outline-offset:-2px}
  .ytt-setting:active{background:var(--yt-sys-color-baseline--state-mono-standard-pressed,var(--yt-spec-10-percent-layer,rgba(127,127,127,.28)))}
  .ytt-setting svg{width:24px;height:24px;flex:none;fill:currentColor}
  .ytt-setting-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .ytt-setting-switch{position:relative;inline-size:36px;block-size:20px;flex:none}
  .ytt-setting-switch::before,.ytt-setting-switch::after{content:"";position:absolute;border-radius:16px;background:currentColor}
  .ytt-setting-switch::before{inset-block-start:3px;inset-inline-start:4px;inline-size:28px;block-size:14px;opacity:.55}
  .ytt-setting-switch::after{inset-block-start:0;inset-inline-start:0;inline-size:20px;block-size:20px}
  .ytt-setting[aria-checked=true] .ytt-setting-switch::before,.ytt-setting[aria-checked=true] .ytt-setting-switch::after{background:var(--ytt-setting-accent)}
  .ytt-setting[aria-checked=true] .ytt-setting-switch::after{inset-inline-start:16px}
`;

function containsSelector(node: Node, selector: string): boolean {
  return (
    node instanceof Element &&
    (node.matches(selector) ||
      Boolean(node.firstElementChild !== null && node.querySelector(selector)))
  );
}

function desktopAnchor(menus: readonly Element[]): Element | undefined {
  const anchors: Element[] = [];
  for (const scope of menus) {
    if (scope.closest('tp-yt-iron-dropdown[aria-hidden="true"]') !== null)
      continue;
    const rows = [
      ...scope.querySelectorAll("ytd-compact-link-renderer"),
    ].filter((row) => read(row, "data", "icon", "iconType") === "KEYBOARD");
    const [anchor] = rows;
    if (rows.length === 1 && anchor !== undefined) anchors.push(anchor);
  }
  const opened = anchors.filter(
    (anchor) => anchor.closest("tp-yt-iron-dropdown[opened]") != null,
  );
  const eligible = opened.length > 0 ? opened : anchors;
  return eligible.length === 1 ? eligible[0] : eligible.find(visible);
}

function mobileRow(title: HTMLSpanElement) {
  function block(className: string, ...children: Element[]): HTMLDivElement {
    const element = document.createElement("div");
    element.className = className;
    element.append(...children);
    return element;
  }

  const icon = document.createElement("c3-icon");
  icon.append(svg(watchedIcon));
  const shape = document.createElement("switch-shape");
  shape.className = "ytSwitchShapeHost";
  shape.setAttribute("aria-hidden", "true");
  const track = document.createElement("div");
  const knob = document.createElement("div");
  shape.append(track, knob);
  const row = block(
    "setting-generic-category-block",
    block("setting-generic-category-icon", icon),
    block("setting-generic-category-title-block", title),
    block("setting-boolean-toggle-button", shape),
  );
  return {
    row,
    reflect(checked: boolean) {
      track.className = checked
        ? "ytSwitchShapeTrack ytSwitchShapeTrackActive"
        : "ytSwitchShapeTrack";
      knob.className = checked
        ? "ytSwitchShapeKnob ytSwitchShapeKnobActive"
        : "ytSwitchShapeKnob";
    },
  };
}

function watchedControl() {
  const button = document.createElement("button");
  button.type = "button";
  button.className = mobile
    ? "ytt-setting setting-generic-category"
    : "ytt-setting";
  button.setAttribute("role", mobile ? "switch" : "menuitemcheckbox");
  const title = document.createElement("span");
  title.className = mobile ? "title-text" : "ytt-setting-title";
  title.textContent = message("watched");
  const native = mobile ? mobileRow(title) : undefined;
  if (native !== undefined) button.append(native.row);
  else {
    const knob = document.createElement("span");
    knob.className = "ytt-setting-switch";
    knob.setAttribute("aria-hidden", "true");
    button.append(svg(watchedIcon), title, knob);
  }
  function reflect(): void {
    const checked = enabled("showWatched");
    button.setAttribute("aria-checked", String(checked));
    native?.reflect(checked);
  }
  reflect();
  return { button, reflect };
}

export function settings(): void {
  if (!mobile) GM_addStyle(desktopRules);
  audioControl();
  let watched: ReturnType<typeof watchedControl> | undefined;
  let mounted: Element | null = null;

  function mount(menus: readonly Element[] = [], scope?: Element): void {
    const anchor = mobile ? undefined : desktopAnchor(menus);
    if (anchor === undefined && scope === undefined) {
      if (mounted !== null) {
        mounted.remove();
        mounted = null;
        watched = undefined;
      }
      return;
    }
    if (
      mounted !== null &&
      (anchor !== undefined
        ? mounted.previousElementSibling === anchor
        : mounted.parentElement === scope)
    )
      return;
    mounted?.remove();
    const group = document.createElement(
      mobile ? "ytm-setting-boolean-renderer" : "div",
    );
    group.className = "ytt-setting-group";
    mounted = group;

    watched = watchedControl();
    const { button } = watched;
    activation(button, () => {
      if (watched?.button === button && button.isConnected) flip("showWatched");
    });
    group.append(button);
    if (anchor !== undefined) anchor.after(group);
    else scope?.append(group);
  }

  listen("showWatched", () => {
    watched?.reflect();
  });
  if (mobile) {
    app((root, signal) => {
      const render = () => {
        const scope =
          location.pathname === "/select_site"
            ? [...root.querySelectorAll("ytm-settings")].find(visible)
            : undefined;
        mount([], scope);
      };
      const observer = new MutationObserver(render);
      let watching = false;
      function sync(): void {
        const active = location.pathname === "/select_site";
        if (active !== watching) {
          watching = active;
          if (active)
            observer.observe(root, {
              subtree: true,
              childList: true,
              attributes: true,
              attributeFilter: ["hidden", "style", "class"],
            });
          else observer.disconnect();
        }
        render();
      }
      navigation(sync, signal);
      signal.addEventListener(
        "abort",
        () => {
          observer.disconnect();
          mounted?.remove();
          mounted = null;
          watched = undefined;
        },
        { once: true },
      );
      sync();
    });
  } else {
    let observed: Element | null = null;
    let menus: Element[] = [];
    let deadline: number | undefined;
    const observer = new MutationObserver((records) => {
      const selector =
        observed === document.body ? popupSelector : menuSelector;
      const changed = records.some(
        ({ target, type, attributeName, addedNodes, removedNodes }) =>
          menus.some(
            (menu) =>
              menu.contains(target) ||
              (type === "attributes" && target.contains(menu)),
          ) ||
          (attributeName === "menu-style" &&
            target instanceof Element &&
            target.matches(menuSelector)) ||
          [...addedNodes, ...removedNodes].some((node) =>
            containsSelector(node, selector),
          ),
      );
      if (changed) sync();
    });
    const popupParents = new MutationObserver((records) => {
      const changed = records.some(({ addedNodes, removedNodes }) =>
        [...addedNodes, ...removedNodes].some((node) =>
          containsSelector(node, `ytd-app,${popupSelector}`),
        ),
      );
      if (!changed && !(observed !== null && !observed.isConnected)) return;
      const popup = document.querySelector(popupSelector);
      if (popup === null || popup === observed) watchPopupParents(popup);
      sync();
    });

    function watchPopupParents(popup: Element | null): void {
      popupParents.disconnect();
      for (
        let parent: Element | null =
          popup?.parentElement ??
          document.querySelector("ytd-app") ??
          document.body;
        parent !== null;
        parent = parent.parentElement
      ) {
        popupParents.observe(parent, { childList: true });
        if (parent === document.body) break;
      }
    }

    function stopObserving(): void {
      observer.disconnect();
      window.clearTimeout(deadline);
      deadline = undefined;
      observed = null;
      menus = [];
    }

    function observe(root: Element): void {
      if (observed === root) return;
      stopObserving();
      observed = root;
      observer.observe(root, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: [
          "hidden",
          "opened",
          "aria-hidden",
          "style",
          "class",
          "menu-style",
        ],
      });
      if (root !== document.body) watchPopupParents(root);
    }

    function sync(): void {
      const popup = document.querySelector(popupSelector);
      if (popup !== null) observe(popup);
      else if (observed !== null && observed !== document.body) stopObserving();
      menus = popup !== null ? [...popup.querySelectorAll(menuSelector)] : [];
      mount(menus);
    }

    document.addEventListener(
      "iron-overlay-opened",
      (event) => {
        const [overlay] = event.composedPath();
        if (
          overlay instanceof Element &&
          overlay.closest(popupSelector) !== null &&
          containsSelector(overlay, menuSelector)
        )
          sync();
      },
      true,
    );
    document.addEventListener(
      "click",
      (event) => {
        if (
          !event
            .composedPath()
            .some((node) => node instanceof Element && node.id === "avatar-btn")
        )
          return;
        const popup = document.querySelector(popupSelector);
        observe(popup ?? document.body);
        if (popup === null) {
          window.clearTimeout(deadline);
          deadline = window.setTimeout(stopObserving, 3000);
        }
        window.setTimeout(sync, 0);
      },
      true,
    );
    app(() => {
      sync();
      if (observed === null) watchPopupParents(null);
    });
  }
}
