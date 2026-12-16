export const ID = 'ozon-rating-range';
export const PRICE = '[filter-key="currency_price"], [filterkey="currency_price"]';
export const GRID = '[data-widget="tileGridDesktop"]';
export const CARD = GRID + ' .tile-root';
export const FILTERS = '[data-widget="filtersDesktop"]';
export const SEARCH = '[data-widget="searchBarDesktop"]';
export const FRESH_FLAG = '[title="Ozon fresh"]';
export const PRODUCT_LINK = 'a[href*="/product/"]';
export const WIDGETS = [FILTERS, GRID, SEARCH].join(', ');
