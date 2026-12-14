export function fillHomeGrid(): void {
  const grid = 'ytd-browse[page-subtype="home"] ytd-rich-grid-renderer > #contents:not([hidden])';
  GM_addStyle(`
    ${grid} {
      display: grid !important;
      grid-template-columns: repeat(var(--ytd-rich-grid-items-per-row), minmax(0, 1fr));
      grid-auto-flow: row dense;
    }
    ${grid} > ytd-rich-item-renderer {
      width: auto !important;
      min-width: 0;
    }
    ${grid} > :not(ytd-rich-item-renderer) {
      grid-column: 1 / -1;
    }
  `);
}
