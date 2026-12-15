import { mobile, svg } from "./dom.ts";
import { mobileIconRenderer } from "./mobile-icons.ts";
import {
  actions,
  menuIcons,
  watchMenuIcons,
  type Action,
} from "./feedback-menu.ts";

const retryDelays = [800, 2400];
const renderTimeout = 5000;

export function feedbackIcons(
  signal: AbortSignal,
  update: (action: Action, path: string) => void,
) {
  const paths = new Map<Action, string>();
  const lifetime = new AbortController();
  const pending = lifetime.signal;
  const requested = new Set<Action>();
  const timers = new Map<Action, number>();
  let mobileRenderer: ReturnType<typeof mobileIconRenderer>;

  function clearTimer(action: Action): void {
    window.clearTimeout(timers.get(action));
    timers.delete(action);
  }

  pending.addEventListener(
    "abort",
    () => {
      timers.forEach((_, action) => {
        clearTimer(action);
      });
    },
    { once: true },
  );

  function collect(action: Action, source: Element): void {
    if (pending.aborted || paths.has(action)) return;
    const shapes = source.querySelectorAll("svg path");
    const shape = shapes[0];
    if (shapes.length !== 1 || shape === undefined) return;
    const path = shape.getAttribute("d")?.trim();
    if (
      path === undefined ||
      path === "" ||
      !/^[Mm]/.test(path) ||
      !/[aAcChHlLqQsStTvV]/.test(path)
    )
      return;
    if (
      typeof SVGPathElement !== "undefined" &&
      shape instanceof SVGPathElement
    ) {
      try {
        if (!(shape.getTotalLength() > 0)) return;
      } catch {
        return;
      }
    }
    clearTimer(action);
    paths.set(action, path);
    if (paths.size === actions.length) lifetime.abort();
    update(action, path);
  }

  function loadMobileIcon(action: Action, attempt = 0): void {
    if (pending.aborted || paths.has(action)) return;
    const iconName =
      action === "channel" ? "dismissal" : menuIcons[action].toLowerCase();
    const deadline = window.setTimeout(retry, renderTimeout);
    timers.set(action, deadline);

    function retry(): void {
      if (timers.get(action) !== deadline) return;
      clearTimer(action);
      const delay = retryDelays[attempt];
      if (delay !== undefined)
        timers.set(
          action,
          window.setTimeout(() => {
            loadMobileIcon(action, attempt + 1);
          }, delay),
        );
    }

    function draw(paint: unknown): void {
      if (timers.get(action) !== deadline) return;
      if (typeof paint === "function") {
        const source = document.createElement("span");
        Reflect.apply(paint, undefined, [source]);
        collect(action, source);
      }
      if (!paths.has(action)) retry();
    }

    try {
      mobileRenderer ??= mobileIconRenderer();
      if (mobileRenderer === undefined) {
        retry();
        return;
      }
      void Promise.resolve(mobileRenderer(iconName)).then(draw).catch(retry);
    } catch {
      retry();
    }
  }

  function loadDesktopIcons(): void {
    const container = document.createElement("div");
    container.hidden = true;
    const sources = actions.map((action) => {
      const icon = document.createElement("yt-icon");
      icon.setAttribute("icon", "yt-icons:" + menuIcons[action].toLowerCase());
      container.append(icon);
      return { action, icon };
    });
    const readIcons = (): void => {
      for (const { action, icon } of sources) collect(action, icon);
    };
    const observer = new MutationObserver(readIcons);
    observer.observe(container, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["d"],
    });
    pending.addEventListener(
      "abort",
      () => {
        observer.disconnect();
        container.remove();
      },
      { once: true },
    );
    document.body.append(container);
    readIcons();
  }

  let started = false;
  function render(action: Action): SVGSVGElement | undefined {
    if (!started) {
      started = true;
      signal.addEventListener(
        "abort",
        () => {
          lifetime.abort();
        },
        {
          once: true,
          signal: pending,
        },
      );
      if (!mobile) loadDesktopIcons();
      if (!pending.aborted) watchMenuIcons(pending, collect);
    }
    const path = paths.get(action);
    if (path !== undefined && path !== "") return svg(path);
    if (mobile && !pending.aborted && !requested.has(action)) {
      requested.add(action);
      loadMobileIcon(action);
    }
    return undefined;
  }

  return render;
}
