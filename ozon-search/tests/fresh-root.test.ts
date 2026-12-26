import assert from 'node:assert/strict';
import { test } from 'node:test';
import { artifacts, withDom, type Fixture } from './dom.ts';
import { initialProducts, listing, priceFilter, product, trackButtonReads } from './fixtures/listing.ts';

const ordinary = '/search/?text=usb';
const preference = 'ozon-rating-range-fresh-only';
const all = ['card101', 'card102', 'card103', 'card104', 'card105'];
const fast = ['card101', 'card103', 'card104'];
const marker = '<span title="Ozon fresh"></span>';
const header = `<header><div data-widget="searchBarDesktop"><input type="search">${marker}</div></header>`;
const toggle = '[data-ozr-delivery] input';

function visible(dom: Fixture) {
  return dom.find('#layoutPage .tile-root:visible').all().map(card => card.id);
}

for (const artifact of artifacts) {
  for (const enabled of [false, true]) {
    for (const order of ['remove', 'title first', 'detach first', 'empty wrapper']) {
      void test(`${artifact}: clears a removed Fresh marker without an unrelated refresh, ${order}, saved ${String(enabled)}`, () =>
        withDom(artifact, listing(), ordinary, async (dom, code) => {
          const root = await dom.find('#layoutPage').element();
          root.insertAdjacentHTML('afterbegin', header);
          const badge = await dom.find('[title="Ozon fresh"]').element();
          const wrapper = dom.window.document.createElement('div');
          badge.replaceWith(wrapper);
          wrapper.append(badge);
          dom.window.sessionStorage.setItem(preference, String(enabled));
          dom.run(code);
          await dom.afterLayout();
          await dom.afterLayout();
          assert.deepEqual(visible(dom), enabled ? fast : all);
          assert.equal((await dom.find(toggle).input()).checked, enabled);
          const reads = trackButtonReads(dom);
          if (order === 'empty wrapper') {
            wrapper.remove();
            wrapper.replaceChildren();
          } else {
            if (order === 'title first') badge.removeAttribute('title');
            badge.remove();
            if (order === 'detach first') badge.removeAttribute('title');
          }
          await dom.afterLayout();
          assert.deepEqual(visible(dom), all);
          assert.equal(dom.find(toggle).count(), 0);
          assert.deepEqual(reads(), []);
          assert.equal(dom.window.sessionStorage.getItem(preference), String(enabled));
          badge.title = 'Ozon fresh';
          (await dom.find('[data-widget="searchBarDesktop"]').element()).append(badge);
          await dom.afterLayout();
          assert.deepEqual(visible(dom), enabled ? fast : all);
          assert.equal((await dom.find(toggle).input()).checked, enabled);
        }));
    }
  }

  for (const mode of ['ordinary', 'marker', 'address']) {
    void test(`${artifact}: unrelated search removals leave ${mode} results idle`, t =>
      withDom(artifact, listing(), mode === 'address' ? '/category/supermarket-25000/' : ordinary, async (dom, code) => {
        const root = await dom.find('#layoutPage').element();
        root.insertAdjacentHTML('afterbegin', header);
        if (mode !== 'marker') (await dom.find('[title="Ozon fresh"]').element()).remove();
        const search = await dom.find('[data-widget="searchBarDesktop"]').element();
        search.insertAdjacentHTML('beforeend', '<span>Suggestion</span><div>History</div>');
        dom.window.sessionStorage.setItem(preference, 'true');
        dom.run(code);
        await dom.afterLayout();
        await dom.afterLayout();
        const frame = dom.window.requestAnimationFrame.bind(dom.window);
        const requests = t.mock.method(dom.window, 'requestAnimationFrame');
        search.lastElementChild?.remove();
        search.lastElementChild?.remove();
        await new Promise<void>(resolve => { frame(() => { frame(() => { resolve(); }); }); });
        assert.equal(requests.mock.callCount(), 0);
        assert.deepEqual(visible(dom), mode === 'ordinary' ? all : fast);
        assert.equal(dom.find(toggle).count(), mode === 'ordinary' ? 0 : 1);
      }));
  }

  for (const enabled of [false, true]) {
    void test(`${artifact}: a stale Fresh header cannot filter ordinary results, saved ${String(enabled)}`, () =>
      withDom(artifact, listing(), ordinary, async (dom, code) => {
        const root = await dom.find('#layoutPage').element();
        root.insertAdjacentHTML('beforebegin', `<section hidden>${header}</section>`);
        root.insertAdjacentHTML('afterbegin', '<header><div data-widget="searchBarDesktop"><input type="search"></div></header>');
        dom.window.sessionStorage.setItem(preference, String(enabled));
        dom.run(code);
        await dom.afterLayout();
        assert.deepEqual(visible(dom), all);
        assert.equal(dom.find(toggle).count(), 0);
        assert.equal(dom.window.sessionStorage.getItem(preference), String(enabled));
      }));
  }

  void test(`${artifact}: a Fresh search widget outside the listing cannot qualify an unrelated title inside it`, () =>
    withDom(artifact, listing(), ordinary, async (dom, code) => {
      const app = await dom.find('#__ozon').element();
      const root = await dom.find('#layoutPage').element();
      app.dataset['widget'] = 'searchBarDesktop';
      root.insertAdjacentHTML('beforeend', marker);
      dom.run(code);
      await dom.afterLayout();
      assert.equal(dom.find(toggle).count(), 0);
      assert.deepEqual(visible(dom), all);
    }));

  void test(`${artifact}: a Fresh preference survives a root transfer but applies only under the current header`, () =>
    withDom(artifact, listing(product('card901', '5', '42')), ordinary, async (dom, code) => {
      const first = await dom.find('#layoutPage').element();
      first.insertAdjacentHTML('afterbegin', header);
      dom.run(code);
      await dom.control('switch', 'За 30 минут').setChecked(true);
      await dom.afterLayout();
      const second = dom.window.document.createElement('section');
      second.innerHTML = `<header><div data-widget="searchBarDesktop"></div></header><aside data-widget="filtersDesktop">${priceFilter}</aside><main data-widget="tileGridDesktop">${initialProducts}</main>`;
      first.after(second);
      first.hidden = true;
      first.removeAttribute('id');
      second.id = 'layoutPage';
      await dom.afterLayout();
      assert.deepEqual(visible(dom), all);
      assert.equal(dom.find(toggle).count(), 0);
      const badge = await dom.find('[title="Ozon fresh"]').element();
      const search = await dom.find('#layoutPage [data-widget="searchBarDesktop"]').element();
      search.append(badge);
      await dom.afterLayout();
      assert.equal(first.querySelector(toggle), null);
      assert.equal((await dom.find('#layoutPage ' + toggle).input()).checked, true);
      assert.deepEqual(visible(dom), fast);
      const rating = await dom.control('spinbutton', 'Оценка от').input();
      const former = first.querySelector('[data-widget="searchBarDesktop"]');
      assert.ok(former !== null);
      former.append(badge);
      rating.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      assert.deepEqual(visible(dom), all);
      await dom.afterLayout();
      assert.equal(dom.find(toggle).count(), 0);
      search.append(badge);
      await dom.afterLayout();
      assert.deepEqual(visible(dom), fast);
      badge.removeAttribute('title');
      await dom.afterLayout();
      assert.equal(dom.find(toggle).count(), 0);
      assert.deepEqual(visible(dom), all);
      assert.equal(dom.window.sessionStorage.getItem(preference), 'true');
    }));

  for (const path of ['/category/supermarket-25000/', '/search/?miniapp=supermarket', ordinary]) {
    void test(`${artifact}: Fresh switches stay synchronized inside the active listing on ${path}`, () =>
      withDom(artifact, listing(), path, async (dom, code) => {
        const root = await dom.find('#layoutPage').element();
        if (path === ordinary) root.insertAdjacentHTML('afterbegin', header);
        root.insertAdjacentHTML('beforeend', '<aside data-widget="filtersDesktop"></aside>');
        root.insertAdjacentHTML('afterend', '<aside data-widget="filtersDesktop" inert></aside>');
        dom.run(code);
        await dom.afterLayout();
        const switches = root.querySelectorAll<HTMLInputElement>(toggle);
        assert.equal(switches.length, 2);
        assert.equal(dom.find(toggle).count(), 2);
        const [one, two] = switches;
        assert.ok(one !== undefined && two !== undefined);
        two.click();
        await dom.afterLayout();
        assert.deepEqual([one.checked, two.checked], [true, true]);
        assert.deepEqual(visible(dom), fast);
        one.click();
        await dom.afterLayout();
        assert.deepEqual([one.checked, two.checked], [false, false]);
        assert.deepEqual(visible(dom), all);
      }));
  }
}
