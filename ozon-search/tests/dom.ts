import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { Script } from 'node:vm';
import { JSDOM, VirtualConsole } from 'jsdom';

export type Artifact = 'compiled' | 'user';
export const artifacts: readonly Artifact[] = ['compiled', 'user'];

export async function withDom(artifact: Artifact, html: string, path: string, run: (dom: Fixture, code: string) => Promise<void>) {
  const code = await readFile(new URL(artifact === 'compiled' ? '../.build/ozon-search.js' : '../ozon-search.user.js', import.meta.url), 'utf8');
  const dom = new Fixture(html, path);
  try {
    await run(dom, code);
    assert.deepEqual(dom.errors, []);
  } finally {
    dom.close();
  }
}

export class Fixture {
  readonly errors: Error[] = [];
  readonly dom: JSDOM;
  readonly window: JSDOM['window'];

  constructor(html: string, path: string) {
    const console = new VirtualConsole();
    console.on('jsdomError', error => { this.errors.push(error); });
    this.dom = new JSDOM(html, {
      url: new URL(path, 'https://www.ozon.ru').href,
      runScripts: 'outside-only',
      pretendToBeVisual: true,
      virtualConsole: console,
    });
    this.window = this.dom.window;
    const window = this.window;
    function rejectNetwork() { throw new Error('Unexpected network request in Ozon fixture'); }
    Object.defineProperties(window, {
      XMLHttpRequest: { value: rejectNetwork },
      WebSocket: { value: rejectNetwork },
      fetch: { value: rejectNetwork },
    });
    const navigation = new window.EventTarget();
    Object.defineProperty(window, 'navigation', { value: navigation, configurable: true });
    for (const method of ['pushState', 'replaceState'] as const) {
      const original = window.history[method].bind(window.history);
      window.history[method] = (...args) => {
        original(...args);
        if (window.navigation === navigation) navigation.dispatchEvent(new window.Event('currententrychange'));
      };
    }
    window.addEventListener('popstate', () => {
      if (window.navigation === navigation) navigation.dispatchEvent(new window.Event('currententrychange'));
    });
  }

  close() {
    this.window.close();
  }

  run(code: string): void {
    new Script(code).runInContext(this.dom.getInternalVMContext());
  }

  evaluate<Result, Input = undefined>(callback: (input: Input) => Result, input?: Input): Promise<Awaited<Result>>;
  evaluate<Input>(callback: (input: Input) => unknown, input?: Input): Promise<unknown> {
    return this.invoke(callback, input);
  }

  async invoke<Input>(
    ...args: [callback: (input: Input) => unknown, input: Input | undefined] |
      [callback: (element: HTMLElement, input: Input) => unknown, input: Input | undefined, target: HTMLElement]
  ): Promise<unknown> {
    const [callback, input, target] = args;
    const prefix = target === undefined ? '' : 'window.fixtureTarget, ';
    const script = new Script(`(${callback.toString()})(${prefix}${JSON.stringify(input)})`);
    if (target !== undefined) Reflect.set(this.window, 'fixtureTarget', target);
    try {
      const result: unknown = script.runInContext(this.dom.getInternalVMContext());
      return structuredClone(await result);
    } finally {
      if (target !== undefined) Reflect.deleteProperty(this.window, 'fixtureTarget');
    }
  }

  frame(): Promise<void> {
    return new Promise(resolve => {
      this.window.requestAnimationFrame(() => { resolve(); });
    });
  }

  async afterLayout(): Promise<void> {
    await this.frame();
    await this.frame();
  }

  async until<Input = undefined>(predicate: (input: Input) => unknown, input?: Input): Promise<void> {
    await waitFor(() => this.evaluate(predicate, input), predicate.toString());
  }

  async atPath(path: string): Promise<void> {
    await waitFor(() => this.window.location.pathname === path, path);
  }

  addStyle(css: string) {
    const style = this.window.document.createElement('style');
    style.textContent = css;
    this.window.document.head.append(style);
  }

  find(selector: string) {
    return new Selection(this, selector);
  }

  control(role: 'spinbutton' | 'switch' | 'status', label?: string) {
    const selector = `[role="${role}"]`;
    if (role === 'switch' && label !== undefined) {
      return new Selection(this, selector, element => element.closest('label')?.textContent === label);
    }
    return this.find(`${selector}${label === undefined ? '' : `[aria-label="${label}"]`}`);
  }
}

async function waitFor(condition: () => unknown, description: string): Promise<void> {
  for (let attempts = 0; attempts < 150; attempts++) {
    const ready = Boolean(await condition());
    if (ready) return;
    await delay(10);
  }
  assert.fail(`Fixture condition did not become true: ${description}`);
}

class Selection {
  readonly fixture: Fixture;
  readonly selector: string;
  readonly matches: (node: HTMLElement) => boolean;

  constructor(fixture: Fixture, selector: string, matches: (node: HTMLElement) => boolean = () => true) {
    this.fixture = fixture;
    this.selector = selector;
    this.matches = matches;
  }

  all(): HTMLElement[] {
    const selector = this.selector.replace(/:visible$/, '');
    const nodes = [...this.fixture.window.document.querySelectorAll<HTMLElement>(selector)].filter(this.matches);
    return selector === this.selector ? nodes : nodes.filter(node => this.visible(node));
  }

  visible(node = this.all()[0]): boolean {
    return node !== undefined && this.fixture.window.getComputedStyle(node).display !== 'none';
  }

  count(): number { return this.all().length; }

  async waitFor(state: 'present' | 'absent' = 'present'): Promise<void> {
    await waitFor(() => (this.count() > 0) === (state === 'present'), `${this.selector} is ${state}`);
  }

  async element(): Promise<HTMLElement> {
    await this.waitFor();
    const element = this.all()[0];
    assert.ok(element !== undefined);
    return element;
  }

  evaluate<Result, Input = undefined>(callback: (element: HTMLElement, input: Input) => Result, input?: Input): Promise<Awaited<Result>>;
  async evaluate<Input>(callback: (element: HTMLElement, input: Input) => unknown, input?: Input): Promise<unknown> {
    return this.fixture.invoke(callback, input, await this.element());
  }

  async input(): Promise<HTMLInputElement> {
    const element = await this.element();
    assert.ok(element instanceof this.fixture.window.HTMLInputElement);
    return element;
  }

  async fill(value: string): Promise<void> {
    const input = await this.input();
    input.value = value;
    input.dispatchEvent(new this.fixture.window.Event('input', { bubbles: true }));
  }

  async press(key: string): Promise<void> {
    (await this.element()).dispatchEvent(new this.fixture.window.KeyboardEvent('keydown', { key, bubbles: true }));
  }

  async setChecked(checked: boolean): Promise<void> {
    const input = await this.input();
    if (input.checked !== checked) input.click();
    assert.equal(input.checked, checked);
  }

  async attribute(name: string): Promise<string | null> {
    return (await this.element()).getAttribute(name);
  }

  async value(): Promise<string> {
    return (await this.input()).value;
  }
}
