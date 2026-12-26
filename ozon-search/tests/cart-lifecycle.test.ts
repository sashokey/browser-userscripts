import assert from 'node:assert/strict';
import { test } from 'node:test';
import { artifacts, withDom } from './dom.ts';
import { listing, product, trackButtonReads } from './fixtures/listing.ts';

for (const artifact of artifacts) {
  void test(`${artifact}: cancels pending cart expiry when leaving the listing`, () => withDom(artifact, listing(), '/category/supermarket-25000/', async (dom, code) => {
      await dom.evaluate(() => {
        const active = new Set<number>();
        Reflect.defineProperty(window, 'ozonCartTimers', { value: active });
        const set = window.setTimeout.bind(window);
        const clear = window.clearTimeout.bind(window);
        Reflect.defineProperty(window, 'setTimeout', { value: function (handler: TimerHandler, delay?: number, ...args: unknown[]) {
          const id: unknown = Reflect.apply(set, window, [handler, delay, ...args]);
          if (typeof id !== 'number') throw new Error('Missing browser timer');
          if (delay === 8000) active.add(id);
          return id;
        } });
        Reflect.defineProperty(window, 'clearTimeout', { value: function (id?: number) {
          if (id !== undefined) active.delete(id);
          Reflect.apply(clear, window, [id]);
        } });
      });
      dom.run(code);
      (await dom.find('#card101 button').element()).click();
      const count = () => dom.evaluate(() => {
        const timers: unknown = Reflect.get(window, 'ozonCartTimers');
        if (!(timers instanceof Set)) throw new Error('Missing cart timers');
        return timers.size;
      });
      assert.equal(await count(), 1);
      await dom.evaluate(() => { history.pushState({}, '', '/product/example-101/'); });
      assert.equal(await count(), 0);
      (await dom.find('#card101 button').element()).click();
      assert.equal(await count(), 0);
  }));

  void test(`${artifact}: only the current listing handles cart clicks after an id transfer`, t =>
    withDom(artifact, listing(product('card101', '4.5', '12')), '/category/example-123/', async (dom, code) => {
      const { window } = dom;
      const first = await dom.find('#layoutPage').element();
      const second = window.document.createElement('div');
      second.innerHTML = `<main data-widget="tileGridDesktop">${product('card201', '5', '22')}</main>`;
      first.after(second);
      const one = await dom.find('#card101 button').element();
      const two = await dom.find('#card201 button').element();
      const label = window.document.createElement('span');
      label.textContent = two.textContent;
      two.replaceChildren(label);
      two.addEventListener('click', event => { event.stopPropagation(); });
      dom.run(code);
      await dom.afterLayout();
      const set = t.mock.method(window, 'setTimeout');
      const clear = t.mock.method(window, 'clearTimeout');
      const pending = () => set.mock.calls.filter(call => call.arguments[1] === 8000);
      const reads = trackButtonReads(dom);
      one.click();
      const timer = pending()[0]?.result;
      assert.ok(timer !== undefined);
      assert.deepEqual(reads(), ['card101']);
      first.removeAttribute('id');
      second.id = 'layoutPage';
      await dom.afterLayout();
      assert.ok(clear.mock.calls.some(call => call.arguments[0] === timer));
      assert.deepEqual(reads(), ['card201']);
      assert.equal(first.isConnected, true);
      one.click();
      await dom.afterLayout();
      assert.equal(pending().length, 1, 'The former listing must not schedule another scan');
      assert.deepEqual(reads(), []);
      label.click();
      assert.equal(pending().length, 2);
      assert.deepEqual(reads(), ['card201']);
      second.removeAttribute('id');
      first.id = 'layoutPage';
      await dom.afterLayout();
      assert.deepEqual(reads(), ['card101']);
      label.click();
      await dom.afterLayout();
      assert.equal(pending().length, 2);
      assert.deepEqual(reads(), []);
      one.click();
      assert.equal(pending().length, 3);
      assert.deepEqual(reads(), ['card101']);
    }));
}
