import assert from 'node:assert/strict';
import { test } from 'node:test';
import { artifacts, withDom, type Artifact, type Fixture } from './dom.ts';
import { listing, product } from './fixtures/listing.ts';

const food = '/category/supermarket-gotovye-blyuda-9521000/?miniapp=supermarket';

function batch(start: number, ratings: string[]) {
  const cards = ratings.map((rating, index) => product('card' + String(start + index), rating, '100')).join('');
  return `<div style="width:100%"><div data-widget="tileGridDesktop"><div class="tiles">${cards}</div></div></div>`;
}

function page(top: number, content: string) {
  return `<div style="position:absolute;transform:translateY(${String(top)}px)"><div>${content}</div></div>`;
}

function separator(top: number) {
  return page(top, '<div data-widget="separator" style="height:12px"></div>');
}

async function withPaginator(artifact: Artifact, run: (dom: Fixture, viewport: HTMLElement) => Promise<void>) {
  await withDom(artifact, listing(), food, async (dom, code) => {
    const first = batch(101, ['4.8', '4.9', '4.8', '4.7', '4.6', '5', '4.8', '4.7']);
    const second = batch(201, ['4.6', '4.9', '4.8', '4.9', '4.8', '4.7', '4.7', '4.7']);
    const main = await dom.find('main').element();
    main.outerHTML = `<main data-widget="infiniteVirtualPaginator"><div id="contentScrollPaginator">
      <div>${first}</div>
      <div id="viewport" style="position:relative;overflow:hidden;min-height:881px">
        ${separator(0)}${page(12, second)}
      </div>
    </div></main>`;
    dom.addStyle(`.tiles { display:grid; grid-template-columns:${'73px '.repeat(12)}; gap:12px 10px }
      .tile-root { display:flex; grid-column-start:span 3; box-sizing:border-box; height:429px; margin:0px }`);
    dom.run(code);
    await dom.control('spinbutton', 'Оценка от').waitFor();
    await run(dom, await dom.find('#viewport').element());
  });
}

async function setRating(dom: Fixture, value: string) {
  const lower = dom.control('spinbutton', 'Оценка от');
  await lower.fill(value);
  await lower.press('Enter');
}

async function afterLayout(dom: Fixture) {
  await dom.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => { resolve(); }))));
}

function placement(dom: Fixture, id: number) {
  const card = dom.window.document.getElementById('card' + String(id));
  assert.ok(card !== null);
  const style = dom.window.getComputedStyle(card);
  const resolve = (value: string) => value.replace(/var\((--[\w-]+)\)/g, (_, name: string) => style.getPropertyValue(name));
  return [resolve(style.gridColumnEnd), resolve(style.marginTop)];
}

