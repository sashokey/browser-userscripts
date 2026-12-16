// ==UserScript==
// @name         Ozon - Rating and Review Filters
// @namespace    https://github.com/sashokey/browser-userscripts
// @version      14
// @description  Violentmonkey: adds rating and review ranges and a 30-minute delivery filter. Filters loaded and newly loaded products.
// @match        https://www.ozon.ru/*
// @match        https://ozon.ru/*
// @run-at       document-idle
// @grant        none
// @inject-into  content
// @noframes
// @updateURL    https://raw.githubusercontent.com/sashokey/browser-userscripts/master/ozon-search/ozon-search.user.js
// @downloadURL  https://raw.githubusercontent.com/sashokey/browser-userscripts/master/ozon-search/ozon-search.user.js
// ==/UserScript==

(() => {
  'use strict';
  const ID = 'ozon-rating-range';
  if (document.getElementById(ID + '-style') !== null) return;
  const PRICE = '[filter-key="currency_price"], [filterkey="currency_price"]';
  const GRID = '[data-widget="tileGridDesktop"]';
  const CARD = GRID + ' .tile-root';
  const FILTERS = '[data-widget="filtersDesktop"]';
  const SEARCH = '[data-widget="searchBarDesktop"]';
  const FRESH_FLAG = '[title="Ozon fresh"]';
  const PRODUCT_LINK = 'a[href*="/product/"]';
  const WIDGETS = [FILTERS, GRID, SEARCH].join(', ');
  const reviewOffset = 2;
  type RangeOffset = 0 | typeof reviewOffset;
  interface Panel {
    root: HTMLElement;
    price: HTMLElement;
    range: HTMLElement;
    inputs: HTMLInputElement[];
    error: HTMLElement;
    offset: RangeOffset;
  }
  interface Metrics {
    rating: number;
    reviews: number;
    key: string;
    delivery: boolean | null;
    quantity: boolean;
    grid: HTMLElement;
  }
  const deliveryPanels = new Map<HTMLElement, { anchor: HTMLElement; input: HTMLInputElement }>();
  const cartTimers = new Map<string, number>();
  const knownDelivery = new Map<string, boolean>(), pendingCart = new Map<string, number>();
  const panels = new Map<HTMLElement, Panel>(), cards = new Map<HTMLElement, Metrics>(), dirty = new Set<ParentNode>([document]);
  let context: string | undefined;
  let values = ['', '5', '', ''];
  let draft: { offset: RangeOffset; values: string[]; due?: number } | null = null;
  let focus: { offset: RangeOffset; index: number; start: number | null; end: number | null } | null = null;
  let frame = 0, timer: number | undefined, serial = 0;
  const observedWidgets = new Set<HTMLElement>();
  const hydratedPrices = new WeakSet<Element>();
  let activeRoot: HTMLElement | null = null;
  let routeRoot: HTMLElement | null = null;
  let freshOnly = false;
  try { freshOnly = sessionStorage.getItem(ID + '-fresh-only') === 'true'; } catch {}
  const style = document.createElement('style');
  style.id = ID + '-style';
  style.textContent = `
    [data-ozr-hidden]{display:none!important}
    [data-ozr-flow="viewport"]{overflow:visible!important}
    [data-ozr-flow="gap"]{height:0!important}
    [data-ozr-flow="lead"],[data-ozr-flow="join"]{margin-top:var(--ozr-lift)!important}
    [data-ozr-flow="lead"]{grid-column-end:var(--ozr-end)!important}
    [data-ozr] [data-ozr-range]{margin-bottom:0}
    [data-ozr] [data-ozr-field] p{display:block;pointer-events:none}
    [data-ozr] [data-ozr-field][data-ozr-focus]{outline:1px solid var(--bgActionPrimary,#005bff)}
    [data-ozr] [data-ozr-field][data-ozr-value] p{visibility:hidden}
    [data-ozr] [data-ozr-field]:has(input[aria-invalid="true"]){border-color:var(--ozAccentAlert,#f91155)}
    [data-ozr] [data-ozr-error]{color:var(--ozAccentAlert,#f91155);font-size:12px;line-height:16px;margin-top:8px}
    [data-ozr] [data-ozr-error]:empty{display:none}
    [data-ozr-empty]{box-sizing:border-box;padding:32px 24px;color:var(--textSecondary,#707f8d);font:inherit}
    [data-ozr-empty][hidden]{display:none}
    [data-ozr-delivery]{display:block;box-sizing:border-box;flex:0 0 100%;width:100%;min-width:0;margin:0 0 24px;color:var(--ozTextPrimary,#001a34);font:inherit}
    [data-ozr-delivery] label{display:flex;box-sizing:border-box;align-items:center;justify-content:space-between;gap:16px;width:100%;margin:0;padding:0;position:relative;cursor:pointer;min-height:32px;color:inherit;font-family:inherit;font-size:16px;line-height:20px;font-weight:600}
    [data-ozr-delivery] input{position:absolute;right:0;top:50%;transform:translateY(-50%);width:44px;height:28px;margin:0;opacity:0;cursor:pointer}
    [data-ozr-switch]{display:block;box-sizing:content-box;flex:0 0 44px;width:44px;height:28px;margin:2px 0;border-radius:16px;background:var(--graphicNeutral,#dfe5ef);pointer-events:none}
    [data-ozr-switch]::after{content:"";display:block;width:24px;height:24px;margin:2px;border-radius:50%;background:#fff}
    [data-ozr-delivery] input:checked + [data-ozr-switch]{background:var(--bgActionPrimary,#005bff)}
    [data-ozr-delivery] input:checked + [data-ozr-switch]::after{transform:translateX(16px)}
    [data-ozr-delivery] input:focus-visible + [data-ozr-switch]{outline:2px solid var(--bgActionPrimary,#005bff);outline-offset:3px}
  `;
  document.head.append(style);
  const empty = document.createElement('div');
  empty.dataset['ozrEmpty'] = '';
  empty.setAttribute('role', 'status');
  empty.hidden = true;

  function parse(value: string, index: number) {
    const text = value.trim().replace(',', '.');
    if (text.length === 0) return index === 1 ? 5 : index === 3 ? Infinity : 0;
    if (index > 1) {
      const digits = text.replace(/\s/g, '');
      return /^\d+$/.test(digits) && Number.isSafeInteger(+digits) ? +digits : NaN;
    }
    return /^\d(?:\.\d*)?$/.test(text) && +text <= 5 ? +text : NaN;
  }

  function save() {
    try { sessionStorage.setItem(ID, JSON.stringify({ context, values })); } catch {}
  }

  function isFresh() {
    const url = new URL(location.href);
    if (/^\/(?:product|cart|my)(?:\/|$)/.test(url.pathname)) return false;
    return url.searchParams.get('miniapp') === 'supermarket'
      || url.pathname === '/category/supermarket-25000/'
      || document.querySelector(SEARCH + ' ' + FRESH_FLAG) !== null;
  }

  function appendSwitch(root: HTMLElement, text: string, checked: boolean, tooltip: string) {
    const label = document.createElement('label');
    const title = document.createElement('span');
    title.textContent = text;
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('role', 'switch');
    input.checked = checked;
    const track = document.createElement('span');
    track.dataset['ozrSwitch'] = '';
    track.setAttribute('aria-hidden', 'true');
    label.title = tooltip;
    label.append(title, input, track);
    root.append(label);
    return input;
  }

  function priceReady(widget: HTMLElement, range: Element) {
    if (hydratedPrices.has(range)) return true;
    if (widget.style.minHeight.length === 0 && range.querySelector('input[type="text"][value]') !== null) return false;
    hydratedPrices.add(range);
    return true;
  }

  function mountDelivery() {
    const anchors = new Map<HTMLElement, boolean>();
    if (isFresh()) {
      for (const widget of document.querySelectorAll<HTMLElement>(FILTERS)) {
        const range = widget.querySelector(PRICE);
        if (range !== null && validPrice(range) && !priceReady(widget, range)) continue;
        const panel = [...panels.values()].find(p => p.offset === reviewOffset && p.root.isConnected && widget.contains(p.root));
        anchors.set(panel?.root ?? widget, panel === undefined);
      }
    }
    for (const [root, panel] of deliveryPanels) {
      const prepend = anchors.get(panel.anchor);
      if (!root.isConnected || prepend === undefined) {
        root.remove();
        deliveryPanels.delete(root);
        continue;
      }
      if (root !== (prepend ? panel.anchor.firstElementChild : panel.anchor.nextElementSibling)) {
        const focused = document.activeElement;
        if (prepend) panel.anchor.prepend(root);
        else panel.anchor.after(root);
        if (focused instanceof HTMLInputElement && root.contains(focused)) focused.focus({ preventScroll: true });
      }
    }
    for (const [anchor, prepend] of anchors) {
      if ([...deliveryPanels.values()].some(p => p.anchor === anchor)) continue;
      const root = document.createElement('div');
      root.dataset['ozr'] = '';
      root.dataset['ozrDelivery'] = '';
      const input = appendSwitch(root, 'За 30 минут', freshOnly, 'Показывать только товары с меткой «За 30 минут». Итоговые доставки определяет Ozon в корзине.');
      input.addEventListener('change', () => {
        freshOnly = input.checked;
        try { sessionStorage.setItem(ID + '-fresh-only', String(freshOnly)); } catch {}
        for (const panel of deliveryPanels.values()) panel.input.checked = freshOnly;
        schedule(document);
      });
      deliveryPanels.set(root, { anchor, input });
      if (prepend) anchor.prepend(root);
      else anchor.after(root);
    }
  }

  function normalizedText(element: Element | null) {
    return (element?.textContent ?? '').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  }

  function productKey(card: HTMLElement) {
    const link = card.querySelector(PRODUCT_LINK);
    if (link === null) return '';
    try { return new URL(link.getAttribute('href') ?? '', location.href).pathname.match(/\/product\/(?:[^/]*-)?(\d+)\/?$/)?.[1] ?? ''; } catch { return ''; }
  }

  function deliveryLabel(card: HTMLElement) {
    let fast: boolean | null = null;
    for (const button of card.querySelectorAll('button, [role="button"]')) {
      let hidden = false;
      for (let node: Element | null = button; node !== null && node !== card; node = node.parentElement) {
        const css = getComputedStyle(node);
        if ((node instanceof HTMLElement && node.hidden !== false) || node.getAttribute('aria-hidden') === 'true'
          || css.display === 'none' || css.visibility === 'hidden') {
          hidden = true;
          break;
        }
      }
      if (hidden) continue;
      const text = normalizedText(button);
      if (!/^(?:за\s|через\s|(?:сегодня|завтра|послезавтра)(?:\s|$))/i.test(text)) continue;
      if (!/^за 30 мин(?:ут)?\.?$/i.test(text)) return false;
      fast = true;
    }
    return fast;
  }

  function hasQuantity(card: HTMLElement) {
    return [...card.querySelectorAll('button')].some(button => {
      const parent = button.parentElement;
      return parent !== null && /^\d+$/.test(normalizedText(parent)) && Number(normalizedText(parent)) > 0
        && parent.querySelectorAll('button').length === 2
        && parent.querySelector('svg path[d^="M13.416 6.75"]') !== null
        && parent.querySelector('svg path[d^="M8 1.333"]') !== null;
    });
  }

  function captureCart(event: Event) {
    if (activeRoot === null) return;
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLElement>('button, [role="button"]');
    const card = button?.closest<HTMLElement>(CARD);
    if (card == null || button === null || !/^за 30 мин(?:ут)?\.?$/i.test(normalizedText(button))) return;
    const key = productKey(card);
    if (key.length === 0 || deliveryLabel(card) !== true) return;
    knownDelivery.set(key, true);
    const deadline = Date.now() + 8000;
    pendingCart.set(key, deadline);
    clearTimeout(cartTimers.get(key));
    const expiry = window.setTimeout(() => {
      if (pendingCart.get(key) !== deadline) return;
      pendingCart.delete(key);
      cartTimers.delete(key);
      schedule(document);
    }, 8000);
    cartTimers.set(key, expiry);
  }

  function storedRanges(value: unknown): value is string[] {
    if (!Array.isArray(value) || (value.length !== 2 && value.length !== 4)) return false;
    return value.every((part: unknown) => typeof part === 'string');
  }

  function syncContext() {
    const url = new URL(location.href);
    if (navigation === undefined) lastUrl = url.href;
    const text = url.searchParams.get('text') ?? '';
    const miniapp = url.searchParams.get('miniapp') ?? '';
    const legacy = url.pathname + '?' + text + '&' + miniapp;
    const next = url.pathname + '?' + new URLSearchParams({ text, miniapp }).toString();
    if (context === next) return;
    const initial = context === undefined;
    context = next;
    knownDelivery.clear();
    pendingCart.clear();
    for (const timer of cartTimers.values()) clearTimeout(timer);
    cartTimers.clear();
    dirty.add(document);
    draft = focus = null;
    values = ['', '5', '', ''];
    try {
      const stored = sessionStorage.getItem(ID);
      const saved: unknown = stored === null ? null : JSON.parse(stored);
      if (typeof saved === 'object' && saved !== null
        && 'context' in saved && typeof saved.context === 'string'
        && 'values' in saved && storedRanges(saved.values)) {
        const strings = saved.values;
        const next = strings.length === 2 ? [...strings, '', ''] : strings;
        const [a = NaN, b = NaN, c = NaN, d = NaN] = next.map(parse);
        if (a <= b && c <= d) {
          if (initial && (saved.context === context || saved.context === legacy)) values = next;
          if (!initial || saved.context !== context) save();
        }
      }
    } catch {}
    clearTimeout(timer);
    for (const panel of panels.values()) restore(panel);
  }

  function paint(panel: Panel) {
    panel.inputs.forEach((input, i) => {
      const field = input.closest<HTMLElement>('[data-ozr-field]');
      field?.toggleAttribute('data-ozr-focus', document.activeElement === input);
      field?.toggleAttribute('data-ozr-value', input.value.length > 0);
      const n = parse(input.value, panel.offset + i);
      if (Number.isFinite(n)) input.setAttribute('aria-valuenow', String(n));
      else input.removeAttribute('aria-valuenow');
    });
  }

  function validate(panel: Panel, show: boolean) {
    const nums = panel.inputs.map((input, i) => parse(input.value, panel.offset + i));
    const reversed = (nums[0] ?? NaN) > (nums[1] ?? NaN);
    const invalid = nums.map(n => Number.isNaN(n) || reversed);
    panel.inputs.forEach((input, i) => { input.setAttribute('aria-invalid', String(show && invalid[i])); });
    panel.error.textContent = show && invalid.some(Boolean)
      ? reversed ? '«От» не должно быть больше «До»' : panel.offset === reviewOffset ? 'Введите целое число от 0' : 'Введите оценку от 0 до 5'
      : '';
    paint(panel);
    return invalid.some(Boolean) ? null : nums;
  }

  function restore(panel: Panel) {
    panel.inputs.forEach((input, i) => { input.value = values[panel.offset + i] ?? ''; });
    validate(panel, false);
  }

  function scheduleDraft(panel: Panel) {
    const pending = draft;
    if (pending?.offset !== panel.offset || pending.due === undefined) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (draft === pending) commit(panel, false);
    }, Math.max(0, pending.due - Date.now()));
  }

  function commit(panel: Panel, normalize: boolean) {
    if (panels.get(panel.root) !== panel || !panel.root.isConnected || !panel.price.contains(panel.range) || !validPrice(panel.range)) return;
    if (panel.inputs.some(input => input.disabled || input.readOnly)) return;
    const nums = validate(panel, normalize);
    if (nums === null) return;
    const normalized = nums.map((n, i) => {
      const text = panel.inputs[i]?.value.trim() ?? '';
      if (text.length === 0 && panel.offset + i !== 1) return '';
      const decimal = String(n);
      return decimal.includes('e') ? text.replace(',', '.') : decimal;
    });
    values.splice(panel.offset, 2, ...normalized);
    if (draft?.offset === panel.offset) {
      if (normalize) draft = null;
      else delete draft.due;
    }
    save();
    for (const other of panels.values()) {
      if (other.offset === panel.offset && (normalize || other !== panel && !other.root.contains(document.activeElement))) restore(other);
    }
    apply();
  }

  function onEvent(event: Event) {
    if (!(event.target instanceof Element)) return;
    const root = event.target.closest<HTMLElement>('[data-ozr]');
    const panel = root !== null ? panels.get(root) : undefined;
    if (panel === undefined) return;
    const input = event.target.closest('input');
    if (input === null) {
      if (event.type === 'click') event.target.closest('[data-ozr-field]')?.querySelector<HTMLInputElement>('input:not(:disabled)')?.focus();
      return;
    }
    if (event.type === 'focusin') {
      focus = { offset: panel.offset, index: panel.inputs.indexOf(input), start: input.selectionStart, end: input.selectionEnd };
      paint(panel);
    }
    if (input.disabled || input.readOnly) return;
    if (event.type === 'input') {
      draft = { offset: panel.offset, values: panel.inputs.map(input => input.value) };
      focus = { offset: panel.offset, index: panel.inputs.indexOf(input), start: input.selectionStart, end: input.selectionEnd };
      clearTimeout(timer);
      if (!(event instanceof InputEvent && event.isComposing) && validate(panel, false) !== null) {
        draft.due = Date.now() + 450;
        scheduleDraft(panel);
      }
    }
    if (event.type === 'focusout') {
      const previous = focus;
      queueMicrotask(() => {
        if (!panel.root.isConnected) return;
        if (focus === previous) focus = null;
        clearTimeout(timer);
        commit(panel, true);
      });
    }
    if (event instanceof KeyboardEvent && event.type === 'keydown') {
      if (event.key === 'Escape') {
        event.preventDefault();
        clearTimeout(timer);
        draft = null;
        restore(panel);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        clearTimeout(timer);
        commit(panel, true);
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        const n = parse(input.value, panel.offset + panel.inputs.indexOf(input));
        if (Number.isFinite(n)) {
          const reviews = panel.offset === reviewOffset;
          const scale = reviews ? 1 : 10;
          input.value = String(Math.max(0, Math.min(reviews ? Number.MAX_SAFE_INTEGER : 50, Math.round(n * scale) + (event.key === 'ArrowUp' ? 1 : -1))) / scale);
          clearTimeout(timer);
          commit(panel, true);
        }
      }
    }
  }

  function validPrice(range: Element): boolean {
    return range.matches(PRICE) && range.querySelectorAll('input[type="text"]').length === 2;
  }

  function mount(range: HTMLElement) {
    if (range.closest('[data-ozr]') !== null || !validPrice(range)) return;
    const filters = range.closest<HTMLElement>(FILTERS);
    if (filters !== null && !priceReady(filters, range)) return;
    let block = range.parentElement;
    const widget = range.closest('[data-widget]');
    while (block !== null && block !== widget && !/^Цена(?:\s|$)/.test(block.firstElementChild?.textContent.trim() ?? '')) block = block.parentElement;
    if (block === null || block === widget) return;
    let anchor = block;
    for (const offset of [0, reviewOffset] as const) anchor = mountPanel(range, block, anchor, offset);
  }

  function mountPanel(range: HTMLElement, block: HTMLElement, anchor: HTMLElement, offset: RangeOffset): HTMLElement {
    let panel = [...panels.values()].find(p => p.price === block && p.range === range && p.offset === offset && p.root.isConnected);
    if (panel === undefined) {
      const reviews = offset === reviewOffset;
      const root = block.cloneNode(false);
      if (!(root instanceof HTMLElement)) return anchor;
      root.dataset['ozr'] = '';
      root.removeAttribute('id');
      root.setAttribute('role', 'group');
      root.setAttribute('aria-label', reviews ? 'Количество отзывов' : 'Оценка товара');
      const heading = block.firstElementChild?.cloneNode(true);
      if (!(heading instanceof HTMLElement)) return anchor;
      const title = [...heading.querySelectorAll('*'), heading].find(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent?.trim() === 'Цена'));
      if (!(title instanceof HTMLElement)) return anchor;
      title.textContent = reviews ? 'Количество отзывов' : 'Оценка';
      title.title = reviews ? 'По отзывам загруженных товаров. Пустое поле «До» — без ограничения.' : 'По оценкам загруженных товаров. При заданном диапазоне товары без оценки скрываются.';
      const copy = range.cloneNode(true);
      if (!(copy instanceof HTMLElement)) return anchor;
      copy.removeAttribute('filter-key');
      copy.removeAttribute('filterkey');
      copy.removeAttribute('type');
      copy.dataset['ozrRange'] = '';
      copy.querySelectorAll('input[type="range"]').forEach(el => el.parentElement?.remove());
      const body = range.parentElement === block ? copy : range.parentElement?.cloneNode(false);
      if (!(body instanceof HTMLElement)) return anchor;
      if (body !== copy) body.append(copy);
      const error = document.createElement('div');
      error.dataset['ozrError'] = '';
      error.id = ID + '-error-' + String(++serial);
      error.setAttribute('aria-live', 'polite');
      const inputs = [...copy.querySelectorAll('input')];
      if (inputs.length !== 2) return anchor;
      inputs.forEach((input, i) => {
        input.removeAttribute('id');
        input.removeAttribute('name');
        input.removeAttribute('value');
        input.removeAttribute('maxlength');
        input.inputMode = reviews ? 'numeric' : 'decimal';
        input.autocomplete = 'off';
        input.spellcheck = false;
        input.setAttribute('role', 'spinbutton');
        input.setAttribute('aria-label', (reviews ? 'Отзывы' : 'Оценка') + (i > 0 ? ' до' : ' от'));
        input.setAttribute('aria-valuemin', '0');
        if (reviews) input.removeAttribute('aria-valuemax');
        else input.setAttribute('aria-valuemax', '5');
        input.setAttribute('aria-describedby', error.id);
        const field = input.parentElement?.parentElement;
        if (field != null) field.dataset['ozrField'] = '';
      });
      root.append(heading, body, error);
      panel = { root, price: block, range, inputs, error, offset };
      panels.set(root, panel);
      restore(panel);
      if (draft?.offset === offset) {
        inputs.forEach((input, i) => { input.value = draft?.values[i] ?? ''; });
        validate(panel, false);
      }
      anchor.after(root);
      if (focus?.offset === offset) {
        const saved = focus, input = inputs[saved.index];
        input?.focus({ preventScroll: true });
        input?.setSelectionRange(saved.start, saved.end);
      }
      scheduleDraft(panel);
    } else if (panel.root.previousElementSibling !== anchor) {
      const focused = panel.inputs.find(input => input === document.activeElement);
      const start = focused?.selectionStart ?? null, end = focused?.selectionEnd ?? null;
      anchor.after(panel.root);
      if (focused !== undefined) {
        focused.focus({ preventScroll: true });
        focused.setSelectionRange(start, end);
      }
    }
    [...range.querySelectorAll<HTMLInputElement>('input[type="text"]')].forEach((input, i) => {
      const own = panel.inputs[i];
      if (own !== undefined) { own.disabled = input.disabled; own.readOnly = input.readOnly; }
    });
    paint(panel);
    return panel.root;
  }

  function metrics(card: HTMLElement): Metrics | null {
    let rating = NaN, reviews = NaN, reviewFound = false;
    for (const span of card.querySelectorAll('svg + span')) {
      const icon = span.previousElementSibling;
      if (icon === null) continue;
      if (icon.getAttribute('style')?.includes('graphicRating') === true || icon.querySelector('path[d^="M8 2a1 1 0 0 1"]') !== null) {
        const n = parse(span.textContent, 0);
        if (n > 0) rating = n;
      } else if (icon.querySelector('path[d^="M8.546 3C11.93"]') !== null || /отзыв/i.test(span.textContent)) {
        const match = span.textContent.replace(/\s/g, '').match(/^(\d+)(?:отзыв(?:а|ов)?)?$/i);
        reviews = match !== null ? parse(match[1] ?? '', 2) : NaN;
        reviewFound = true;
      }
    }
    const grid = card.closest<HTMLElement>(GRID);
    if (grid === null) return null;
    const key = productKey(card), delivery = deliveryLabel(card);
    if (key.length > 0 && delivery !== null) knownDelivery.set(key, delivery);
    return { rating, reviews: !reviewFound && Number.isNaN(rating) ? 0 : reviews, key, delivery, quantity: hasQuantity(card), grid };
  }

  interface PartialRow {
    used: number;
    span: number;
    tracks: string;
    height: number;
  }
  type Flow = 'viewport' | 'gap' | 'lead' | 'join' | PartialRow;
  let flow = new Map<HTMLElement, Flow>();
  const pageOrder = new WeakMap<HTMLElement, number>();
  const pageObserver = new MutationObserver(() => { schedule(); });

  function setFlow(next: Map<HTMLElement, Flow>) {
    for (const [node, role] of flow) {
      if (next.has(node)) continue;
      if (typeof role === 'string') node.removeAttribute('data-ozr-flow');
      else {
        node.style.removeProperty('--ozr-lift');
        node.style.removeProperty('--ozr-end');
      }
    }
    for (const [node, role] of next) {
      if (typeof role === 'string') {
        if (node.dataset['ozrFlow'] !== role) node.dataset['ozrFlow'] = role;
      } else {
        const lift = String(-role.height) + 'px', end = String(role.used + role.span + 1);
        if (node.style.getPropertyValue('--ozr-lift') !== lift) node.style.setProperty('--ozr-lift', lift);
        if (node.style.getPropertyValue('--ozr-end') !== end) node.style.setProperty('--ozr-end', end);
      }
    }
    flow = next;
  }

  function orderedPages(section: HTMLElement) {
    const pages = [];
    for (const page of section.children) {
      if (!(page instanceof HTMLElement)) continue;
      const offset = page.style.transform.match(/^translateY\((-?[\d.]+)px\)$/);
      if (offset !== null) pageObserver.observe(page, { attributeFilter: ['style'] });
      const top = Number(offset?.[1] ?? 0);
      if (top < 0) {
        pageOrder.delete(page);
        continue;
      }
      const widget = page.querySelector<HTMLElement>('[data-widget]');
      pages.push({ page, widget, top, order: pageOrder.get(page) ?? Infinity, separator: widget?.dataset['widget'] === 'separator' });
    }
    pages.sort((a, b) => {
      const byTop = a.top - b.top;
      if (byTop > 0 || byTop < 0) return byTop;
      if (a.order !== b.order) return a.order - b.order;
      return Number(b.separator) - Number(a.separator);
    });
    pages.forEach(({ page }, index) => { pageOrder.set(page, index); });
    return pages;
  }

  function gridLayout(grid: Element, first: HTMLElement, last: HTMLElement) {
    const css = getComputedStyle(grid);
    if (css.display !== 'grid') return;
    const tracks = css.gridTemplateColumns;
    const count = tracks.split(' ').length;
    const span = Number(getComputedStyle(first).gridColumnStart.match(/^span (\d+)$/)?.[1]);
    const height = parseFloat(getComputedStyle(last).height);
    if (span > 0 && count > span && count % span === 0 && height > 0) return { tracks, count, span, height };
    return undefined;
  }

  function packRows(paginator: Element) {
    const next = new Map<HTMLElement, Flow>();
    let tail: PartialRow | undefined;
    for (const section of paginator.children) {
      if (!(section instanceof HTMLElement)) continue;
      const pages = orderedPages(section);
      let resume = (pages[0]?.top ?? 0) > 0;
      const gaps: HTMLElement[] = [];
      for (const { widget, separator } of pages) {
        if (separator && widget !== null) {
          gaps.push(widget);
          continue;
        }
        const gap = gaps.shift();
        const grid = widget?.firstElementChild;
        if (widget?.matches(GRID) !== true || grid == null || grid.children.length === 0 || grid.querySelector(':scope > :not(.tile-root)') !== null) {
          tail = undefined;
          resume = false;
          continue;
        }
        const visible = grid.querySelectorAll<HTMLElement>(':scope > .tile-root:not([data-ozr-hidden])');
        const first = visible[0], last = visible[visible.length - 1];
        if (first === undefined || last === undefined) {
          if (gap !== undefined) next.set(gap, 'gap');
          continue;
        }
        if (resume) {
          const previous = flow.get(widget);
          tail = typeof previous === 'object' && flow.get(first) === 'lead' ? previous : undefined;
          resume = false;
        }
        const layout = gridLayout(grid, first, last);
        if (layout === undefined) {
          tail = undefined;
          continue;
        }
        const { tracks, span, count, height } = layout;
        let used = 0;
        if (tail !== undefined && tail.tracks === tracks && tail.span === span) {
          used = tail.used;
          if (gap !== undefined) next.set(gap, 'gap');
          next.set(section, 'viewport');
          next.set(widget, tail);
          next.set(first, 'lead');
          for (let i = 1; i < (count - used) / span && i < visible.length; i++) {
            const card = visible[i];
            if (card !== undefined) next.set(card, 'join');
          }
        }
        used = (used + visible.length * span) % count;
        tail = used > 0 ? { used, span, tracks, height } : undefined;
      }
    }
    return next;
  }

  function apply() {
    const [lo = 0, hi = 5, min = 0, max = Infinity] = values.map(parse);
    const rated = panels.size > 0 && (lo > 0 || hi < 5);
    const reviewed = panels.size > 0 && (min > 0 || max < Infinity);
    const delivery = freshOnly && isFresh() && deliveryPanels.size > 0;
    const active = rated || reviewed || delivery;
    let shown = 0, total = 0, first: HTMLElement | undefined;
    for (const [card, { rating, reviews, key, delivery: label, quantity, grid }] of cards) {
      if (!card.isConnected || !card.matches(CARD)) {
        card.removeAttribute('data-ozr-hidden');
        cards.delete(card);
        continue;
      }
      const fast = label === true || label === null && knownDelivery.get(key) === true && (quantity || (pendingCart.get(key) ?? 0) > Date.now());
      const hide = delivery && !fast || rated && !(rating >= lo && rating <= hi) || reviewed && !(reviews >= min && reviews <= max);
      if (card.hasAttribute('data-ozr-hidden') !== hide) card.toggleAttribute('data-ozr-hidden', hide);
      if (active) {
        total++;
        first ||= grid;
        if (!hide) shown++;
      }
    }
    pageObserver.disconnect();
    const paginator = shown > 0 && shown < total ? activeRoot?.querySelector('#contentScrollPaginator') : undefined;
    if (paginator != null) setFlow(packRows(paginator));
    else if (flow.size > 0) setFlow(new Map());
    empty.hidden = !active || shown > 0 || total === 0;
    if (!empty.hidden && first !== undefined) {
      if (empty.nextElementSibling !== first) first.before(empty);
      const text = 'Среди загруженных товаров нет подходящих под фильтры. Измените фильтры или прокрутите ниже, чтобы загрузить ещё.';
      if (empty.textContent !== text) empty.textContent = text;
    }
  }

  function scan(scope: ParentNode, selector: string, visit: (element: HTMLElement) => void) {
    if (scope === document) { if (activeRoot === null) return; scope = activeRoot; }
    if (scope instanceof HTMLElement && scope.matches(selector)) visit(scope);
    for (const element of scope.querySelectorAll(selector)) if (element instanceof HTMLElement) visit(element);
  }

  function flush() {
    frame = 0;
    syncContext();
    for (const [root, panel] of panels) {
      if (!root.isConnected || !panel.price.isConnected || !panel.price.contains(panel.range) || !validPrice(panel.range)) {
        root.remove();
        panels.delete(root);
      }
    }
    for (const scope of dirty) {
      if (scope !== document && (!scope.isConnected || dirty.has(document) || hasDirtyAncestor(scope))) continue;
      scan(scope, PRICE, mount);
      scan(scope, CARD, card => {
        const next = metrics(card);
        if (next !== null) cards.set(card, next);
      });
    }
    dirty.clear();
    mountDelivery();
    apply();
  }

  function hasDirtyAncestor(scope: ParentNode) {
    for (let parent = scope.parentElement; parent !== null; parent = parent.parentElement) {
      if (dirty.has(parent)) return true;
    }
    return false;
  }

  function schedule(scope?: ParentNode) {
    if (activeRoot === null) return;
    if (scope !== undefined) dirty.add(scope);
    if (frame === 0) frame = requestAnimationFrame(flush);
  }

  for (const name of ['input', 'focusin', 'focusout', 'keydown', 'click']) document.addEventListener(name, onEvent);
  document.addEventListener('click', captureCart, true);
  function onWidgetChanges(records: MutationRecord[]) {
    for (const record of records) {
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      if (target === null || target.closest('[data-ozr], [data-ozr-empty]') !== null) continue;
      const search = target.closest<HTMLElement>(SEARCH);
      if (search !== null) {
        if (record.attributeName === 'title' || [...record.addedNodes, ...record.removedNodes].some(node => node instanceof Element && (node.matches(FRESH_FLAG) || node.querySelector(FRESH_FLAG) !== null))) schedule(search);
        continue;
      }
      const widget = target.closest<HTMLElement>(FILTERS);
      const card = target instanceof HTMLElement && cards.has(target) ? target : target.closest<HTMLElement>(CARD);
      const grid = target.closest(GRID);
      if (widget !== null) schedule(widget);
      else if (card !== null) schedule(card);
      else if (grid !== null && target !== grid && record.type === 'attributes') schedule(target);
      else for (const node of record.addedNodes) if (node instanceof HTMLElement) schedule(node);
      if (record.removedNodes.length > 0 && grid !== null) schedule();
    }
  }

  const widgetObserver = new MutationObserver(onWidgetChanges);

  function observeWidget(widget: HTMLElement) {
    if (observedWidgets.has(widget)) return;
    observedWidgets.add(widget);
    widgetObserver.observe(widget, { childList: true, subtree: true, characterData: true, attributeFilter: ['disabled', 'readonly', 'value', 'href', 'hidden', 'aria-hidden', 'style', 'filter-key', 'filterkey', 'type', 'title', 'class'] });
  }

  const structureObserver = new MutationObserver(records => {
    let removed = false;
    for (const record of records) {
      const target = record.target;
      if (!(target instanceof Element) || target.closest('[data-ozr], [data-ozr-empty]') !== null) continue;
      if (record.type === 'attributes') {
        if (record.attributeName === 'data-widget') {
          if (!(target instanceof HTMLElement)) continue;
          if (target.matches(WIDGETS)) {
            observeWidget(target);
            schedule(target);
          } else if (observedWidgets.has(target)) removed = true;
        } else if (target.matches(GRID) || target.querySelector(GRID) !== null) schedule(target);
        continue;
      }
      for (const node of record.addedNodes) {
        if (!(node instanceof HTMLElement) || node.matches('[data-ozr], [data-ozr-empty]')) continue;
        if (node.matches(WIDGETS) || node.querySelector(WIDGETS) !== null) {
          scan(node, WIDGETS, observeWidget);
          schedule(node);
        } else if (node.matches(PRICE) || node.querySelector(PRICE) !== null) schedule(node);
      }
      for (const node of record.removedNodes) {
        if (!(node instanceof Element) || node.matches('[data-ozr], [data-ozr-empty]')) continue;
        if (node.matches(WIDGETS) || node.querySelector(WIDGETS) !== null) removed = true;
        else if (node.matches(PRICE) || node.querySelector(PRICE) !== null) schedule();
      }
    }
    if (removed) {
      onWidgetChanges(widgetObserver.takeRecords());
      widgetObserver.disconnect();
      observedWidgets.clear();
      if (activeRoot !== null) scan(activeRoot, WIDGETS, observeWidget);
      schedule();
    }
  });

  const rootObserver = new MutationObserver(() => {
    if (document.getElementById('__ozon') !== routeRoot || document.getElementById('layoutPage') !== activeRoot) start();
    else observeRoots();
  });

  function observeRoots(): void {
    rootObserver.disconnect();
    const anchor = activeRoot ?? routeRoot;
    if (activeRoot === null) {
      if (anchor?.hasAttribute('data-server-rendered') === true) rootObserver.observe(anchor, { attributeFilter: ['data-server-rendered'] });
      else rootObserver.observe(anchor ?? document, { childList: true, subtree: true });
    }
    for (let parent = anchor?.parentNode; parent != null; parent = parent.parentNode)
      rootObserver.observe(parent, { childList: true });
  }

  function stop(keepRootObserver = false) {
    if (!keepRootObserver) { rootObserver.disconnect(); routeRoot = null; }
    structureObserver.disconnect();
    widgetObserver.disconnect();
    observedWidgets.clear();
    activeRoot = null;
    if (frame !== 0) cancelAnimationFrame(frame);
    frame = 0;
    clearTimeout(timer);
    for (const root of panels.keys()) root.remove();
    panels.clear();
    for (const root of deliveryPanels.keys()) root.remove();
    deliveryPanels.clear();
    pageObserver.disconnect();
    if (flow.size > 0) setFlow(new Map());
    for (const card of cards.keys()) card.removeAttribute('data-ozr-hidden');
    cards.clear();
    knownDelivery.clear();
    pendingCart.clear();
    for (const timer of cartTimers.values()) clearTimeout(timer);
    cartTimers.clear();
    dirty.clear();
    empty.remove();
    draft = focus = null;
  }

  function start() {
    if (/^\/(?:product|cart|my)(?:\/|$)/.test(location.pathname)) { stop(); return; }
    const app = document.getElementById('__ozon');
    if (app !== routeRoot) {
      stop();
      routeRoot = app;
    }
    const root = document.getElementById('layoutPage');
    if (root === null || app?.hasAttribute('data-server-rendered') === true) { stop(true); observeRoots(); return; }
    if (activeRoot !== root) {
      stop(true);
      activeRoot = root;
      structureObserver.observe(root, { childList: true, subtree: true, attributeFilter: ['data-widget', 'class', 'hidden', 'aria-hidden'] });
      scan(root, WIDGETS, observeWidget);
    }
    observeRoots();
    schedule(root);
  }

  addEventListener('resize', () => {
    if (activeRoot !== null) schedule(activeRoot);
  });
  let lastUrl = location.href;
  const navigate = () => {
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    stop();
    syncContext();
    frame = requestAnimationFrame(() => { frame = 0; start(); });
  };
  const candidate: unknown = window.navigation;
  const navigation = candidate instanceof EventTarget && typeof candidate.addEventListener === 'function' ? candidate : undefined;
  const legacyNavigation = navigation === undefined ? new MutationObserver(navigate) : undefined;
  if (navigation !== undefined) navigation.addEventListener('currententrychange', navigate);
  else addEventListener('popstate', navigate);
  const resume = () => {
    legacyNavigation?.observe(document, { childList: true, subtree: true, characterData: true, attributeFilter: ['hidden', 'aria-hidden', 'class', 'style', 'id', 'data-widget'] });
    start();
  };
  addEventListener('pageshow', resume);
  addEventListener('pagehide', () => {
    legacyNavigation?.disconnect();
    stop();
  });
  syncContext();
  resume();
})();
