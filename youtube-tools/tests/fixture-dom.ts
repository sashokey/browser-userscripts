import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { Script } from "node:vm";
import { JSDOM, VirtualConsole } from "jsdom";

export const hosts = ["www.youtube.com", "m.youtube.com"] as const;
export type Host = (typeof hosts)[number];

type Listener = (
  key: string,
  previous: unknown,
  value: unknown,
  remote: boolean,
) => void;
export type Preferences = {
  values: Map<string, unknown>;
  listeners: Set<Listener>;
};

export function preferences(
  initial: Record<string, unknown> = {},
): Preferences {
  return { values: new Map(Object.entries(initial)), listeners: new Set() };
}

export type FixtureOptions = {
  host: Host | "music.youtube.com";
  html: string;
  path?: string;
  language?: string;
  direction?: "ltr" | "rtl";
  storage?: Preferences;
  fetch?: typeof fetch;
  prepare?: (fixture: Fixture) => void;
};

export function appTag(host: Host): string {
  return host === "m.youtube.com" ? "ytm-app" : "ytd-app";
}

const artifact =
  process.env["YOUTUBE_TOOLS_ARTIFACT"] ?? "youtube-tools.user.js";

export async function withFixture(
  options: FixtureOptions,
  run: (fixture: Fixture) => Promise<void> | void,
): Promise<void> {
  const code = await readFile(
    new URL(`../${artifact}`, import.meta.url),
    "utf8",
  );
  const errors: Error[] = [];
  const console = new VirtualConsole();
  console.on("jsdomError", (error) => {
    errors.push(error);
  });
  const dom = new JSDOM(
    `<!doctype html><html lang="${options.language ?? "en-US"}" dir="${options.direction ?? "ltr"}"><body>${options.html}</body></html>`,
    {
      url: new URL(options.path ?? "/", `https://${options.host}`).href,
      runScripts: "outside-only",
      pretendToBeVisual: true,
      virtualConsole: console,
    },
  );
  const fixture = new Fixture(dom, options);
  try {
    options.prepare?.(fixture);
    fixture.execute(code);
    await fixture.settle();
    await run(fixture);
    assert.deepEqual(errors, []);
  } finally {
    fixture.close();
  }
}

export class Fixture {
  readonly window: JSDOM["window"];
  readonly document: Document;
  readonly dom: JSDOM;
  readonly storage: Preferences;
  readonly local: Set<Listener> = new Set();
  frameClock?: TestContext["mock"]["timers"];
  readonly geometry = new WeakMap<Element, DOMRect>();
  readonly resizeObservers = new Set<
    ResizeObserver & { targets: Set<Element>; callback: ResizeObserverCallback }
  >();

  constructor(dom: JSDOM, options: FixtureOptions) {
    this.dom = dom;
    this.window = dom.window;
    this.document = dom.window.document;
    this.storage = options.storage ?? preferences();
    const { window, document } = this;
    const observers = this.resizeObservers;
    const head = document.head;
    function rejectNetwork() {
      throw new Error("Unexpected network request in YouTube fixture");
    }
    Object.defineProperties(window, {
      XMLHttpRequest: { value: rejectNetwork },
      WebSocket: { value: rejectNetwork },
      fetch: {
        value:
          options.fetch ??
          (() =>
            Promise.reject(
              new Error("Unexpected network request in YouTube fixture"),
            )),
      },
      unsafeWindow: { value: window },
      matchMedia: {
        value: (media: string) =>
          Object.assign(new window.EventTarget(), { media, matches: false }),
      },
      ResizeObserver: {
        value: class {
          readonly targets = new Set<Element>();
          readonly callback: ResizeObserverCallback;
          constructor(callback: ResizeObserverCallback) {
            this.callback = callback;
          }
          observe(target: Element) {
            this.targets.add(target);
            observers.add(this);
          }
          unobserve(target: Element) {
            this.targets.delete(target);
            if (this.targets.size === 0) observers.delete(this);
          }
          disconnect() {
            this.targets.clear();
            observers.delete(this);
          }
        },
      },
      GM_getValue: {
        value: (key: string, fallback: unknown) =>
          this.storage.values.get(key) ?? fallback,
      },
      GM_setValue: {
        value: (key: string, value: unknown) => {
          this.change(key, value);
        },
      },
      GM_addValueChangeListener: {
        value: (key: string, listener: Listener) => {
          const notify: Listener = (name, previous, value, remote) => {
            if (name === key) listener(name, previous, value, remote);
          };
          this.local.add(notify);
          this.storage.listeners.add(notify);
          return this.local.size;
        },
      },
      GM_addStyle: {
        value: (css: string) => {
          const style = document.createElement("style");
          style.textContent = css;
          head.append(style);
          return style;
        },
      },
    });
    Object.defineProperty(document.documentElement, "clientWidth", {
      value: 800,
    });
    const style = document.createElement("style");
    style.textContent = "* { overflow-x: visible }";
    head.prepend(style);
    const geometry = this.geometry;
    window.Element.prototype.getBoundingClientRect = function (this: Element) {
      return (
        geometry.get(this) ??
        rectangle(0, 0, this.isConnected ? 240 : 0, this.isConnected ? 100 : 0)
      );
    };
    window.Element.prototype.getClientRects = function (this: Element) {
      if (!displayed(this, window))
        return Object.assign([], { item: () => null });
      const rect = this.getBoundingClientRect();
      return Object.assign([rect], {
        item: (index: number) => (index === 0 ? rect : null),
      });
    };
  }

