import assert from 'node:assert/strict';
import { test } from 'node:test';
import { artifacts, withDom } from './dom.ts';
import { listing } from './fixtures/listing.ts';

for (const artifact of artifacts) {
  for (const replaceApp of [false, true]) {
    void test(`${artifact}: waits for hydration of the ${replaceApp ? 'replacement' : 'initial'} app before inserting filters`, () =>
      withDom(artifact, listing(), '/category/supermarket-25000/', async (dom, code) => {
        const app = await dom.find('#__ozon').element();
        app.setAttribute('data-server-rendered', 'true');
        dom.run(code);
        const frame = () => new Promise<void>(resolve => dom.window.requestAnimationFrame(() => resolve()));
        await frame();
        assert.equal(dom.find('[data-ozr]').count(), 0);
        const current = replaceApp ? app.cloneNode(true) : app;
        assert.ok(current instanceof dom.window.HTMLElement);
        if (replaceApp) {
          app.replaceWith(current);
          app.removeAttribute('data-server-rendered');
          await frame();
          assert.equal(dom.find('[data-ozr]').count(), 0);
        }
        current.removeAttribute('data-server-rendered');
        await dom.control('spinbutton', 'Оценка от').waitFor();
        const controls = dom.find('[data-ozr]').all();
        assert.equal(controls.length, 3);
        await frame();
        assert.ok(controls.every(control => current.contains(control)));
      }));
  }

  void test(`${artifact}: resumes after an asynchronous listing root replacement`, () => withDom(artifact, listing(), '/category/example-123/', async (dom, code) => {
      dom.run(code);
      await dom.control('spinbutton', 'Оценка от').waitFor();
      await dom.evaluate(() => {
        const root = document.getElementById('layoutPage');
        if (!root) throw new Error('Missing listing root');
        const replacement = root.cloneNode(true);
        if (!(replacement instanceof HTMLElement)) throw new Error('Missing replacement root');
        replacement.querySelectorAll('[data-ozr], [data-ozr-empty]').forEach(node => node.remove());
        const html = replacement.outerHTML;
        history.pushState({}, '', '/category/returned-456/');
        root.remove();
        window.setTimeout(() => { document.getElementById('__ozon')?.insertAdjacentHTML('beforeend', html); }, 100);
      });
      await dom.control('spinbutton', 'Оценка от').waitFor();
      assert.equal(dom.find('[data-ozr]').count(), 2);
  }));

  void test(`${artifact}: releases mutation observers outside listing routes`, () => withDom(artifact, '<!doctype html><html><head></head><body><div id="layoutPage"><main>Product detail</main></div></body></html>', '/product/example-101/', async (dom, code) => {
      await dom.evaluate(() => {
        const active = new Set<MutationObserver>();
        Reflect.defineProperty(window, 'ozonRegressionResources', { value: { active } });
        window.MutationObserver = class extends MutationObserver {
          override observe(target: Node, options?: MutationObserverInit) {
            super.observe(target, options);
            if (target === document.body || target instanceof HTMLElement && target.id === 'layoutPage') active.add(this);
          }
          override disconnect() {
            super.disconnect();
            active.delete(this);
          }
        };
      });
      dom.run(code);
      const active = await dom.evaluate(() => {
        const resource: unknown = Reflect.get(window, 'ozonRegressionResources');
        if (typeof resource !== 'object' || resource === null || !('active' in resource) || !(resource.active instanceof Set)) throw new Error('Missing fixture resources');
        return resource.active.size;
      });
      assert.equal(active, 0);
  }));
}
