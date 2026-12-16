import { ID, PRICE } from './selectors.ts';
import { parseBounds, parseField, type RangeKind } from './ranges.ts';
export interface Panel {
  root: HTMLElement;
  price: HTMLElement;
  range: HTMLElement;
  inputs: HTMLInputElement[];
  error: HTMLElement;
  kind: RangeKind;
}

export function validPrice(range: Element): boolean {
  return range.matches(PRICE) && range.querySelectorAll('input[type="text"]').length === 2;
}

export function createPanel(
  block: HTMLElement,
  range: HTMLElement,
  kind: RangeKind,
  serial: number,
): Panel | undefined {
  const reviews = kind === 'reviews';
  const root = block.cloneNode(false);
  if (!(root instanceof HTMLElement)) return undefined;
  root.dataset['ozr'] = '';
  root.removeAttribute('id');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', reviews ? 'Количество отзывов' : 'Оценка товара');
  const heading = block.firstElementChild?.cloneNode(true);
  if (!(heading instanceof HTMLElement)) return undefined;
  const title = [...heading.querySelectorAll('*'), heading].find((e) =>
    [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim() === 'Цена'),
  );
  if (!(title instanceof HTMLElement)) return undefined;
  title.textContent = reviews ? 'Количество отзывов' : 'Оценка';
  title.title = reviews
    ? 'По отзывам загруженных товаров. Пустое поле «До» — без ограничения.'
    : 'По оценкам загруженных товаров. При заданном диапазоне товары без оценки скрываются.';
  const copy = range.cloneNode(true);
  if (!(copy instanceof HTMLElement)) return undefined;
  copy.removeAttribute('filter-key');
  copy.removeAttribute('filterkey');
  copy.removeAttribute('type');
  copy.dataset['ozrRange'] = '';
  copy.querySelectorAll('input[type="range"]').forEach((el) => el.parentElement?.remove());
  const body = range.parentElement === block ? copy : range.parentElement?.cloneNode(false);
  if (!(body instanceof HTMLElement)) return undefined;
  if (body !== copy) body.append(copy);
  const error = document.createElement('div');
  error.dataset['ozrError'] = '';
  error.id = ID + '-error-' + String(serial);
  error.setAttribute('aria-live', 'polite');
  const inputs = [...copy.querySelectorAll('input')];
  if (inputs.length !== 2) return undefined;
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

  return { root, price: block, range, inputs, error, kind };
}

export function paint(panel: Panel) {
  panel.inputs.forEach((input, i) => {
    const field = input.closest<HTMLElement>('[data-ozr-field]');
    field?.toggleAttribute('data-ozr-focus', document.activeElement === input);
    field?.toggleAttribute('data-ozr-value', input.value.length > 0);
    const n = parseField(input.value, panel.kind, i);
    if (Number.isFinite(n)) input.setAttribute('aria-valuenow', String(n));
    else input.removeAttribute('aria-valuenow');
  });
}

export function renderValidation(panel: Panel, mode: 'edit' | 'commit') {
  const show = mode === 'commit';
  const { nums, reversed, invalid } = parseBounds(
    panel.inputs.map((input) => input.value),
    panel.kind,
  );
  panel.inputs.forEach((input, i) => {
    input.setAttribute('aria-invalid', String(show && invalid[i]));
  });
  panel.error.textContent =
    show && invalid.some(Boolean)
      ? reversed
        ? '«От» не должно быть больше «До»'
        : panel.kind === 'reviews'
          ? 'Введите целое число от 0'
          : 'Введите оценку от 0 до 5'
      : '';
  paint(panel);
  return invalid.some(Boolean) ? null : nums;
}
