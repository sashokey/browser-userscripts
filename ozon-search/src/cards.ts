import { CARD, GRID, PRODUCT_LINK } from './selectors.ts';
import { parseField } from './ranges.ts';
interface Metrics {
  rating: number;
  reviews: number;
  key: string;
  delivery: boolean | null;
  quantity: boolean;
  grid: HTMLElement;
}

const cartDelay = 8000;
function normalizedText(element: Element | null) {
  return (element?.textContent ?? '')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function productKey(card: HTMLElement) {
  const link = card.querySelector(PRODUCT_LINK);
  if (link === null) return '';
  try {
    return (
      new URL(link.getAttribute('href') ?? '', location.href).pathname.match(
        /\/product\/(?:[^/]*-)?(\d+)\/?$/,
      )?.[1] ?? ''
    );
  } catch {
    return '';
  }
}

function deliveryLabel(card: HTMLElement) {
  let fast: boolean | null = null;
  for (const button of card.querySelectorAll('button, [role="button"]')) {
    let hidden = false;
    for (let node: Element | null = button; node !== null && node !== card; node = node.parentElement) {
      const css = getComputedStyle(node);
      if (
        (node instanceof HTMLElement && node.hidden !== false) ||
        node.getAttribute('aria-hidden') === 'true' ||
        css.display === 'none' ||
        css.visibility === 'hidden'
      ) {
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
  return [...card.querySelectorAll('button')].some((button) => {
    const parent = button.parentElement;
    return (
      parent !== null &&
      /^\d+$/.test(normalizedText(parent)) &&
      Number(normalizedText(parent)) > 0 &&
      parent.querySelectorAll('button').length === 2 &&
      parent.querySelector('svg path[d^="M13.416 6.75"]') !== null &&
      parent.querySelector('svg path[d^="M8 1.333"]') !== null
    );
  });
}

export function trackCards(schedule: (scope: ParentNode) => void) {
  const cards = new Map<HTMLElement, Metrics>();
  const cartTimers = new Map<string, number>();
  const knownDelivery = new Map<string, boolean>(),
    pendingCart = new Map<string, number>();

  function resetDelivery() {
    knownDelivery.clear();
    pendingCart.clear();
    for (const timer of cartTimers.values()) clearTimeout(timer);
    cartTimers.clear();
  }
  function captureCart(event: Event) {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLElement>('button, [role="button"]');
    const card = button?.closest<HTMLElement>(CARD);
    if (card == null || button === null || !/^за 30 мин(?:ут)?\.?$/i.test(normalizedText(button))) return;
    const key = productKey(card);
    if (key.length === 0 || deliveryLabel(card) !== true) return;
    knownDelivery.set(key, true);
    const deadline = Date.now() + cartDelay;
    pendingCart.set(key, deadline);
    clearTimeout(cartTimers.get(key));
    const expiry = window.setTimeout(() => {
      if (pendingCart.get(key) !== deadline) return;
      pendingCart.delete(key);
      cartTimers.delete(key);
      schedule(document);
    }, cartDelay);
    cartTimers.set(key, expiry);
  }

  function metrics(card: HTMLElement): Metrics | null {
    let rating = NaN,
      reviews = NaN,
      reviewFound = false;
    for (const span of card.querySelectorAll('svg + span')) {
      const icon = span.previousElementSibling;
      if (icon === null) continue;
      if (
        icon.getAttribute('style')?.includes('graphicRating') === true ||
        icon.querySelector('path[d^="M8 2a1 1 0 0 1"]') !== null
      ) {
        const n = parseField(span.textContent, 'rating', 0);
        if (n > 0) rating = n;
      } else if (
        icon.querySelector('path[d^="M8.546 3C11.93"]') !== null ||
        /отзыв/i.test(span.textContent)
      ) {
        const match = span.textContent.replace(/\s/g, '').match(/^(\d+)(?:отзыв(?:а|ов)?)?$/i);
        reviews = match !== null ? parseField(match[1] ?? '', 'reviews', 0) : NaN;
        reviewFound = true;
      }
    }
    const grid = card.closest<HTMLElement>(GRID);
    if (grid === null) return null;
    const key = productKey(card),
      delivery = deliveryLabel(card);
    if (key.length > 0 && delivery !== null) knownDelivery.set(key, delivery);
    return {
      rating,
      reviews: !reviewFound && Number.isNaN(rating) ? 0 : reviews,
      key,
      delivery,
      quantity: hasQuantity(card),
      grid,
    };
  }

  function scanCard(card: HTMLElement) {
    const next = metrics(card);
    if (next !== null) cards.set(card, next);
  }
  function hideCard({ rating, reviews, key, delivery: label, quantity }: Metrics, filter: Filter) {
    const { lo, hi, min, max, delivery, rated, reviewed } = filter;
    const fast =
      label === true ||
      (label === null &&
        knownDelivery.get(key) === true &&
        (quantity || (pendingCart.get(key) ?? 0) > Date.now()));

    return (
      (delivery && !fast) ||
      (rated && !(rating >= lo && rating <= hi)) ||
      (reviewed && !(reviews >= min && reviews <= max))
    );
  }
  function filterCards(filter: Filter) {
    const active = filter.rated || filter.reviewed || filter.delivery;
    let shown = 0,
      total = 0,
      first: HTMLElement | undefined;

    for (const [card, details] of cards) {
      if (!card.isConnected || !card.matches(CARD)) {
        card.removeAttribute('data-ozr-hidden');
        cards.delete(card);
        continue;
      }

      const hide = hideCard(details, filter);
      if (card.hasAttribute('data-ozr-hidden') !== hide) card.toggleAttribute('data-ozr-hidden', hide);
      if (active) {
        total++;
        first ||= details.grid;
        if (!hide) shown++;
      }
    }

    return { shown, total, first };
  }
  function clear() {
    for (const card of cards.keys()) card.removeAttribute('data-ozr-hidden');
    cards.clear();

    resetDelivery();
  }
  return {
    scanCard,
    captureCart,
    resetDelivery,
    filterCards,
    clear,
    has: (node: HTMLElement) => cards.has(node),
  };
}
type Filter = {
  lo: number;
  hi: number;
  min: number;
  max: number;
  rated: boolean;
  reviewed: boolean;
  delivery: boolean;
};
