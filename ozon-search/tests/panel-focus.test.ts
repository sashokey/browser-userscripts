import assert from 'node:assert/strict';
import { test } from 'node:test';
import { artifacts, withDom, type Fixture } from './dom.ts';
import { listing, priceFilter } from './fixtures/listing.ts';

const route = '/category/example-123/';

async function onReviewInsertion(dom: Fixture, run: (input: HTMLInputElement, panel: Element) => void) {
  const { window } = dom;
  let inserted = false;
  window.customElements.define('fixture-price', class extends window.HTMLElement {
    connectedCallback() {
      const panel = this.closest('[data-ozr][aria-label="Количество отзывов"]');
      if (panel === null || inserted) return;
      const input = panel.querySelector('input');
      assert.ok(input !== null);
      inserted = true;
      run(input, panel);
    }
  });
  const heading = window.document.createElement('fixture-price');
  heading.textContent = 'Цена';
  (await dom.find('h3').element()).replaceWith(heading);
}

function expectSelection(dom: Fixture, input: HTMLInputElement, start: number, end: number) {
  assert.equal(dom.window.document.activeElement, input);
  assert.equal(input.value, '1234');
  assert.deepEqual([input.selectionStart, input.selectionEnd], [start, end]);
}

for (const artifact of artifacts) {
  for (const direction of ['backward', 'forward', 'none'] as const) {
    for (const change of ['move', 'replace', 'delayed replacement']) {
      void test(`${artifact}: keeps ${direction} selection during panel ${change}`, () =>
        withDom(artifact, listing(), route, async (dom, code) => {
          dom.run(code);
          const field = dom.control('spinbutton', 'Отзывы от');
          await field.fill('1234');
          await field.press('Enter');
          const original = await field.input();
          const panel = original.closest('[data-ozr]');
          const anchor = panel?.previousElementSibling;
          assert.ok(panel !== null && anchor != null);
          original.focus();
          original.setSelectionRange(1, 3, direction);
          expectSelection(dom, original, 1, 3);
          assert.equal(original.selectionDirection, direction);
          if (change === 'move') panel.before(dom.window.document.createElement('div'));
          else if (change === 'replace') panel.remove();
          else {
            const widget = await dom.find('[data-widget="filtersDesktop"]').element();
            const block = (await dom.find('[filter-key="currency_price"]').element()).parentElement;
            assert.ok(block !== null);
            block.remove();
            await dom.afterLayout();
            assert.equal(field.count(), 0);
            original.setSelectionRange(0, 4, direction === 'forward' ? 'backward' : 'forward');
            widget.prepend(block);
          }
          await dom.afterLayout();
          const current = await field.input();
          assert.equal(current === original, change === 'move');
          if (change === 'move') assert.equal(anchor.nextElementSibling, panel);
          expectSelection(dom, current, 1, 3);
          assert.equal(current.selectionDirection, direction);
        }));
    }
  }

  for (const move of ['none', 'reorder', 'transfer']) {
    void test(`${artifact}: keeps selection set during panel insertion, ${move}`, () =>
      withDom(artifact, listing(), route, async (dom, code) => {
        const root = await dom.find('#layoutPage').element();
        const widget = await dom.find('[data-widget="filtersDesktop"]').element();
        const price = await dom.find('[filter-key="currency_price"]').element();
        const focused: HTMLInputElement[] = [];
        await onReviewInsertion(dom, (input, panel) => {
          focused.push(input);
          if (move === 'reorder') widget.prepend(panel);
          if (move === 'transfer') root.append(panel);
          input.value = '1234';
          input.focus();
          input.setSelectionRange(1, 3);
        });
        dom.run(code);
        await dom.afterLayout();
        await dom.afterLayout();
        const input = await dom.control('spinbutton', 'Отзывы от').input();
        assert.equal(focused.length, 1);
        assert.equal(focused[0], input);
        assert.equal(price.parentElement?.nextElementSibling?.nextElementSibling, input.closest('[data-ozr]'));
        expectSelection(dom, input, 1, 3);
      }));
  }

  for (const destination of ['restore', 'reviews', 'price', 'blur', 'price then blur', 'price then later blur', 'late selection']) {
    void test(`${artifact}: respects ${destination} focus through two panel replacements`, () =>
      withDom(artifact, listing(), route, async (dom, code) => {
        dom.run(code);
        const field = dom.control('spinbutton', 'Отзывы от');
        const price = await dom.find('[aria-label="Цена от"]').input();
        await field.fill('1234');
        await field.press('Enter');
        let current = await field.input();
        current.setSelectionRange(0, 2);
        current.focus();
        expectSelection(dom, current, 0, 2);
        if (destination === 'late selection') {
          await dom.afterLayout();
          current.setSelectionRange(2, 4);
          await dom.afterLayout();
          expectSelection(dom, current, 2, 4);
        } else if (destination !== 'restore') {
          await onReviewInsertion(dom, input => {
            const target = destination.startsWith('price') ? price : input;
            target.value = '1234';
            target.focus();
            target.setSelectionRange(1, 3);
            if (destination === 'blur' || destination === 'price then blur') target.blur();
          });
        }
        for (let n = 0; n < 2; n++) {
          const panel = current.closest('[data-ozr]');
          assert.ok(panel !== null);
          panel.remove();
          await dom.afterLayout();
          const restored = await field.input();
          assert.notEqual(restored, current);
          if (destination === 'price then later blur' && n === 0) {
            expectSelection(dom, price, 1, 3);
            price.blur();
          }
          if (destination.endsWith('blur')) assert.equal(dom.window.document.activeElement, dom.window.document.body);
          else if (destination === 'restore') expectSelection(dom, restored, 0, 2);
          else if (destination === 'late selection') expectSelection(dom, restored, 2, 4);
          else expectSelection(dom, destination === 'price' ? price : restored, 1, 3);
          current = restored;
        }
      }));
  }

  for (const replace of [false, true]) {
    void test(`${artifact}: respects an existing field when the price block is ${replace ? 'replaced' : 'duplicated'}`, () =>
      withDom(artifact, listing(), route, async (dom, code) => {
        dom.run(code);
        const field = dom.control('spinbutton', 'Отзывы от');
        await field.fill('1234');
        await field.press('Enter');
        const original = await field.input();
        original.setSelectionRange(1, 3);
        original.focus();
        const widget = await dom.find('[data-widget="filtersDesktop"]').element();
        if (replace) {
          const block = await dom.find('[filter-key="currency_price"]').element();
          block.replaceWith(block.cloneNode(true));
        } else widget.insertAdjacentHTML('afterend', `<aside data-widget="filtersDesktop">${priceFilter}</aside>`);
        await dom.afterLayout();
        const current = await field.input();
        assert.equal(field.count(), replace ? 1 : 2);
        if (!replace) {
          const other = widget.nextElementSibling;
          assert.ok(other?.matches('[data-widget="filtersDesktop"]') === true);
          assert.equal(other.querySelectorAll('[data-ozr] [aria-label="Отзывы от"]').length, 1);
        }
        assert.equal(current === original, !replace);
        expectSelection(dom, current, 1, 3);
      }));
  }

  for (const flag of ['disabled', 'readOnly'] as const) {
    void test(`${artifact}: an input event from a ${flag} field cannot replace saved focus`, () =>
      withDom(artifact, listing(), route, async (dom, code) => {
        dom.run(code);
        const field = dom.control('spinbutton', 'Отзывы от');
        await field.fill('1234');
        await field.press('Enter');
        const original = await field.input();
        original.setSelectionRange(1, 3);
        original.focus();
        const blocked = await dom.control('spinbutton', 'Оценка от').input();
        blocked[flag] = true;
        blocked.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
        const panel = original.closest('[data-ozr]');
        assert.ok(panel !== null);
        panel.remove();
        await dom.afterLayout();
        const current = await field.input();
        assert.notEqual(current, original);
        expectSelection(dom, current, 1, 3);
      }));
  }

  void test(`${artifact}: ignores selection changes on a detached field while the price block is absent`, () =>
    withDom(artifact, listing(), route, async (dom, code) => {
      dom.run(code);
      const field = dom.control('spinbutton', 'Отзывы от');
      await field.fill('1234');
      await field.press('Enter');
      const original = await field.input();
      original.setSelectionRange(1, 3);
      original.focus();
      const widget = await dom.find('[data-widget="filtersDesktop"]').element();
      const block = (await dom.find('[filter-key="currency_price"]').element()).parentElement;
      assert.ok(block !== null);
      block.remove();
      await dom.afterLayout();
      assert.equal(original.isConnected, false);
      assert.equal(field.count(), 0);
      original.setSelectionRange(2, 4);
      assert.deepEqual([original.selectionStart, original.selectionEnd], [2, 4]);
      widget.prepend(block);
      await dom.afterLayout();
      const current = await field.input();
      assert.notEqual(current, original);
      expectSelection(dom, current, 1, 3);
    }));
}
