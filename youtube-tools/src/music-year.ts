const cast = "ytmusic-nav-bar #right-content > ytmusic-cast-button";
const storageKey = "musicReleaseYear";
const yearCount = 5;
const current = new Date().getFullYear();

function supportedYear(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value <= current &&
    value > current - yearCount
  );
}

export function savedYear(): number {
  try {
    const stored = GM_getValue<unknown>(storageKey, current);
    return supportedYear(stored) ? stored : current;
  } catch {
    return current;
  }
}

function saveYear(year: number): void {
  try {
    GM_setValue(storageKey, year);
  } catch {
    return;
  }
}

export function yearSelector(
  initialYear: number,
  change: (year: number) => void,
) {
  let control: HTMLSelectElement | undefined;

  GM_addStyle(`
    select[data-ytt-year] {
      appearance: none;
      flex: none;
      margin-inline-end: 8px;
      padding-block: 6px;
      padding-inline-start: 12px;
      padding-inline-end: 32px;
      border: none;
      border-radius: 16px;
      background-color: rgba(255,255,255,.1);
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3 5.5 8 10.5 13 5.5' fill='none' stroke='white' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
      background-position: right 10px center;
      background-size: 16px 16px;
      background-repeat: no-repeat;
      color: inherit;
      color-scheme: dark;
      font: 500 14px/20px Roboto, sans-serif;
      font-variant-numeric: tabular-nums;
      cursor: pointer;
    }
    select[data-ytt-year]:dir(rtl) { background-position: left 10px center }
    select[data-ytt-year]:hover { background-color: rgba(255,255,255,.2) }
    select[data-ytt-year]:focus-visible { outline: 2px solid currentColor }
    @media (forced-colors: active) {
      select[data-ytt-year] {
        appearance: auto;
        background-image: none;
        padding-inline-end: 12px;
      }
    }
  `);

  function create(): HTMLSelectElement {
    const select = document.createElement("select");
    select.setAttribute("data-ytt-year", "");
    select.title = document.documentElement.lang.startsWith("ru")
      ? "Год релиза до выбранного включительно"
      : "Release year up to and including";
    select.setAttribute("aria-label", select.title);
    for (let offset = 0; offset < yearCount; offset++) {
      const option = document.createElement("option");
      option.textContent = String(current - offset);
      select.append(option);
    }
    select.value = String(initialYear);
    select.addEventListener("change", () => {
      const year = Number(select.value);
      if (!select.isConnected || !supportedYear(year)) return;
      saveYear(year);
      change(year);
    });
    return select;
  }

  return (app: Element | null) => {
    const targets = app?.querySelectorAll(cast);
    const button = targets?.length === 1 ? targets[0] : undefined;
    if (button === undefined) {
      control?.remove();
      return;
    }
    control ??= create();
    if (button.previousElementSibling !== control) button.before(control);
  };
}
