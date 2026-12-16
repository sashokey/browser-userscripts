import { ID } from './selectors.ts';
export type RangeKind = 'rating' | 'reviews';
type Ranges = Record<RangeKind, [from: string, to: string]>;

export function defaultRanges(): Ranges {
  return { rating: ['', '5'], reviews: ['', ''] };
}
export function parseField(value: string, kind: RangeKind, index: number) {
  const text = value.trim().replace(',', '.');
  if (text.length === 0) return index === 0 ? 0 : kind === 'rating' ? 5 : Infinity;
  if (kind === 'reviews') {
    const digits = text.replace(/\s/g, '');
    return /^\d+$/.test(digits) && Number.isSafeInteger(+digits) ? +digits : NaN;
  }
  return /^\d(?:\.\d*)?$/.test(text) && +text <= 5 ? +text : NaN;
}

function storedRanges(value: unknown): value is [string, string] | [string, string, string, string] {
  if (!Array.isArray(value) || (value.length !== 2 && value.length !== 4)) return false;
  return value.every((part: unknown) => typeof part === 'string');
}

export function readRanges(context: string, legacy: string, initial: boolean) {
  const values = defaultRanges();
  try {
    const stored = sessionStorage.getItem(ID);
    const saved: unknown = stored === null ? null : JSON.parse(stored);
    if (
      typeof saved !== 'object' ||
      saved === null ||
      !('context' in saved) ||
      typeof saved.context !== 'string' ||
      !('values' in saved) ||
      !storedRanges(saved.values)
    )
      return values;
    const [from, to, minReviews = '', maxReviews = ''] = saved.values;
    const ranges: Ranges = { rating: [from, to], reviews: [minReviews, maxReviews] };
    const { lo: low, hi: high, min, max } = limits(ranges);
    if (!(low <= high && min <= max)) return values;
    const next = initial && (saved.context === context || saved.context === legacy) ? ranges : values;
    if (!initial || saved.context !== context) saveRanges(context, next);
    return next;
  } catch {
    return values;
  }
}
export function saveRanges(context: string | undefined, ranges: Ranges) {
  try {
    sessionStorage.setItem(ID, JSON.stringify({ context, values: [...ranges.rating, ...ranges.reviews] }));
  } catch {
    return;
  }
}
export function parseBounds(fields: readonly string[], kind: RangeKind) {
  const nums = fields.map((text, index) => parseField(text, kind, index));
  const reversed = (nums[0] ?? NaN) > (nums[1] ?? NaN);
  const invalid = nums.map((n) => Number.isNaN(n) || reversed);
  return { nums, reversed, invalid };
}

export function limits(ranges: Ranges) {
  return {
    lo: parseField(ranges.rating[0], 'rating', 0),
    hi: parseField(ranges.rating[1], 'rating', 1),
    min: parseField(ranges.reviews[0], 'reviews', 0),
    max: parseField(ranges.reviews[1], 'reviews', 1),
  };
}
