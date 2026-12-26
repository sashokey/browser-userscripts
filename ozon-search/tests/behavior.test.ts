import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { artifacts, withDom, type Artifact, type Fixture } from './dom.ts';
import { initialProducts, listing, priceFilter, product } from './fixtures/listing.ts';

interface ListingOptions {
  products?: string;
  path?: string;
  session?: unknown;
  prepare?: (dom: Fixture) => Promise<void>;
}

async function withListing(artifact: Artifact, run: (dom: Fixture, code: string) => Promise<void>, options: ListingOptions = {}) {
  await withDom(artifact, listing(options.products ?? initialProducts), options.path ?? '/category/example-123/', async (dom, code) => {
    if (options.session !== undefined) dom.window.sessionStorage.setItem('ozon-rating-range', JSON.stringify(options.session));
    await options.prepare?.(dom);
    dom.run(code);
    await dom.control('spinbutton', 'Оценка от').waitFor();
    await run(dom, code);
  });
}

async function input(dom: Fixture, name: string, value: string) {
  const control = dom.control('spinbutton', name);
  await control.fill(value);
  await control.press('Enter');
}

async function visibleCards(dom: Fixture, expected: string[]) {
  await dom.until(expected => {
    const ids = [...document.querySelectorAll('.tile-root')].filter(card => getComputedStyle(card).display !== 'none').map(card => card.id);
    return JSON.stringify(ids) === JSON.stringify(expected);
  }, expected);
  assert.deepEqual(dom.find('.tile-root:visible').all().map(card => card.id), expected);
}

async function expectFilteredCards(dom: Fixture, expected: string[], reason: string) {
  await dom.afterLayout();
  assert.deepEqual(dom.find('.tile-root:visible').all().map(card => card.id), expected, reason);
}

async function trackResources(dom: Fixture) {
  await dom.evaluate(() => {
    const resources = { listeners: 0, observers: 0, intervals: new Set<number>(), intervalTicks: 0 };
    Reflect.defineProperty(window, 'ozonTestResources', { value: resources });
    const add: unknown = Reflect.get(EventTarget.prototype, 'addEventListener');
    if (typeof add !== 'function') throw new Error('Missing native listener API');
    EventTarget.prototype.addEventListener = function (this: EventTarget, type: string, callback: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) {
      if (this === document || this === window || this === window.navigation) resources.listeners++;
      Reflect.apply(add, this, [type, callback, options]);
    };
    window.MutationObserver = class extends MutationObserver {
      constructor(callback: MutationCallback) {
        super(callback);
        resources.observers++;
      }
    };
    const interval = window.setInterval.bind(window);
    const clear = window.clearInterval.bind(window);
    Reflect.defineProperty(window, 'setInterval', { value: function (callback: TimerHandler, timeout?: number, ...args: unknown[]) {
      const counted = typeof callback === 'function' ? (...values: unknown[]) => {
        resources.intervalTicks++;
        Reflect.apply(callback, window, values);
      } : callback;
      const id: unknown = Reflect.apply(interval, window, [counted, timeout, ...args]);
      if (typeof id !== 'number') throw new Error('Invalid browser timer');
      resources.intervals.add(id);
      return id;
    } });
    Reflect.defineProperty(window, 'clearInterval', { value: function (id?: number) {
      if (id !== undefined) resources.intervals.delete(id);
      Reflect.apply(clear, window, [id]);
    } });
    const push: unknown = Reflect.get(history, 'pushState');
    const replace: unknown = Reflect.get(history, 'replaceState');
    Reflect.defineProperty(window, 'originalHistoryMethods', { value: [push, replace] });
  });
}

