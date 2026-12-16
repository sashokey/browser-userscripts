import { GRID } from './selectors.ts';
export function gridLayoutController(schedule: () => void) {
  interface PartialRow {
    used: number;
    span: number;
    tracks: string;
    height: number;
  }
  type Flow = 'viewport' | 'gap' | 'lead' | 'join' | PartialRow;
  let flow = new Map<HTMLElement, Flow>();
  const pageOrder = new WeakMap<HTMLElement, number>();
  const pageObserver = new MutationObserver(() => {
    schedule();
  });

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
        const lift = String(-role.height) + 'px',
          end = String(role.used + role.span + 1);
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
      pages.push({
        page,
        widget,
        top,
        order: pageOrder.get(page) ?? Infinity,
        separator: widget?.dataset['widget'] === 'separator',
      });
    }
    pages.sort((a, b) => {
      const byTop = a.top - b.top;
      if (byTop > 0 || byTop < 0) return byTop;
      if (a.order !== b.order) return a.order - b.order;
      return Number(b.separator) - Number(a.separator);
    });
    pages.forEach(({ page }, index) => {
      pageOrder.set(page, index);
    });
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

  function joinRows(
    next: Map<HTMLElement, Flow>,
    tail: PartialRow,
    section: HTMLElement,
    widget: HTMLElement,
    visible: NodeListOf<HTMLElement>,
    count: number,
  ) {
    next.set(section, 'viewport');
    next.set(widget, tail);
    for (let i = 0; i < (count - tail.used) / tail.span && i < visible.length; i++) {
      const card = visible[i];
      if (card !== undefined) next.set(card, i === 0 ? 'lead' : 'join');
    }
  }
  function isTileGrid(grid: Element | null | undefined): grid is Element {
    return (
      grid != null && grid.children.length > 0 && grid.querySelector(':scope > :not(.tile-root)') === null
    );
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
        if (widget?.matches(GRID) !== true || !isTileGrid(grid)) {
          tail = undefined;
          resume = false;
          continue;
        }
        const visible = grid.querySelectorAll<HTMLElement>(':scope > .tile-root:not([data-ozr-hidden])');
        const first = visible[0],
          last = visible[visible.length - 1];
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

          joinRows(next, tail, section, widget, visible, count);
        }
        used = (used + visible.length * span) % count;
        tail = used > 0 ? { used, span, tracks, height } : undefined;
      }
    }
    return next;
  }

  return (paginator?: Element | null) => {
    pageObserver.disconnect();
    if (paginator != null) setFlow(packRows(paginator));
    else if (flow.size > 0) setFlow(new Map());
  };
}
