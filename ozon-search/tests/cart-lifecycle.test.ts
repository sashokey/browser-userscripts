import assert from 'node:assert/strict';
import { test } from 'node:test';
import { artifacts, withDom } from './dom.ts';
import { listing } from './fixtures/listing.ts';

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
  }));
}