  execute(code: string): void {
    new Script(code).runInContext(this.dom.getInternalVMContext());
  }

  evaluate<Result, Input = undefined>(
    callback: (input: Input) => Result,
    input?: Input,
  ): Promise<Awaited<Result>>;
  evaluate<Input>(
    callback: (input: Input) => unknown,
    input?: Input,
  ): Promise<unknown> {
    const result: unknown = new Script(
      `(${callback.toString()})(${JSON.stringify(input)})`,
    ).runInContext(this.dom.getInternalVMContext());
    return Promise.resolve(result).then((value) => structuredClone(value));
  }

  close(): void {
    for (const listener of this.local) this.storage.listeners.delete(listener);
    this.window.close();
  }

  change(key: string, value: unknown, remote = false): void {
    const previous = this.storage.values.get(key);
    this.storage.values.set(key, value);
    for (const listener of this.storage.listeners) {
      listener(key, previous, value, remote || !this.local.has(listener));
    }
  }

  navigate(path: string): void {
    this.window.history.pushState({}, "", path);
    const mobile = this.window.location.hostname === "m.youtube.com";
    this.signal(
      mobile ? this.window : this.document,
      mobile ? "state-navigateend" : "yt-navigate-finish",
    );
  }

  signal(target: EventTarget, name: string): void {
    target.dispatchEvent(new this.window.Event(name, { bubbles: true }));
  }

  resize(target: Element): void {
    const entry = {
      target,
      contentRect: target.getBoundingClientRect(),
      borderBoxSize: [],
      contentBoxSize: [],
      devicePixelContentBoxSize: [],
    };
    for (const observer of [...this.resizeObservers])
      if (observer.targets.has(target)) observer.callback([entry], observer);
  }

  element(selector: string): HTMLElement {
    const target = this.document.querySelector(selector);
    assert.ok(
      target instanceof this.window.HTMLElement,
      `Missing fixture element ${selector}`,
    );
    return target;
  }

  visible(selector: string): boolean {
    const element = this.document.querySelector(selector);
    return (
      element !== null &&
      element.getClientRects().length > 0 &&
      this.window.getComputedStyle(element).visibility !== "hidden"
    );
  }

  async until(predicate: () => unknown): Promise<void> {
    for (let attempt = 0; attempt < 100; attempt++) {
      const ready = Boolean(predicate());
      if (ready) return;
      await delay(15);
    }
    assert.fail(
      `Fixture condition did not become true: ${predicate.toString()}`,
    );
  }

  async settle(): Promise<void> {
    await new Promise<void>((resolve) => {
      this.window.requestAnimationFrame(() => {
        resolve();
      });
      this.frameClock?.tick(17);
    });
  }
}

export function rectangle(
  x: number,
  y: number,
  width: number,
  height: number,
): DOMRect {
  return {
    x,
    y,
    width,
    height,
    left: x,
    top: y,
    right: x + width,
    bottom: y + height,
    toJSON: () => ({ x, y, width, height }),
  };
}

function displayed(element: Element, window: JSDOM["window"]): boolean {
  for (
    let node: Element | null = element;
    node !== null;
    node = node.parentElement
  ) {
    if (
      node.hasAttribute("hidden") ||
      window.getComputedStyle(node).display === "none"
    )
      return false;
  }
  return element.isConnected;
}
