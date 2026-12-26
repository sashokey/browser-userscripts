import { FILTERS, FRESH_FLAG, ID, PRICE, SEARCH } from './selectors.ts';
import { limits, type RangeKind, defaultRanges, readRanges, saveRanges, parseField } from './ranges.ts';
import { paint, renderValidation, validPrice, createPanel, type Panel } from './panels.ts';
function savedDelivery() {
  try {
    return sessionStorage.getItem(ID + '-fresh-only') === 'true';
  } catch {
    return false;
  }
}
function saveDelivery(value: boolean) {
  try {
    sessionStorage.setItem(ID + '-fresh-only', String(value));
  } catch {
    return;
  }
}
function isFresh(listing: HTMLElement) {
  const url = new URL(location.href);
  if (/^\/(?:product|cart|my)(?:\/|$)/.test(url.pathname)) return false;
  return (
    url.searchParams.get('miniapp') === 'supermarket' ||
    url.pathname === '/category/supermarket-25000/' ||
    listing.querySelector(':scope ' + SEARCH + ' ' + FRESH_FLAG) !== null
  );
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

function currentPanel(panel: Panel) {
  return panel.root.isConnected && panel.price.isConnected &&
    panel.price.contains(panel.range) && validPrice(panel.range);
}

function canRestoreFocus(panels: ReadonlyMap<HTMLElement, Panel>) {
  const active = document.activeElement;
  if (active === null || active === document.body) return true;
  const root = active.closest<HTMLElement>('[data-ozr]');
  const owner = root === null ? undefined : panels.get(root);
  return owner !== undefined && !currentPanel(owner);
}

function selectionOf(input: HTMLInputElement) {
  const { selectionStart, selectionEnd, selectionDirection } = input;
  return { selectionStart, selectionEnd, selectionDirection };
}

function restoreSelection(input: HTMLInputElement, selection: ReturnType<typeof selectionOf>) {
  input.setSelectionRange(selection.selectionStart, selection.selectionEnd, selection.selectionDirection ?? undefined);
}

interface PanelFocus {
  kind: RangeKind;
  index: number;
  selection: ReturnType<typeof selectionOf>;
}

export function createControls(apply: () => void, schedule: (node: ParentNode) => void) {
  const deliveryPanels = new Map<HTMLElement, { anchor: HTMLElement; input: HTMLInputElement }>();

  const panels = new Map<HTMLElement, Panel>();
  let values = defaultRanges();
  let context: string | undefined;
  let draft: { kind: RangeKind; values: string[]; due?: number } | null = null;
  let focus: PanelFocus | null = null;
  const hydratedPrices = new WeakSet<Element>();

  let timer: number | undefined,
    serial = 0;
  let freshOnly = savedDelivery();
  function priceReady(widget: HTMLElement, range: Element) {
    if (hydratedPrices.has(range)) return true;
    if (widget.style.minHeight.length === 0 && range.querySelector('input[type="text"][value]') !== null)
      return false;
    hydratedPrices.add(range);
    return true;
  }

  function mountDelivery(listing: HTMLElement | null) {
    const anchors = new Map<HTMLElement, boolean>();
    if (listing !== null && isFresh(listing)) {
      for (const widget of listing.querySelectorAll<HTMLElement>(FILTERS)) {
        const range = widget.querySelector(PRICE);
        if (range !== null && validPrice(range) && !priceReady(widget, range)) continue;
        const panel = [...panels.values()].find(
          (p) => p.kind === 'reviews' && p.root.isConnected && widget.contains(p.root),
        );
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
        if (focused instanceof HTMLInputElement && root.contains(focused))
          focused.focus({ preventScroll: true });
      }
    }
    for (const [anchor, prepend] of anchors) {
      if ([...deliveryPanels.values()].some((p) => p.anchor === anchor)) continue;
      const root = document.createElement('div');
      root.dataset['ozr'] = '';
      root.dataset['ozrDelivery'] = '';
      const input = appendSwitch(
        root,
        'За 30 минут',
        freshOnly,
        'Показывать только товары с меткой «За 30 минут». Итоговые доставки определяет Ozon в корзине.',
      );
      input.addEventListener('change', () => {
        freshOnly = input.checked;
        saveDelivery(freshOnly);
        for (const panel of deliveryPanels.values()) panel.input.checked = freshOnly;
        schedule(document);
      });
      deliveryPanels.set(root, { anchor, input });
      if (prepend) anchor.prepend(root);
      else anchor.after(root);
    }
  }

  function syncContext() {
    const url = new URL(location.href);
    const text = url.searchParams.get('text') ?? '';
    const miniapp = url.searchParams.get('miniapp') ?? '';
    const legacy = url.pathname + '?' + text + '&' + miniapp;
    const next = url.pathname + '?' + new URLSearchParams({ text, miniapp }).toString();
    if (context === next) return false;
    const initial = context === undefined;
    context = next;
    draft = focus = null;

    values = readRanges(context, legacy, initial);
    clearTimeout(timer);
    for (const panel of panels.values()) restore(panel);

    return true;
  }
  function restore(panel: Panel) {
    panel.inputs.forEach((input, i) => {
      input.value = values[panel.kind][i] ?? '';
    });
    renderValidation(panel, 'edit');
  }

  function scheduleDraft(panel: Panel) {
    const pending = draft;
    if (pending?.kind !== panel.kind || pending.due === undefined) return;
    clearTimeout(timer);
    timer = window.setTimeout(
      () => {
        if (draft === pending) commit(panel, 'edit');
      },
      Math.max(0, pending.due - Date.now()),
    );
  }

  function commit(panel: Panel, mode: 'edit' | 'commit') {
    const normalize = mode === 'commit';
    if (
      panels.get(panel.root) !== panel ||
      !panel.root.isConnected ||
      !panel.price.contains(panel.range) ||
      !validPrice(panel.range)
    )
      return;
    if (panel.inputs.some((input) => input.disabled || input.readOnly)) return;
    const nums = renderValidation(panel, mode);
    if (nums === null) return;
    const normalized = nums.map((n, i) => {
      const text = panel.inputs[i]?.value.trim() ?? '';
      if (text.length === 0 && !(panel.kind === 'rating' && i === 1)) return '';
      const decimal = String(n);
      return decimal.includes('e') ? text.replace(',', '.') : decimal;
    });
    values[panel.kind] = [normalized[0] ?? '', normalized[1] ?? ''];
    if (draft?.kind === panel.kind) {
      if (normalize) draft = null;
      else delete draft.due;
    }
    saveRanges(context, values);
    for (const other of panels.values()) {
      if (
        other.kind === panel.kind &&
        (normalize || (other !== panel && !other.root.contains(document.activeElement)))
      )
        restore(other);
    }
    apply();
  }

  function onEvent(event: Event) {
    if (event.type === 'focusin') focus = null;
    if (!(event.target instanceof Element)) return;
    const root = event.target.closest<HTMLElement>('[data-ozr]');
    const panel = root !== null ? panels.get(root) : undefined;
    if (panel === undefined) return;
    const input = event.target.closest('input');
    if (input === null) {
      if (event.type === 'click')
        event.target
          .closest('[data-ozr-field]')
          ?.querySelector<HTMLInputElement>('input:not(:disabled)')
          ?.focus();
      return;
    }
    if (event.type !== 'focusin' && (input.disabled || input.readOnly)) return;
    if (event.type === 'focusin' || event.type === 'input')
      focus = { kind: panel.kind, index: panel.inputs.indexOf(input), selection: input };
    if (event.type === 'focusin') paint(panel);
    if (event.type === 'input') {
      draft = { kind: panel.kind, values: panel.inputs.map((input) => input.value) };
      clearTimeout(timer);
      if (!(event instanceof InputEvent && event.isComposing) && renderValidation(panel, 'edit') !== null) {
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
        commit(panel, 'commit');
      });
    }

    if (event instanceof KeyboardEvent && event.type === 'keydown') handleKey(event, input, panel);
  }
  function handleKey(event: KeyboardEvent, input: HTMLInputElement, panel: Panel) {
    if (event.key === 'Escape') {
      event.preventDefault();
      clearTimeout(timer);
      draft = null;
      restore(panel);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      clearTimeout(timer);
      commit(panel, 'commit');
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const n = parseField(input.value, panel.kind, panel.inputs.indexOf(input));
      if (Number.isFinite(n)) {
        const reviews = panel.kind === 'reviews';
        const scale = reviews ? 1 : 10;
        input.value = String(
          Math.max(
            0,
            Math.min(
              reviews ? Number.MAX_SAFE_INTEGER : 50,
              Math.round(n * scale) + (event.key === 'ArrowUp' ? 1 : -1),
            ),
          ) / scale,
        );
        clearTimeout(timer);
        commit(panel, 'commit');
      }
    }
  }
  function mount(range: HTMLElement) {
    if (range.closest('[data-ozr]') !== null || !validPrice(range)) return;
    const filters = range.closest<HTMLElement>(FILTERS);
    if (filters !== null && !priceReady(filters, range)) return;
    let block = range.parentElement;
    const widget = range.closest('[data-widget]');
    while (
      block !== null &&
      block !== widget &&
      !/^Цена(?:\s|$)/.test(block.firstElementChild?.textContent.trim() ?? '')
    )
      block = block.parentElement;
    if (block === null || block === widget) return;
    let anchor = block;
    for (const kind of ['rating', 'reviews'] as const) anchor = mountPanel(range, block, anchor, kind);
  }

  function mountPanel(
    range: HTMLElement,
    block: HTMLElement,
    anchor: HTMLElement,
    kind: RangeKind,
  ): HTMLElement {
    let panel = [...panels.values()].find(
      (p) => p.price === block && p.range === range && p.kind === kind && p.root.isConnected,
    );
    if (panel === undefined) {
      panel = createPanel(block, range, kind, ++serial);
      if (panel === undefined) return anchor;
      const { root, inputs } = panel;
      panels.set(root, panel);
      restore(panel);
      if (draft?.kind === kind) {
        inputs.forEach((input, i) => {
          input.value = draft?.values[i] ?? '';
        });
        renderValidation(panel, 'edit');
      }
      const saved = focus;
      anchor.after(root);
      if (saved?.kind === kind && focus === saved && canRestoreFocus(panels)) {
        const input = inputs[saved.index];
        if (input !== undefined) {
          restoreSelection(input, saved.selection);
          input.focus({ preventScroll: true });
        }
      }
      scheduleDraft(panel);
    } else if (panel.root.previousElementSibling !== anchor) {
      const focused = panel.inputs.find((input) => input === document.activeElement);
      const selection = focused === undefined ? undefined : selectionOf(focused);
      anchor.after(panel.root);
      if (focused !== undefined && selection !== undefined) {
        focused.focus({ preventScroll: true });
        restoreSelection(focused, selection);
      }
    }
    [...range.querySelectorAll<HTMLInputElement>('input[type="text"]')].forEach((input, i) => {
      const own = panel.inputs[i];
      if (own !== undefined) {
        own.disabled = input.disabled;
        own.readOnly = input.readOnly;
      }
    });
    paint(panel);
    return panel.root;
  }

  function deliveryEnded(listing: HTMLElement | null) {
    return deliveryPanels.size > 0 && listing !== null && !isFresh(listing);
  }
  function readFilter(listing: HTMLElement | null) {
    const { lo, hi, min, max } = limits(values);
    const rated = panels.size > 0 && (lo > 0 || hi < 5);
    const reviewed = panels.size > 0 && (min > 0 || max < Infinity);
    const delivery = freshOnly && deliveryPanels.size > 0 && listing !== null && isFresh(listing);

    return { lo, hi, min, max, rated, reviewed, delivery };
  }
  function syncPanels(listing: HTMLElement | null) {
    for (const [root, panel] of panels) {
      if (!currentPanel(panel)) {
        root.remove();
        panels.delete(root);
      }
    }

    if (focus?.selection instanceof HTMLInputElement && !focus.selection.isConnected)
      focus.selection = selectionOf(focus.selection);
    mountDelivery(listing);
  }
  function clear() {
    clearTimeout(timer);
    for (const root of panels.keys()) root.remove();
    panels.clear();
    for (const root of deliveryPanels.keys()) root.remove();
    deliveryPanels.clear();

    draft = focus = null;
  }
  for (const name of ['input', 'focusin', 'focusout', 'keydown', 'click'])
    document.addEventListener(name, onEvent);

  return { mount, syncPanels, readFilter, deliveryEnded, clear, syncContext };
}