for (const artifact of artifacts) {
  void test(`${artifact}: leaves page boundaries intact when cards do not divide the grid evenly`, () =>
    withPaginator(artifact, async (dom, viewport) => {
      dom.addStyle('.tile-root { grid-column-start:span 5 }');
      await setRating(dom, '4.8');
      await dom.find('#card201[data-ozr-hidden]').waitFor();
      assert.equal(placement(dom, 202)[1], '0px');
      assert.equal(dom.window.getComputedStyle(viewport).overflow, 'hidden');
    }));

  void test(`${artifact}: fills three free slots in the previous Ozon row and restores the original layout`, () =>
    withPaginator(artifact, async (dom, viewport) => {
      const { document } = dom.window;
      const card = await dom.find('#card202').element();
      const parent = card.parentElement;
      const initial = placement(dom, 202);
      const gap = await dom.find('[data-widget="separator"]').element();
      await setRating(dom, '4.8');
      assert.deepEqual(dom.find('.tile-root:visible').all().map(node => node.id),
        ['card101', 'card102', 'card103', 'card106', 'card107', 'card202', 'card203', 'card204', 'card205']);
      assert.deepEqual(placement(dom, 202), ['7', '-429px']);
      assert.equal(placement(dom, 203)[1], '-429px');
      assert.equal(placement(dom, 204)[1], '-429px');
      assert.deepEqual(placement(dom, 205), initial);
      assert.equal(dom.window.getComputedStyle(gap).height, '0px');
      assert.equal(dom.window.getComputedStyle(viewport).overflow, 'visible');
      assert.equal(document.getElementById('card202'), card);
      assert.equal(card.parentElement, parent);
      await setRating(dom, '');
      assert.deepEqual(placement(dom, 202), initial);
      assert.equal(dom.window.getComputedStyle(gap).height, '12px');
      assert.equal(dom.window.getComputedStyle(viewport).overflow, 'hidden');
      assert.equal(dom.find('.tile-root:visible').count(), 16);
    }));

  void test(`${artifact}: fills a partial row across empty and recycled pages in visual order`, () =>
    withPaginator(artifact, async (dom, viewport) => {
      await setRating(dom, '4.8');
      const current = await dom.find('#card202').element();
      const grid = current.parentElement;
      assert.ok(grid !== null);
      grid.innerHTML = product('card210', '4.2', '10');
      viewport.insertAdjacentHTML('beforeend',
        separator(904) + page(916, batch(401, ['4.9', '4.8', '4.8'])) +
        separator(452) + page(464, batch(301, ['4.7', '4.9'])));
      await dom.find('#card301[data-ozr-hidden]').waitFor();
      assert.deepEqual(placement(dom, 302), ['7', '-429px']);
      assert.deepEqual(placement(dom, 401), ['10', '-429px']);
      assert.equal(placement(dom, 402)[1], '-429px');
      assert.equal(placement(dom, 403)[1], '0px');
      assert.equal(dom.window.getComputedStyle(current).marginTop, '0px');
      assert.ok(dom.find('[data-widget="separator"]').all().every(gap => dom.window.getComputedStyle(gap).height === '0px'));
      for (const page of viewport.querySelectorAll<HTMLElement>(':scope > div')) page.style.transform = 'translateY(0px)';
      await afterLayout(dom);
      assert.deepEqual(placement(dom, 302), ['7', '-429px']);
      assert.deepEqual(placement(dom, 401), ['10', '-429px']);
      assert.equal(placement(dom, 403)[1], '0px');
      dom.window.dispatchEvent(new dom.window.PageTransitionEvent('pagehide'));
      assert.equal(placement(dom, 302)[1], '0px');
      assert.equal(dom.window.getComputedStyle(viewport).overflow, 'hidden');
    }));

  void test(`${artifact}: follows the actual column span and reflows after a resize or filter change`, () =>
    withPaginator(artifact, async dom => {
      const reviews = dom.control('spinbutton', 'Отзывы от');
      await dom.find('#card104 svg + span').evaluate(span => {
        const count = span.parentElement?.nextElementSibling?.querySelector('span');
        if (count != null) count.textContent = '10 отзывов';
      });
      await reviews.fill('50');
      await reviews.press('Enter');
      await dom.find('#card104[data-ozr-hidden]').waitFor();
      assert.deepEqual(placement(dom, 201), ['13', '-429px']);
      dom.addStyle('.tile-root { grid-column-start:span 4; height:380px }');
      dom.window.dispatchEvent(new dom.window.Event('resize'));
      await afterLayout(dom);
      assert.deepEqual(placement(dom, 201), ['9', '-380px']);
      assert.equal(placement(dom, 202)[1], '-380px');
      assert.equal(placement(dom, 203)[1], '0px');
      await reviews.fill('');
      await reviews.press('Enter');
      assert.equal(placement(dom, 201)[1], '0px');
    }));

  void test(`${artifact}: ignores parked pages until Ozon reactivates them by changing only their position`, () =>
    withPaginator(artifact, async (dom, viewport) => {
      viewport.insertAdjacentHTML('beforeend', separator(-9999) + page(-9999, batch(301, ['4.9', '4.8'])));
      await setRating(dom, '4.8');
      await afterLayout(dom);
      assert.deepEqual(placement(dom, 202), ['7', '-429px']);
      assert.equal(placement(dom, 301)[1], '0px');
      const parked = viewport.querySelectorAll<HTMLElement>('[style*="-9999px"]');
      assert.equal(parked.length, 2);
      parked.forEach((element, index) => { element.style.transform = `translateY(${String(440 + index * 12)}px)`; });
      await afterLayout(dom);
      assert.deepEqual(placement(dom, 301), ['7', '-429px']);
    }));

  void test(`${artifact}: keeps the current row in place when the preceding virtual page unloads`, () =>
    withPaginator(artifact, async (dom, viewport) => {
      const previous = [...viewport.children];
      viewport.insertAdjacentHTML('beforeend', page(440, batch(301, ['4.9', '4.8', '4.8', '4.8'])) + separator(440));
      await setRating(dom, '4.8');
      await afterLayout(dom);
      assert.deepEqual(placement(dom, 301), ['7', '-429px']);
      for (const element of previous) element.remove();
      await afterLayout(dom);
      assert.deepEqual(placement(dom, 301), ['7', '-429px']);
      const gap = await dom.find('[data-widget="separator"]').element();
      assert.equal(dom.window.getComputedStyle(gap).height, '0px');
    }));
}
