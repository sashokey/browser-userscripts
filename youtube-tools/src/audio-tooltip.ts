function placeHint(
  button: HTMLButtonElement,
  player: HTMLElement,
  tip: HTMLElement,
) {
  const box = player.getBoundingClientRect();
  const target = button.getBoundingClientRect();
  if (box.width === 0 || box.height === 0 || target.width === 0) return;
  const progress = player
    .querySelector(".ytp-progress-bar")
    ?.getBoundingClientRect();
  const baseline =
    progress !== undefined && progress.width > 0 ? progress.top : target.top;
  const size = tip.getBoundingClientRect();
  const center = target.left + target.width / 2 - box.left;
  const left = Math.max(
    0,
    Math.min(center - size.width / 2, box.width - size.width),
  );
  const top =
    ((baseline - size.height - box.top) * player.clientHeight) / box.height - 8;
  tip.style.left = String((left * player.clientWidth) / box.width) + "px";
  tip.style.top = String(Math.max(0, top)) + "px";
}

function showHint(button: HTMLButtonElement, hide: () => void) {
  const player = button.closest<HTMLElement>("#movie_player");
  const name = button.getAttribute("aria-label");
  if (player === null || !button.isConnected || name === null || name === "")
    return;
  const wrappers = player.querySelectorAll(
    ":scope > [data-layer] > .ytp-tooltip-text-wrapper",
  );
  const wrapper = wrappers[0];
  const tip = wrapper?.parentElement;
  const label = wrapper?.querySelector(
    ".ytp-tooltip-bottom-text .ytp-tooltip-text",
  );
  if (wrappers.length !== 1 || tip == null || label == null) return;
  const original = {
    nodes: [...label.childNodes],
    classes: tip.className,
    hidden: tip.getAttribute("aria-hidden"),
    left: tip.style.left,
    top: tip.style.top,
  };
  const text = document.createTextNode(name);
  const owns = () =>
    text.parentNode === label && text.data === name && tip.contains(label);
  label.replaceChildren(text);
  tip.className = "ytp-tooltip ytp-bottom";
  tip.setAttribute("data-ytt-audio-hint", "");
  const reveal = () => {
    if (!owns() || !tip.isConnected || !button.isConnected) {
      hide();
      return;
    }
    if (tip.style.display === "none") tip.style.removeProperty("display");
    if (tip.hasAttribute("aria-hidden")) tip.removeAttribute("aria-hidden");
  };
  reveal();
  const pendingHide = new MutationObserver(reveal);
  pendingHide.observe(player, { childList: true });
  pendingHide.observe(tip, {
    attributeFilter: ["aria-hidden", "style"],
    childList: true,
    characterData: true,
    subtree: true,
  });
  const position = () => {
    if (owns()) placeHint(button, player, tip);
  };
  const resize = new ResizeObserver(position);
  resize.observe(player);
  resize.observe(button);
  const active = new AbortController();
  const { signal } = active;
  window.addEventListener("resize", position, { signal });
  window.addEventListener("pagehide", hide, { signal });
  window.addEventListener("blur", hide, { signal });
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") hide();
    },
    { capture: true, passive: true, signal },
  );
  position();
  return () => {
    pendingHide.disconnect();
    resize.disconnect();
    active.abort();
    tip.removeAttribute("data-ytt-audio-hint");
    if (!owns()) return;
    tip.style.display = "none";
    tip.className = original.classes;
    tip.style.left = original.left;
    tip.style.top = original.top;
    if (original.hidden !== null)
      tip.setAttribute("aria-hidden", original.hidden);
    label.replaceChildren(...original.nodes);
  };
}

export function audioTooltip(button: HTMLButtonElement, signal: AbortSignal) {
  let dismiss: (() => void) | undefined;
  function show() {
    dismiss ??= showHint(button, hide);
  }
  function hide() {
    dismiss?.();
    dismiss = undefined;
  }
  for (const event of ["mouseenter", "focus"])
    button.addEventListener(event, show, { signal });
  for (const event of ["mouseleave", "blur"])
    button.addEventListener(event, hide, { signal });
  signal.addEventListener("abort", hide, { once: true });
}
