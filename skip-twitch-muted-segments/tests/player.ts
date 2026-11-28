import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Script } from 'node:vm';
import { JSDOM, VirtualConsole } from 'jsdom';

type Artifact = 'src' | 'user';
export const artifacts: readonly Artifact[] = ['src', 'user'];
export const playerSelector = '[data-a-target="video-player"]';
export const barSelector = '[data-a-target="player-seekbar"]';

interface Options {
  segments?: string;
  duration?: number;
  path?: string;
  empty?: boolean;
  deferScript?: boolean;
}

export function segment(start: string, width: string, color = 'rgb(255, 0, 0)', property = 'left'): string {
  return `<span data-test-selector="seekbar-segment__segment" style="${property}:${start};width:${width};background-color:${color}"></span>`;
}

export const mutedRange = segment('10%', '10%');

function playerHtml({ segments = mutedRange, duration = 10 }: Options): string {
  return `<div data-a-target="video-player"><video muted></video><div data-a-target="player-seekbar">${segments}</div><span data-a-target="player-seekbar-duration" data-a-value="${duration}"></span></div>`;
}

export async function withPlayer(artifact: Artifact, run: (fixture: PlayerFixture) => void, options: Options = {}): Promise<void> {
  const errors: Error[] = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error));
  const dom = new JSDOM(`<!doctype html><body>${options.empty ? '' : playerHtml(options)}</body>`, {
    url: new URL(options.path ?? '/videos/123456', 'https://fixture.invalid').href,
    runScripts: 'outside-only',
    virtualConsole,
  });
  try {
    const code = await readFile(new URL(artifact === 'src' ? '../.build/skip-twitch-muted-segments.js' : '../skip-twitch-muted-segments.user.js', import.meta.url), 'utf8');
    const fixture = new PlayerFixture(dom, code);
    if (!options.empty) fixture.attachMedia();
    if (!options.deferScript) fixture.execute();
    run(fixture);
    assert.deepEqual(errors, []);
  } finally {
    dom.window.close();
  }
}

class PlayerFixture {
  readonly window: JSDOM['window'];
  readonly document: Document;
  readonly resources = { listeners: 0, intervals: 0, scans: 0 };
  readonly execute: () => void;

  constructor(dom: JSDOM, code: string) {
    const { window } = dom;
    const { document } = window;
    this.window = window;
    this.document = document;
    this.execute = () => { new Script(code).runInContext(dom.getInternalVMContext()); };

    function rejectNetwork() { throw new Error('Unexpected network request in Twitch fixture'); }
    Object.defineProperties(window, {
      fetch: { value: rejectNetwork },
      XMLHttpRequest: { value: rejectNetwork },
      WebSocket: { value: rejectNetwork },
    });
    window.HTMLElement.prototype.getClientRects = function (this: HTMLElement) {
      const box = { x: 0, y: 0, left: 0, top: 0, width: 200, height: 40, right: 200, bottom: 40, toJSON: () => ({ width: 200, height: 40 }) };
      const rects = this.isConnected && window.getComputedStyle(this).display !== 'none' ? [box] : [];
      return Object.assign(rects, { item: (index: number) => rects[index] ?? null });
    };
    const resources = this.resources;
    const events = new Set(['timeupdate', 'playing', 'seeking', 'seeked', 'loadedmetadata', 'durationchange', 'popstate', 'pageshow']);
    const add: unknown = Reflect.get(window.EventTarget.prototype, 'addEventListener');
    if (typeof add !== 'function') throw new Error('Missing event listener API');
    window.EventTarget.prototype.addEventListener = function (this: EventTarget, type, listener, options) {
      if ((this === document || this === window) && events.has(type)) resources.listeners++;
      Reflect.apply(add, this, [type, listener, options]);
    };
    const setInterval = window.setInterval.bind(window);
    window.setInterval = (handler, delay, ...args: unknown[]) => {
      resources.intervals++;
      return setInterval(handler, delay, ...args);
    };
    const select = document.querySelectorAll.bind(document);
    document.querySelectorAll = (selector: string) => {
      if (selector === `${playerSelector} video`) resources.scans++;
      return select(selector);
    };
  }

  target(selector: string): HTMLElement {
    const element = this.document.querySelector(selector);
    assert.ok(element instanceof this.window.HTMLElement, `Missing ${selector}`);
    return element;
  }

  video(): HTMLVideoElement {
    const video = this.document.querySelector('video');
    assert.ok(video);
    return video;
  }

  attachMedia(): void {
    Object.defineProperties(this.video(), {
      duration: { value: 10 },
      readyState: { value: 1 },
      paused: { value: true, writable: true },
    });
  }

  installPlayer(options: Options = {}): void {
    this.document.body.innerHTML = playerHtml(options);
    this.attachMedia();
  }

  signal(type: string): void {
    this.video().dispatchEvent(new this.window.Event(type));
  }

  resume(): void {
    Object.defineProperty(this.video(), 'paused', { value: false });
    this.signal('playing');
  }

  seek(time = 1.2, play = true): void {
    const video = this.video();
    Object.defineProperty(video, 'paused', { value: true });
    video.currentTime = time;
    this.signal('seeking');
    this.signal('seeked');
    if (play) this.resume();
  }

  navigate(path: string): void {
    this.window.history.pushState({}, '', path);
  }

  assertTime(minimum: number, maximum = minimum): void {
    const actual = this.video().currentTime;
    assert.ok(actual >= minimum && actual <= maximum, `Expected position ${minimum}–${maximum}, got ${actual}`);
  }
}
