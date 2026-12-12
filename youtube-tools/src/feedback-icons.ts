import { mobile, svg } from "./dom.ts";
import {
  actions,
  menuIcons,
  watchMenuIcons,
  type Action,
} from "./feedback-menu.ts";
import { message } from "./language.ts";

export function feedbackIcons(
  signal: AbortSignal,
  update: (action: Action, path: string) => void,
) {
  const paths = new Map<Action, string>();
  const lifetime = new AbortController();
  const pending = lifetime.signal;

  function collect(action: Action, source: Element): void {
    if (pending.aborted || paths.has(action)) return;
    const shapes = source.querySelectorAll("svg path");
    const shape = shapes[0];
    if (shapes.length !== 1 || !shape) return;
    const path = shape.getAttribute("d")?.trim();
    if (!path || !/^[Mm]/.test(path) || !/[aAcChHlLqQsStTvV]/.test(path))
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
    paths.set(action, path);
    if (paths.size === actions.length) lifetime.abort();
    update(action, path);
  }

  function loadNamedIcons(): void {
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
  function render(action: Action): SVGSVGElement | string {
    if (!started) {
      started = true;
      signal.addEventListener("abort", () => lifetime.abort(), {
        once: true,
        signal: pending,
      });
      if (!mobile) loadNamedIcons();
      if (!pending.aborted) watchMenuIcons(pending, collect);
    }
    const path = paths.get(action);
    return path ? svg(path) : message(action);
  }

  return render;
}
