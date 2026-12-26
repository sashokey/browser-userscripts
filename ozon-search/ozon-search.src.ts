// ==UserScript==
// @name         Ozon - Rating and Review Filters
// @namespace    https://github.com/sashokey/browser-userscripts
// @version      20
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

import { ID, PRICE, GRID, CARD, FILTERS, SEARCH, FRESH_FLAG, WIDGETS } from './src/selectors.ts';
import { installStyle } from './src/style.ts';
import { trackCards } from './src/cards.ts';
import { gridLayoutController } from './src/layout.ts';
import { createControls } from './src/controls.ts';
(() => {
  'use strict';
  if (document.getElementById(ID + '-style') !== null) return;

  const dirty = new Set<ParentNode>([document]);
  let frame = 0;
  const observedWidgets = new Set<HTMLElement>();
  let activeRoot: HTMLElement | null = null;
  let routeRoot: HTMLElement | null = null;

  installStyle();
  const empty = document.createElement('div');
  empty.dataset['ozrEmpty'] = '';
  empty.setAttribute('role', 'status');
  empty.hidden = true;

  const cards = trackCards(schedule);
  const controls = createControls(apply, schedule);
  const layout = gridLayoutController(schedule);
  function syncContext() {
    if (navigation === undefined) lastUrl = location.href;
    if (!controls.syncContext()) return;
    cards.resetDelivery();
    dirty.add(document);
  }
  function apply() {
    const { shown, total, first } = cards.filterCards(controls.readFilter(activeRoot));
    const paginator =
      shown > 0 && shown < total ? activeRoot?.querySelector('#contentScrollPaginator') : undefined;

    layout(paginator);
    empty.hidden = shown > 0 || total === 0;
    if (!empty.hidden && first !== undefined) {
      if (empty.nextElementSibling !== first) first.before(empty);
      const text =
        'Среди загруженных товаров нет подходящих под фильтры. Измените фильтры или прокрутите ниже, чтобы загрузить ещё.';
      if (empty.textContent !== text) empty.textContent = text;
    }
  }

  function scan(scope: ParentNode, selector: string, visit: (element: HTMLElement) => void) {
    if (scope === document) {
      if (activeRoot === null) return;
      scope = activeRoot;
    }
    if (scope instanceof HTMLElement && scope.matches(selector)) visit(scope);
    for (const element of scope.querySelectorAll(selector))
      if (element instanceof HTMLElement) visit(element);
  }

  function flush() {
    frame = 0;
    syncContext();

    for (const scope of dirty) {
      if (scope !== document && (!scope.isConnected || dirty.has(document) || hasDirtyAncestor(scope)))
        continue;
      scan(scope, PRICE, controls.mount);

      scan(scope, CARD, cards.scanCard);
    }
    dirty.clear();

    controls.syncPanels(activeRoot);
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

  function onWidgetChanges(records: MutationRecord[]) {
    let removedSearchElement = false;
    for (const record of records) {
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      if (target === null || target.closest('[data-ozr], [data-ozr-empty]') !== null) continue;
      const search = target.closest<HTMLElement>(SEARCH);
      if (search !== null) {
        removedSearchElement ||= [...record.removedNodes].some(node => node instanceof Element);
        if (
          record.attributeName === 'title' ||
          [...record.addedNodes].some(
            (node) =>
              node instanceof Element &&
              (node.matches(FRESH_FLAG) || node.querySelector(FRESH_FLAG) !== null),
          )
        )
          schedule(search);
        continue;
      }
      const widget = target.closest<HTMLElement>(FILTERS);
      const card =
        target instanceof HTMLElement && cards.has(target) ? target : target.closest<HTMLElement>(CARD);
      const grid = target.closest(GRID);
      if (widget !== null) schedule(widget);
      else if (card !== null) schedule(card);
      else if (grid !== null && target !== grid && record.type === 'attributes') schedule(target);
      else for (const node of record.addedNodes) if (node instanceof HTMLElement) schedule(node);
      if (record.removedNodes.length > 0 && grid !== null) schedule();
    }
    if (removedSearchElement && frame === 0 && controls.deliveryEnded(activeRoot)) schedule();
  }

  const widgetObserver = new MutationObserver(onWidgetChanges);

  function observeWidget(widget: HTMLElement) {
    if (observedWidgets.has(widget)) return;
    observedWidgets.add(widget);
    widgetObserver.observe(widget, {
      childList: true,
      subtree: true,
      characterData: true,
      attributeFilter: [
        'disabled',
        'readonly',
        'value',
        'href',
        'role',
        'hidden',
        'aria-hidden',
        'style',
        'filter-key',
        'filterkey',
        'type',
        'title',
        'class',
      ],
    });
  }

  function observeAdded(node: Node) {
    if (!(node instanceof HTMLElement) || node.matches('[data-ozr], [data-ozr-empty]')) return;
    if (node.matches(WIDGETS) || node.querySelector(WIDGETS) !== null) {
      scan(node, WIDGETS, observeWidget);
      schedule(node);
    } else if (node.matches(PRICE) || node.querySelector(PRICE) !== null) schedule(node);
  }
  const structureObserver = new MutationObserver((records) => {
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

      for (const node of record.addedNodes) observeAdded(node);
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
    if (
      document.getElementById('__ozon') !== routeRoot ||
      document.getElementById('layoutPage') !== activeRoot
    )
      start();
    else observeRoots();
  });

  function observeRoots(): void {
    rootObserver.disconnect();
    const anchor = activeRoot ?? routeRoot;
    if (activeRoot !== null) rootObserver.observe(activeRoot, { attributeFilter: ['id'] });
    else if (anchor?.hasAttribute('data-server-rendered') === true)
      rootObserver.observe(anchor, { attributeFilter: ['data-server-rendered'] });
    else rootObserver.observe(anchor ?? document, { childList: true, subtree: true, attributeFilter: ['id'] });
    for (let parent = anchor?.parentNode; parent != null; parent = parent.parentNode)
      rootObserver.observe(parent, { childList: true });
  }

  function resetListing() {
    structureObserver.disconnect();
    widgetObserver.disconnect();
    observedWidgets.clear();
    activeRoot?.removeEventListener('click', cards.captureCart, true);
    activeRoot = null;
    if (frame !== 0) cancelAnimationFrame(frame);
    frame = 0;

    controls.clear();
    layout();
    cards.clear();
    dirty.clear();
    empty.remove();
  }
  function stop() {
    rootObserver.disconnect();
    routeRoot = null;
    resetListing();
  }
  function start() {
    if (/^\/(?:product|cart|my)(?:\/|$)/.test(location.pathname)) {
      stop();
      return;
    }
    const app = document.getElementById('__ozon');
    if (app !== routeRoot) {
      stop();
      routeRoot = app;
    }
    const root = document.getElementById('layoutPage');
    if (root === null || app?.hasAttribute('data-server-rendered') === true) {
      resetListing();
      observeRoots();
      return;
    }
    if (activeRoot !== root) {
      resetListing();
      activeRoot = root;
      root.addEventListener('click', cards.captureCart, true);
      structureObserver.observe(root, {
        childList: true,
        subtree: true,
        attributeFilter: ['data-widget', 'class', 'hidden', 'aria-hidden'],
      });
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
    frame = requestAnimationFrame(() => {
      frame = 0;
      start();
    });
  };
  const candidate: unknown = window.navigation;
  const navigation =
    candidate instanceof EventTarget && typeof candidate.addEventListener === 'function'
      ? candidate
      : undefined;
  const legacyNavigation = navigation === undefined ? new MutationObserver(navigate) : undefined;
  if (navigation !== undefined) navigation.addEventListener('currententrychange', navigate);
  else addEventListener('popstate', navigate);
  const resume = () => {
    legacyNavigation?.observe(document, {
      childList: true,
      subtree: true,
      characterData: true,
      attributeFilter: ['hidden', 'aria-hidden', 'class', 'style', 'id', 'data-widget'],
    });
    start();
  };
  addEventListener('pageshow', (event) => {
    if (event.persisted) resume();
  });
  addEventListener('pagehide', () => {
    legacyNavigation?.disconnect();
    stop();
  });
  syncContext();
  resume();
})();
