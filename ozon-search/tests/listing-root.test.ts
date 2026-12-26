import assert from 'node:assert/strict';
import { test } from 'node:test';
import { artifacts, withDom } from './dom.ts';
import { listing, priceFilter, product, trackButtonReads } from './fixtures/listing.ts';

const route = '/category/example-123/';
const waiting = listing().replace('id="layoutPage"', 'id="waiting"');
const next = `<div id="next"><aside data-widget="filtersDesktop">${priceFilter}</aside><main data-widget="tileGridDesktop">${product('card201', '4.0', '42')}${product('card202', '5', '54')}</main></div>`;
const siblings = listing(product('card101', '4.5', '22')).replace('</main></div>', '</main></div>' + next);

for (const artifact of artifacts) {
  void test(`${artifact}: discovers a listing identified during load before the first pageshow`, () =>
    withDom(artifact, waiting, route, async (dom, code) => {
      const { window } = dom;
      const root = window.document.getElementById('waiting');
      assert.ok(root !== null);
      const reads = trackButtonReads(dom);
      const shown = new Promise<boolean>(resolve => {
        window.addEventListener('pageshow', event => { resolve(event.persisted); }, { once: true });
      });
      window.addEventListener('load', () => { root.id = 'layoutPage'; }, { once: true });
      dom.run(code);
      assert.equal(await shown, false);
      await dom.afterLayout();
      assert.equal(dom.find('[data-ozr]').count(), 2);
      assert.deepEqual(reads(), ['card101', 'card102', 'card103', 'card104', 'card105']);
    }));

  for (const stage of ['ready', 'hydrating', 'standalone', 'legacy']) {
    void test(`${artifact}: follows late listing ids in a ${stage} document`, () =>
      withDom(artifact, waiting, route, async (dom, code) => {
        const { window } = dom;
        const root = await dom.find('#waiting').element();
        const app = await dom.find('#__ozon').element();
        if (stage === 'hydrating') app.setAttribute('data-server-rendered', 'true');
        if (stage === 'standalone') app.removeAttribute('id');
        if (stage === 'legacy') Object.defineProperty(window, 'navigation', { value: undefined });
        dom.run(code);
        await dom.afterLayout();
        assert.equal(dom.find('[data-ozr]').count(), 0);
        if (stage === 'hydrating') {
          root.id = 'layoutPage';
          await dom.afterLayout();
          assert.equal(dom.find('[data-ozr]').count(), 0);
          root.id = 'waiting';
          app.removeAttribute('data-server-rendered');
          await dom.afterLayout();
        }
        root.id = 'layoutPage';
        await dom.afterLayout();
        assert.equal(dom.find('[data-ozr]').count(), 2);
        root.removeAttribute('id');
        await dom.afterLayout();
        assert.equal(dom.find('[data-ozr]').count(), 0);
        root.id = 'layoutPage';
        await dom.afterLayout();
        assert.equal(dom.find('[data-ozr]').count(), 2);
        window.history.pushState({}, '', '/product/example-101/');
        await dom.afterLayout();
        root.removeAttribute('id');
        await dom.afterLayout();
        root.id = 'layoutPage';
        await dom.afterLayout();
        assert.equal(dom.find('[data-ozr]').count(), 0);
        root.removeAttribute('id');
        await dom.afterLayout();
        const reads = trackButtonReads(dom);
        window.history.pushState({}, '', route);
        root.id = 'layoutPage';
        await dom.frame();
        await dom.afterLayout();
        assert.equal(dom.find('[data-ozr]').count(), 2);
        assert.deepEqual(reads(), ['card101', 'card102', 'card103', 'card104', 'card105']);
      }));
  }

  for (const assignFirst of [true, false]) {
    void test(`${artifact}: transfers the listing id in one batch, assign first ${String(assignFirst)}`, t =>
      withDom(artifact, siblings, route, async (dom, code) => {
        const { window } = dom;
        const initial = await dom.find('#layoutPage').element();
        const replacement = await dom.find('#next').element();
        dom.run(code);
        const rating = dom.control('spinbutton', 'Оценка от');
        await rating.fill('4.9');
        await rating.press('Enter');
        await dom.afterLayout();
        assert.equal(dom.find('#card101').visible(), false);
        const reads = trackButtonReads(dom);
        if (assignFirst) replacement.id = 'layoutPage';
        initial.removeAttribute('id');
        if (!assignFirst) replacement.id = 'layoutPage';
        await dom.afterLayout();
        assert.equal(initial.isConnected, true);
        assert.equal(initial.querySelectorAll('[data-ozr]').length, 0);
        assert.equal(replacement.querySelectorAll('[data-ozr]').length, 2);
        assert.equal(dom.find('#card101').visible(), true);
        assert.equal(dom.find('#card201').visible(), false);
        assert.equal(dom.find('#card202').visible(), true);
        assert.equal(await rating.value(), '4.9');
        assert.deepEqual(reads(), ['card201', 'card202']);
        const frame = window.requestAnimationFrame.bind(window);
        const settle = () => new Promise<void>(resolve => {
          frame(() => { frame(() => { resolve(); }); });
        });
        const requests = t.mock.method(window, 'requestAnimationFrame');
        const old = await dom.find('#card101 svg + span').element();
        old.textContent = '5';
        (await dom.find('#card202').element()).id = 'reused';
        await settle();
        assert.deepEqual(reads(), []);
        assert.equal(requests.mock.callCount(), 0);
        const active = await dom.find('#card201 svg + span').element();
        active.textContent = '5';
        await settle();
        assert.equal(dom.find('#card201').visible(), true);
        assert.deepEqual(reads(), ['card201']);
        assert.equal(requests.mock.callCount(), 1);
      }));
  }
}
