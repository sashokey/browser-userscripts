const cast = "ytmusic-nav-bar #right-content > ytmusic-cast-button";

export function yearSelector(change: (year: number) => void) {
  const current = new Date().getFullYear();
  let control: HTMLSelectElement | undefined;

  GM_addStyle(`
    select[data-ytt-year] {
      flex: none;
      margin-inline-end: 8px;
      padding: 6px 8px;
      border: none;
      border-radius: 16px;
      background: rgba(255,255,255,.1);
      color: inherit;
      color-scheme: dark;
      font: 500 14px Roboto, sans-serif;
      cursor: pointer;
    }
    select[data-ytt-year]:hover { background: rgba(255,255,255,.2) }
    select[data-ytt-year]:focus-visible { outline: 2px solid currentColor }
  `);

  function create(): HTMLSelectElement {
    const select = document.createElement("select");
    select.setAttribute("data-ytt-year", "");
    select.title = document.documentElement.lang.startsWith("ru")
      ? "Год релиза до выбранного включительно"
      : "Release year up to and including";
    select.setAttribute("aria-label", select.title);
    for (let offset = 0; offset < 5; offset++) {
      const option = document.createElement("option");
      option.textContent = String(current - offset);
      select.append(option);
    }
    select.addEventListener("change", () => {
      const year = Number(select.value);
      if (
        select.isConnected &&
        Number.isInteger(year) &&
        year <= current &&
        year > current - 5
      )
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