async function resources(dom: Fixture) {
  return dom.evaluate(() => {
    const value: unknown = Reflect.get(window, 'ozonTestResources');
    if (typeof value !== 'object' || value === null) throw new Error('Missing fixture resources');
    const listeners: unknown = Reflect.get(value, 'listeners');
    const observers: unknown = Reflect.get(value, 'observers');
    const intervalTicks: unknown = Reflect.get(value, 'intervalTicks');
    const intervals: unknown = Reflect.get(value, 'intervals');
    if (typeof listeners !== 'number' || typeof observers !== 'number' || typeof intervalTicks !== 'number' || !(intervals instanceof Set)) throw new Error('Invalid fixture resources');
    return { listeners, observers, intervalTicks, intervals: intervals.size, styles: document.querySelectorAll('#ozon-rating-range-style').length };
  });
}

for (const artifact of artifacts) {
  void test(`${artifact}: ignores malformed saved ranges without overwriting them`, async () => {
    const session = { context: '/category/example-123/?&', values: ['4.9', '5', 0, ''] };
    await withListing(artifact, async dom => {
      assert.equal(await dom.control('spinbutton', 'Оценка от').value(), '');
      await visibleCards(dom, ['card101', 'card102', 'card103', 'card104', 'card105']);
      assert.equal(dom.window.sessionStorage.getItem('ozon-rating-range'), JSON.stringify(session));
    }, { session });
  });

  void test(`${artifact}: a late initial pageshow does not schedule another scan`, t => withListing(artifact, async dom => {
    await dom.afterLayout();
    const request = t.mock.method(dom.window, 'requestAnimationFrame');
    dom.window.dispatchEvent(new dom.window.PageTransitionEvent('pageshow', { persisted: false }));
    assert.equal(request.mock.callCount(), 0, 'Initial pageshow must not rescan the listing');
  }));

  void test(`${artifact}: a cached pageshow restores filters and observes subsequent rating changes`, () => withListing(artifact, async dom => {
    await input(dom, 'Оценка от', '4.9');
    await visibleCards(dom, ['card104']);
    const rating = await dom.find('#card101 svg + span').element();
    dom.window.dispatchEvent(new dom.window.PageTransitionEvent('pagehide', { persisted: true }));
    assert.equal(dom.find('[data-ozr]').count(), 0);
    rating.textContent = '5';
    dom.window.dispatchEvent(new dom.window.PageTransitionEvent('pageshow', { persisted: true }));
    await visibleCards(dom, ['card101', 'card104']);
    assert.equal(dom.find('[data-ozr]').count(), 2);
    assert.equal(await dom.control('spinbutton', 'Оценка от').value(), '4.9');
    rating.textContent = '4.7';
    await visibleCards(dom, ['card104']);
  }));

  void test(`${artifact}: reads only added grid cards and tracks their later changes`, () => withListing(artifact, async dom => {
    await input(dom, 'Оценка от', '4.9');
    const { document } = dom.window;
    const root = await dom.find('#layoutPage').element();
    const grid = document.createElement('main');
    grid.dataset['widget'] = 'tileGridDesktop';
    grid.innerHTML = product('card106', '4.1', '250') + product('card107', '5', '20');
    const reads = new Set<string>();
    const getStyle = dom.window.getComputedStyle.bind(dom.window);
    dom.window.getComputedStyle = (node: Element, pseudo?: string | null) => {
      const card = node.closest('.tile-root');
      if (card !== null && node.matches('button')) reads.add(card.id);
      return getStyle(node, pseudo);
    };
    root.append(grid);
    await visibleCards(dom, ['card104', 'card107']);
    assert.deepEqual([...reads].sort(), ['card106', 'card107']);
    const rating = await dom.find('#card106 svg + span').element();
    rating.textContent = '5.0';
    await visibleCards(dom, ['card104', 'card106', 'card107']);
    reads.clear();
    grid.remove();
    await dom.find('#card104 svg + span').evaluate(span => { span.textContent = '4.5'; });
    await visibleCards(dom, []);
    assert.deepEqual([...reads], ['card104']);
    assert.equal(dom.control('status').visible(), true);
    root.append(grid);
    await dom.find('[data-ozr-empty][hidden]').waitFor();
    await visibleCards(dom, ['card106', 'card107']);
    assert.equal(dom.control('status').visible(), false);
  }));

  void test(`${artifact}: preserves simultaneous rating changes when a grid widget is replaced`, () => withListing(artifact, async dom => {
    await input(dom, 'Оценка от', '4.9');
    const grid = dom.window.document.createElement('section');
    grid.dataset['widget'] = 'tileGridDesktop';
    grid.innerHTML = product('card106', '4.1', '250');
    (await dom.find('#layoutPage').element()).append(grid);
    await visibleCards(dom, ['card104']);
    const rating = await dom.find('#card101 svg + span').element();
    grid.dataset['widget'] = 'unrelated';
    rating.textContent = '4.9';
    await visibleCards(dom, ['card101', 'card104', 'card106']);
    grid.dataset['widget'] = 'tileGridDesktop';
    await visibleCards(dom, ['card101', 'card104']);
  }));

  void test(`${artifact}: round-trips a small decimal rating through Enter and session storage`, () => withListing(artifact, async dom => {
    const lower = dom.control('spinbutton', 'Оценка от');
    await input(dom, 'Оценка от', '0,0000001');
    await lower.press('Enter');
    assert.equal(await lower.attribute('aria-invalid'), 'false');
    assert.equal(await lower.value(), '0.0000001');
    await visibleCards(dom, ['card101', 'card102', 'card103', 'card104']);
    const session = dom.window.sessionStorage.getItem('ozon-rating-range');
    assert.ok(session !== null && session !== '');
    const stored: unknown = JSON.parse(session);
    await withListing(artifact, async restored => {
      assert.equal(await restored.control('spinbutton', 'Оценка от').value(), '0.0000001');
      await visibleCards(restored, ['card101', 'card102', 'card103', 'card104']);
    }, { session: stored });
  }));

  void test(`${artifact}: stays idle without URL polling and preserves resources on repeated execution`, () => withListing(artifact, async (dom, code) => {
    const initial = await resources(dom);
    dom.run(code);
    dom.run(code);
    assert.deepEqual(await resources(dom), initial);
    await delay(1200);
    const idle = await resources(dom);
    assert.equal(idle.intervals, 0);
    assert.equal(idle.intervalTicks, 0);
    await input(dom, 'Оценка от', '4.9');
    await visibleCards(dom, ['card104']);
  }, { prepare: trackResources }));

  void test(`${artifact}: stays idle away from listings and resumes after target replacement`, () => withListing(artifact, async (dom, code) => {
    await input(dom, 'Оценка от', '4.9');
    await dom.evaluate(() => {
      history.pushState({}, '', '/product/example-101/');
      document.body.replaceChildren();
    });
    await delay(1200);
    assert.equal((await resources(dom)).intervals, 0);
    assert.equal((await resources(dom)).intervalTicks, 0);
    await dom.evaluate(html => {
      history.pushState({}, '', '/category/returned-456/');
      document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
    }, listing());
    await dom.control('spinbutton', 'Оценка от').waitFor();
    dom.run(code);
    assert.equal(dom.find('[data-ozr]').count(), 2);
    await visibleCards(dom, ['card101', 'card102', 'card103', 'card104', 'card105']);
    await input(dom, 'Оценка от', '4.9');
    await visibleCards(dom, ['card104']);
  }, { prepare: trackResources }));

  void test(`${artifact}: observes URL changes made through previously captured History methods`, () => withListing(artifact, async dom => {
    await input(dom, 'Оценка от', '4.9');
    await dom.evaluate(() => {
      const saved: unknown = Reflect.get(window, 'originalHistoryMethods');
      if (!Array.isArray(saved)) throw new Error('Missing saved History API');
      const fn: unknown = saved[0];
      if (typeof fn !== 'function') throw new Error('Invalid saved History API');
      Reflect.apply(fn, history, [{ query: 'new' }, '', '/category/captured-456/']);
    });
    await visibleCards(dom, ['card101', 'card102', 'card103', 'card104', 'card105']);
    await input(dom, 'Оценка от', '4.9');
    await dom.evaluate(() => {
      const saved: unknown = Reflect.get(window, 'originalHistoryMethods');
      if (!Array.isArray(saved)) throw new Error('Missing saved History API');
      const fn: unknown = saved[1];
      if (typeof fn !== 'function') throw new Error('Invalid saved History API');
      Reflect.apply(fn, history, [{ query: 'replacement' }, '', '/category/replaced-789/']);
    });
    await visibleCards(dom, ['card101', 'card102', 'card103', 'card104', 'card105']);
    assert.equal(await dom.evaluate(() => { const saved: unknown = Reflect.get(window, 'originalHistoryMethods'); return Array.isArray(saved) && history.pushState === saved[0] && history.replaceState === saved[1]; }), true);
  }, { prepare: trackResources }));

  void test(`${artifact}: falls back when navigation lacks event support`, () => withListing(artifact, async dom => {
    await input(dom, 'Оценка от', '4.9');
    await visibleCards(dom, ['card104']);
    await dom.evaluate(() => {
      history.pushState({}, '', '/category/another-456/');
      document.body.append(document.createElement('span'));
    });
    await visibleCards(dom, ['card101', 'card102', 'card103', 'card104', 'card105']);
  }, { prepare: async dom => {
    await dom.evaluate(() => { Object.defineProperty(window, 'navigation', { value: {}, configurable: true }); });
  } }));

  void test(`${artifact}: responds to Back and Forward without Navigation API support`, () => withListing(artifact, async dom => {
    await input(dom, 'Оценка от', '4.9');
    await dom.evaluate(() => {
      history.pushState({}, '', '/category/fallback-456/');
      document.body.append(document.createElement('span'));
    });
    await visibleCards(dom, ['card101', 'card102', 'card103', 'card104', 'card105']);
    await input(dom, 'Оценка от', '4.9');
    await dom.evaluate(() => { history.back(); });
    await dom.atPath('/category/example-123/');
    await visibleCards(dom, ['card101', 'card102', 'card103', 'card104', 'card105']);
    await input(dom, 'Оценка от', '4.9');
    await dom.evaluate(() => { history.forward(); });
    await dom.atPath('/category/fallback-456/');
    await visibleCards(dom, ['card101', 'card102', 'card103', 'card104', 'card105']);
    assert.equal((await resources(dom)).intervals, 0);
  }, { prepare: async dom => {
    await trackResources(dom);
    await dom.evaluate(() => { Object.defineProperty(window, 'navigation', { value: undefined, configurable: true }); });
  } }));

  void test(`${artifact}: reconnects on a rendered SPA listing without the Navigation API`, () => withListing(artifact, async dom => {
    await input(dom, 'Оценка от', '4.9');
    await visibleCards(dom, ['card104']);
    await dom.evaluate(() => {
      history.pushState({}, '', '/product/example-101/');
      document.body.replaceChildren();
    });
    await dom.find('[data-ozr]').waitFor('absent');
    await dom.evaluate(html => {
      history.replaceState({}, '', '/category/returned-456/');
      document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
    }, listing());
    await input(dom, 'Оценка от', '4.9');
    await visibleCards(dom, ['card104']);
  }, { prepare: async dom => {
    await dom.evaluate(() => { Object.defineProperty(window, 'navigation', { value: undefined, configurable: true }); });
  } }));

  void test(`${artifact}: discards an earlier rating filter when the same search returns`, () => withListing(artifact, async dom => {
    await input(dom, 'Оценка от', '4.9');
    await visibleCards(dom, ['card104']);
    await dom.evaluate(() => { history.pushState({}, '', '?text=B'); });
    await visibleCards(dom, ['card101', 'card102', 'card103', 'card104', 'card105']);
    await dom.evaluate(() => { history.pushState({}, '', '?text=A'); });
    await dom.until(() => document.querySelector<HTMLInputElement>('[aria-label="Оценка от"]')?.value === '');
    await visibleCards(dom, ['card101', 'card102', 'card103', 'card104', 'card105']);
  }, { path: '/category/example-123/?text=A' }));

  void test(`${artifact}: stops filtering while the native range loses its price role`, () => withListing(artifact, async dom => {
    await input(dom, 'Оценка от', '4.9');
    await visibleCards(dom, ['card104']);
    const price = dom.find('[filter-key="currency_price"]');
    await price.evaluate(range => { range.setAttribute('filter-key', 'other'); });
    await dom.control('spinbutton', 'Оценка от').waitFor('absent');
    await visibleCards(dom, ['card101', 'card102', 'card103', 'card104', 'card105']);
    await dom.find('[filter-key="other"]').evaluate(range => { range.setAttribute('filter-key', 'currency_price'); });
    await dom.control('spinbutton', 'Оценка от').waitFor();
    await visibleCards(dom, ['card104']);
  }));

  void test(`${artifact}: resets a search and finds its app after an intermediate empty route`, () => withListing(artifact, async dom => {
    await input(dom, 'Оценка от', '4.9');
    await visibleCards(dom, ['card104']);
    await dom.evaluate(() => {
      history.pushState({}, '', '?text=B');
      document.body.replaceChildren();
    });
    await dom.afterLayout();
    await dom.evaluate(() => { history.pushState({}, '', '?text=A'); });
    await dom.afterLayout();
    await dom.evaluate(html => {
      document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
    }, listing());
    const filter = dom.control('spinbutton', 'Оценка от');
    await filter.waitFor();
    assert.equal(await filter.value(), '');
    await visibleCards(dom, ['card101', 'card102', 'card103', 'card104', 'card105']);
  }, { path: '/category/example-123/?text=A' }));

  void test(`${artifact}: keeps filtered product grids at their natural height`, () => withListing(artifact, async dom => {
    const gridMinHeights = () => dom.evaluate(() => Array.from(document.querySelectorAll('[data-widget="tileGridDesktop"]'), grid => getComputedStyle(grid).minHeight));
    const naturalHeights = await gridMinHeights();
    assert.equal(naturalHeights.length, 2);
    await input(dom, 'Оценка от', '4.9');
    await visibleCards(dom, ['card104']);
    assert.deepEqual(await gridMinHeights(), naturalHeights);
    await input(dom, 'Оценка от', '');
    await visibleCards(dom, ['card106', 'card101', 'card102', 'card103', 'card104', 'card105']);
    assert.deepEqual(await gridMinHeights(), naturalHeights);
  }, { prepare: dom => dom.find('[data-widget="tileGridDesktop"]').evaluate((grid, html) => {
    const earlierGrid = document.createElement('div');
    earlierGrid.dataset['widget'] = 'tileGridDesktop';
    earlierGrid.innerHTML = html;
    grid.before(earlierGrid);
  }, product('card106', '4.1', '100')) }));

  void test(`${artifact}: applies the pending range after native price replacement`, () => withListing(artifact, async dom => {
    await dom.control('spinbutton', 'Оценка от').fill('4.9');
    await dom.find('[filter-key="currency_price"]').evaluate(range => { range.replaceWith(range.cloneNode(true)); });
    await visibleCards(dom, ['card104']);
  }));

  void test(`${artifact}: moves its controls with the existing native price block`, () => withListing(artifact, async dom => {
    await dom.find('[filter-key="currency_price"]').evaluate(range => {
      const block = range.parentElement;
      const widget = block?.parentElement;
      if (block === null || widget == null) throw new Error('Missing native price block');
      const wrapper = document.createElement('div');
      widget.append(wrapper);
      wrapper.append(block);
    });
    await dom.until(() => {
      const block = document.querySelector('[filter-key="currency_price"]')?.parentElement;
      const rating = block?.nextElementSibling;
      const reviews = rating?.nextElementSibling;
      return rating?.matches('[data-ozr]') === true && reviews?.matches('[data-ozr]') === true &&
        reviews.nextElementSibling?.matches('[data-ozr-delivery]') === true;
    });
  }, { path: '/category/example-123/?miniapp=supermarket' }));

  void test(`${artifact}: reevaluates a Fresh delivery label hidden by a class change`, () => withListing(artifact, async dom => {
    dom.addStyle('.fixture-hidden button { display: none }');
    await dom.control('switch', 'За 30 минут').setChecked(true);
    await visibleCards(dom, ['card101', 'card103', 'card104']);
    await dom.find('#fixture-card-wrapper').evaluate(wrapper => { wrapper.classList.add('fixture-hidden'); });
    await visibleCards(dom, ['card103', 'card104']);
  }, { path: '/category/example-123/?miniapp=supermarket', prepare: dom => dom.evaluate(() => {
    const card = document.getElementById('card101');
    const wrapper = document.createElement('div');
    wrapper.id = 'fixture-card-wrapper';
    card?.before(wrapper);
    if (card !== null) wrapper.append(card);
  }) }));

  void test(`${artifact}: leaves all products visible before a filter is selected`, () => withListing(artifact, dom => visibleCards(dom, ['card101', 'card102', 'card103', 'card104', 'card105'])));

  void test(`${artifact}: applies rating boundaries inclusively with decimal commas`, () => withListing(artifact, async dom => {
    await input(dom, 'Оценка от', '4,7');
    await input(dom, 'Оценка до', '4,7');
    await visibleCards(dom, ['card101']);
  }));

  void test(`${artifact}: combines rating and review ranges`, () => withListing(artifact, async dom => {
    await input(dom, 'Оценка от', '4.5');
    await input(dom, 'Оценка до', '4.9');
    await input(dom, 'Отзывы от', '100');
    await input(dom, 'Отзывы до', '500');
    await expectFilteredCards(dom, ['card101'], 'Review count excludes low volume');
  }));

  void test(`${artifact}: hides unknown ratings only while a rating range is active`, () => withListing(artifact, async dom => {
    await input(dom, 'Оценка от', '4.5');
    await visibleCards(dom, ['card101', 'card102', 'card104']);
    await input(dom, 'Оценка от', '');
    await visibleCards(dom, ['card101', 'card102', 'card103', 'card104', 'card105']);
  }));

  void test(`${artifact}: treats products without ratings or reviews as zero reviews`, () => withListing(artifact, async dom => {
    await input(dom, 'Отзывы до', '0');
    await visibleCards(dom, ['card105']);
  }));

  void test(`${artifact}: preserves the last valid filter after a reversed range`, () => withListing(artifact, async dom => {
    await input(dom, 'Оценка от', '4.5');
    await input(dom, 'Оценка до', '4.0');
    await visibleCards(dom, ['card101', 'card102', 'card104']);
    assert.equal(await dom.control('spinbutton', 'Оценка до').attribute('aria-invalid'), 'true');
    assert.equal(dom.find('[data-ozr-error]:visible').count(), 1);
  }));

  void test(`${artifact}: rejects invalid review input without changing visible products`, () => withListing(artifact, async dom => {
    await input(dom, 'Отзывы от', '100');
    await input(dom, 'Отзывы до', '1.5');
    await visibleCards(dom, ['card101', 'card103', 'card104']);
    assert.equal(await dom.control('spinbutton', 'Отзывы до').attribute('aria-invalid'), 'true');
  }));

  void test(`${artifact}: parses the thin and nonbreaking spaces used by Ozon review counts`, () => withListing(artifact, async dom => {
    await input(dom, 'Отзывы от', '1000');
    await visibleCards(dom, ['card106']);
  }, { products: product('card106', '4.8', '1\u2009234\u00a0') + product('card107', '4.8', '999') }));

  void test(`${artifact}: reads rating and review metrics independently of product brand labels`, () => withListing(artifact, async dom => {
    await input(dom, 'Оценка от', '4.9');
    await input(dom, 'Отзывы от', '100');
    await expectFilteredCards(dom, ['card106'], 'Rating excludes lower scores');
  }, { products: product('card106', '4.9', '9\u2009403').replace('<a ', '<span>Sony</span><a ') + product('card107', '4.5', '9\u2009403').replace('<a ', '<span>Ozon</span><a ') }));

  void test(`${artifact}: filters products appended during infinite scrolling`, () => withListing(artifact, async dom => {
    await input(dom, 'Оценка от', '4.9');
    await dom.find('[data-widget="tileGridDesktop"]').evaluate((grid, html) => { grid.insertAdjacentHTML('beforeend', html); }, product('card106', '4.9', '250') + product('card107', '4.1', '500'));
    await visibleCards(dom, ['card104', 'card106']);
  }));

  void test(`${artifact}: updates filtering when an existing card changes its rating`, () => withListing(artifact, async dom => {
    await input(dom, 'Оценка от', '4.9');
    await dom.find('#card101 svg + span').evaluate(span => { span.textContent = '4.9'; });
    await visibleCards(dom, ['card101', 'card104']);
  }));

  void test(`${artifact}: remounts filters once after the native filter panel is replaced`, () => withListing(artifact, async dom => {
    await input(dom, 'Оценка от', '4.9');
    await dom.find('[data-widget="filtersDesktop"]').evaluate((widget, html) => { widget.innerHTML = html; }, priceFilter);
    await dom.control('spinbutton', 'Оценка от').waitFor();
    assert.equal(await dom.control('spinbutton', 'Оценка от').value(), '4.9');
    assert.equal(dom.find('[data-ozr]').count(), 2);
    await visibleCards(dom, ['card104']);
  }));

  void test(`${artifact}: does not duplicate controls on repeated initialization`, () => withListing(artifact, async (dom, code) => {
    dom.run(code);
    assert.equal(dom.find('[data-ozr]').count(), 2);
    await input(dom, 'Оценка от', '4.9');
    await visibleCards(dom, ['card104']);
  }));

  void test(`${artifact}: resets ranges when the search context changes`, () => withListing(artifact, async dom => {
    await input(dom, 'Оценка от', '4.9');
    await dom.evaluate(() => { history.pushState({}, '', '/category/another-456/?text=new'); });
    await visibleCards(dom, ['card101', 'card102', 'card103', 'card104', 'card105']);
    assert.equal(await dom.control('spinbutton', 'Оценка от').value(), '');
  }));

  void test(`${artifact}: retains rating-only sessions when review limits are added`, () => withListing(artifact, async dom => {
    await visibleCards(dom, ['card101', 'card102']);
    await input(dom, 'Отзывы от', '100');
    await visibleCards(dom, ['card101']);
    const stored: unknown = JSON.parse(dom.window.sessionStorage.getItem('ozon-rating-range') ?? 'null');
    assert.ok(typeof stored === 'object' && stored !== null && 'values' in stored);
    assert.deepEqual(stored.values, ['4.5','4.9','100','']);
  }, {session: {context: '/category/example-123/?&', values: ['4.5','4.9']}}));

  void test(`${artifact}: restores valid session ranges for the same category`, () => withListing(artifact, dom => visibleCards(dom, ['card101']), {
    session: { context: '/category/example-123/?&', values: ['4.5', '4.9', '100', '500'] }
  }));

  void test(`${artifact}: shows an empty result message and restores products after clearing filters`, () => withListing(artifact, async dom => {
    await input(dom, 'Отзывы от', '10000');
    await visibleCards(dom, []);
    assert.equal(dom.control('status').visible(), true);
    await input(dom, 'Отзывы от', '');
    await visibleCards(dom, ['card101', 'card102', 'card103', 'card104', 'card105']);
    assert.equal(dom.control('status').visible(), false);
  }));

  void test(`${artifact}: limits Fresh products to the visible 30-minute delivery label`, () => withListing(artifact, async dom => {
    await dom.control('switch', 'За 30 минут').setChecked(true);
    await visibleCards(dom, ['card101', 'card103', 'card104']);
    await dom.control('switch', 'За 30 минут').setChecked(false);
    await visibleCards(dom, ['card101', 'card102', 'card103', 'card104', 'card105']);
  }, { path: '/category/supermarket-25000/' }));

  void test(`${artifact}: accepts only visible SVG delivery controls in Fresh`, () => withListing(artifact, async dom => {
    await dom.control('switch', 'За 30 минут').setChecked(true);
    await visibleCards(dom, ['card106']);
  }, {
    path: '/category/supermarket-25000/',
    products: ['role="button"', 'role="button" aria-hidden="true"', 'role="button" style="display:none"']
      .map((attributes, index) => product('card' + String(106 + index), '4.8', '200')
        .replace('<button>За 30 минут</button>', `<svg ${attributes}><text>За 30 минут</text></svg>`)).join('')
  }));

  const readyMeals = '/category/supermarket-gotovye-blyuda-9521000/?miniapp=supermarket';
  const badge = '<section><div title="Съешьте скорее">Съешьте скорее</div></section>';

  void test(`${artifact}: ready meals retain fast delivery and native badges without the Eat Soon switch`, () => withListing(artifact, async dom => {
    const delivery = dom.control('switch', 'За 30 минут');
    await delivery.waitFor();
    assert.equal(dom.control('switch', 'Съешьте скорее').count(), 0);
    await visibleCards(dom, ['card106', 'card107', 'card108']);
    assert.equal(await dom.find('#card106 [title="Съешьте скорее"]').evaluate(node => node.textContent), 'Съешьте скорее');
    await delivery.setChecked(true);
    await visibleCards(dom, ['card106', 'card108']);
    await delivery.setChecked(false);
    await visibleCards(dom, ['card106', 'card107', 'card108']);
  }, {
    path: readyMeals,
    products: product('card106', '4.8', '200').replace('</a>', badge + '</a>')
      + product('card107', '4.8', '300', 'Завтра')
      + product('card108', '4.8', '400')
  }));

  void test(`${artifact}: combines Fresh delivery with the selected rating and review ranges`, () => withListing(artifact, async dom => {
    await input(dom, 'Оценка от', '5');
    await input(dom, 'Отзывы от', '20000');
    await dom.control('switch', 'За 30 минут').setChecked(true);
    await expectFilteredCards(dom, ['card106'], 'Fresh excludes slower delivery');
    await dom.control('switch', 'За 30 минут').setChecked(false);
    await visibleCards(dom, ['card106', 'card107']);
  }, {
    path: '/category/supermarket-molochnye-produkty-i-yaytsa-9276000/?miniapp=supermarket&text=молоко',
    products: product('card106', '5.0', '20\u2009362') + product('card107', '5.0', '83\u2009710', 'За час') + product('card108', '4.9', '45\u2009000') + product('card109', '5.0', '19\u2009999')
  }));

  void test(`${artifact}: ignores a hidden fast-delivery button`, () => withListing(artifact, async dom => {
    await dom.control('switch', 'За 30 минут').setChecked(true);
    await visibleCards(dom, []);
  }, { path: '/category/supermarket-25000/', products: product('card106', '4.8', '100').replace('<button>', '<button hidden>') }));
}
