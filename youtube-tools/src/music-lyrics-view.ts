import { activeLyricIndex } from "./music-lyrics-data.ts";
import type { TimedLyric } from "./music-lyrics-data.ts";

export const activeLyricsPanel = "data-youtube-tools-synced-lyrics";
export const pendingLyricsPanel = "data-youtube-tools-lyrics-pending";
export const plainLyricsPanel = "data-youtube-tools-plain-lyrics";
const plainLyricsViewport = "data-youtube-tools-plain-lyrics-viewport";
const shelfSelector =
  "ytmusic-description-shelf-renderer[is-track-lyrics-page]";
const viewportClass = "youtube-tools-lyrics-viewport";
const listClass = "youtube-tools-lyrics-lines";
const sourceClass = "youtube-tools-lyrics-source";
const instrumentalClass = "youtube-tools-lyrics-instrumental";
const progressProperty = "--youtube-tools-lyrics-progress";
const scrollRemainder = "--youtube-tools-lyrics-scroll-remainder";
const plainLeading = "--youtube-tools-lyrics-plain-leading";
const anchor = 0.42;
const followDelay = 2000;
const plainFollowDelay = 4000;
const minimumInstrumentalGap = 3000;
const transitionDuration = 360;
const cueTransitionDuration = 340;
const cueContinuityLimit = 120;

export function styleLyrics(): void {
  GM_addStyle(`
    ytmusic-tab-renderer[${activeLyricsPanel}] { position:relative; overflow:hidden!important }
    ytmusic-tab-renderer[${activeLyricsPanel}] > ytmusic-section-list-renderer,
    ytmusic-tab-renderer[${activeLyricsPanel}] ytmusic-message-renderer { display:none!important }
    [${activeLyricsPanel}] ${shelfSelector} { position:absolute; inset:auto 0 0; pointer-events:none }
    [${activeLyricsPanel}] ${shelfSelector} :is(.description,#description-button,.footer) { display:none!important }
    [${pendingLyricsPanel}] { position:relative }
    [${pendingLyricsPanel}] ${shelfSelector} { visibility:hidden!important }
    [${pendingLyricsPanel}]::before {
      content:""; display:block; position:absolute; inset:24px auto auto 50%;
      width:24px; height:24px; margin-inline-start:-12px; border:2px solid #666;
      border-top-color:#fff; border-radius:50%; animation:youtube-tools-lyrics-loading .8s linear infinite
    }
    @keyframes youtube-tools-lyrics-loading { to { transform:rotate(360deg) } }
    .${viewportClass} { position:absolute; inset:0; overflow:hidden auto; overscroll-behavior-y:contain; overflow-anchor:none; scroll-behavior:auto; scrollbar-width:none }
    .${viewportClass}::-webkit-scrollbar { display:none }
    ytmusic-tab-renderer[${plainLyricsPanel}], [${plainLyricsViewport}] {
      overflow-anchor:none; scroll-behavior:auto; scrollbar-width:none
    }
    ytmusic-tab-renderer[${plainLyricsPanel}]::before { content:""; display:block; block-size:var(${plainLeading},0px) }
    ytmusic-tab-renderer[${plainLyricsPanel}]::-webkit-scrollbar, [${plainLyricsViewport}]::-webkit-scrollbar { display:none }
    [${plainLyricsPanel}] ${shelfSelector} { translate:0 var(${scrollRemainder},0px) }
    @media (prefers-reduced-motion:no-preference) {
      [${plainLyricsPanel}] ${shelfSelector} { will-change:translate }
    }
    .${listClass}, [${plainLyricsPanel}] ${shelfSelector} .description {
      color:#fff; font-size:clamp(23px,3.5vw,32px); font-weight:700; line-height:1.18
    }
    .${listClass} {
      position:relative; display:grid; gap:clamp(12px,2vh,24px);
      padding-inline:clamp(16px,3vw,36px)
    }
    .${listClass} > button {
      background:none; border:0; padding:0; font:inherit; color:#737373; text-align:start;
      min-width:0; white-space:pre-line; overflow-wrap:anywhere; cursor:pointer;
      scale:.97; transform-origin:left center;
      transition:color 240ms ease-out,scale 240ms ease-in-out
    }
    .${listClass} > button:dir(rtl) { transform-origin:right center }
    .${listClass} > [aria-current=true] { color:#fff; scale:1 }
    .${listClass} > button:focus-visible { outline:2px solid currentColor; outline-offset:4px }
    .${instrumentalClass} { justify-self:start; direction:ltr; font-variant-numeric:tabular-nums }
    .${instrumentalClass}[hidden] { display:none }
    @media (prefers-reduced-motion:no-preference) and (forced-colors:none) {
      @supports (background-clip:text) {
        .${instrumentalClass} {
          color:#737373;
          background-image:linear-gradient(90deg,#fff var(${progressProperty},0%),currentColor var(${progressProperty},0%));
          background-clip:text; -webkit-text-fill-color:transparent
        }
      }
    }
    .${sourceClass} { color:var(--ytmusic-color-light-secondary,#aaa); padding:0 clamp(16px,3vw,36px) 12px; font-size:14px }
    @media (hover:hover) {
      .${listClass} > button:not([aria-current=true]):hover { color:#b9b9b9 }
    }
    @media (prefers-reduced-motion: reduce) {
      .${listClass} > button { transition:none }
      [${pendingLyricsPanel}]::before { animation:none }
    }
  `);
}

function followScroll(
  initialViewport: HTMLElement,
  destination: () => number | undefined,
  delay: number,
  reducedMotion: MediaQueryList,
  signal: AbortSignal,
  {
    onManualScroll,
    onPosition,
  }: {
    onManualScroll?: () => void;
    onPosition?: (remainder: number) => void;
  } = {},
) {
  let viewport = initialViewport;
  let resumeTimer: number | undefined;
  let frame: number | undefined;
  let position = viewport.scrollTop;
  const manualInputEvents = ["wheel", "touchmove"];

  function cancelMotion(): void {
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    frame = undefined;
  }

  function scrollTo(top: number): void {
    viewport.scrollTop =
      onPosition !== undefined && !reducedMotion.matches
        ? Math.floor(top)
        : top;
    position = viewport.scrollTop;
    onPosition?.(reducedMotion.matches ? 0 : position - top);
  }

  function follow(
    animate: boolean,
    startStagger?: (distance: number) => void,
  ): void {
    if (
      resumeTimer !== undefined ||
      (!animate && frame !== undefined && !reducedMotion.matches)
    )
      return;
    const top = destination();
    if (top === undefined) return;
    cancelMotion();
    const from = viewport.scrollTop;
    const distance = top - from;
    if (!animate || reducedMotion.matches || Math.abs(distance) < 1) {
      if (from !== top) scrollTo(top);
      else onPosition?.(0);
      return;
    }
    const stagger =
      startStagger !== undefined &&
      distance > 0 &&
      distance <= viewport.clientHeight;
    if (stagger) startStagger(distance);
    const duration = stagger ? cueTransitionDuration : transitionDuration;
    let started: number | undefined;
    function step(now: number): void {
      started ??= now;
      const progress = Math.min(1, (now - started) / duration);
      const eased = progress * progress * (3 - 2 * progress);
      const target = destination() ?? from;
      scrollTo(from + (target - from) * eased);
      frame = progress < 1 ? window.requestAnimationFrame(step) : undefined;
    }
    frame = window.requestAnimationFrame(step);
  }

  function resume(): void {
    window.clearTimeout(resumeTimer);
    resumeTimer = undefined;
    follow(true);
  }

  function pause(): void {
    cancelMotion();
    onManualScroll?.();
    window.clearTimeout(resumeTimer);
    resumeTimer = window.setTimeout(resume, delay);
  }

  function handleScroll(): void {
    if (position === viewport.scrollTop) return;
    position = viewport.scrollTop;
    pause();
  }

  function listen(): void {
    for (const event of manualInputEvents)
      viewport.addEventListener(event, pause, { passive: true, signal });
    viewport.addEventListener("scroll", handleScroll, {
      passive: true,
      signal,
    });
  }

  function setViewport(next: HTMLElement): void {
    if (next === viewport) return;
    cancelMotion();
    for (const event of manualInputEvents)
      viewport.removeEventListener(event, pause);
    viewport.removeEventListener("scroll", handleScroll);
    viewport = next;
    position = viewport.scrollTop;
    listen();
  }

  listen();
  signal.addEventListener(
    "abort",
    () => {
      cancelMotion();
      window.clearTimeout(resumeTimer);
    },
    { once: true },
  );
  return { follow, resume, setViewport };
}

function watchPosition(
  video: HTMLVideoElement,
  update: () => void,
  animate: () => boolean,
  signal: AbortSignal,
): void {
  let frame: number | undefined;
  function cancel(): void {
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    frame = undefined;
  }
  function refresh(): void {
    update();
    if (video.paused || video.ended || video.readyState < 2 || !animate())
      cancel();
    else frame ??= window.requestAnimationFrame(tick);
  }
  function tick(): void {
    frame = undefined;
    refresh();
  }
  for (const event of [
    "timeupdate",
    "seeking",
    "seeked",
    "playing",
    "waiting",
    "pause",
    "ended",
    "durationchange",
  ])
    video.addEventListener(event, refresh, { signal });
  signal.addEventListener("abort", cancel, { once: true });
  refresh();
}

function nativeDescriptions(panel: HTMLElement) {
  return [...panel.querySelectorAll(`${shelfSelector} .description`)];
}

export function nativeLyricsState(
  panel: HTMLElement,
  observer: MutationObserver,
) {
  panel.removeAttribute(pendingLyricsPanel);
  const descriptions = nativeDescriptions(panel);
  if (descriptions.length === 0)
    return panel.querySelector("ytmusic-message-renderer") === null
      ? "pending"
      : "missing";
  for (const element of descriptions)
    observer.observe(element, {
      subtree: true,
      characterData: true,
      attributeFilter: ["style", "class"],
    });
  const readable = descriptions.some(
    (element) =>
      element.textContent.trim() !== "" &&
      element.getClientRects().length > 0 &&
      getComputedStyle(element).visibility === "visible",
  );
  return readable ? "ready" : "missing";
}

export function followPlainLyrics(
  panel: HTMLElement,
  video: HTMLVideoElement,
  signal: AbortSignal,
): () => void {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const pageScroller =
    panel.parentElement?.closest("#side-panel")?.parentElement;
  let viewport = panel;
  const clearRemainder = () => {
    panel.style.removeProperty(scrollRemainder);
  };
  const following = followScroll(
    panel,
    () => {
      const { currentTime, duration } = video;
      if (
        !Number.isFinite(duration) ||
        duration <= 0 ||
        !Number.isFinite(currentTime)
      )
        return;
      const range = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
      return range * Math.min(1, Math.max(0, currentTime / duration));
    },
    plainFollowDelay,
    reducedMotion,
    signal,
    {
      onManualScroll: clearRemainder,
      onPosition: (offset) => {
        const value = `${String(offset)}px`;
        if (offset === 0) clearRemainder();
        else if (panel.style.getPropertyValue(scrollRemainder) !== value)
          panel.style.setProperty(scrollRemainder, value);
      },
    },
  );
  const update = () => {
    following.follow(false);
  };
  function updateLayout(): void {
    const next =
      pageScroller != null &&
      getComputedStyle(pageScroller).overflowY === "auto"
        ? pageScroller
        : panel;
    if (next !== viewport) {
      viewport.removeAttribute(plainLyricsViewport);
      viewport = next;
      if (viewport !== panel) viewport.setAttribute(plainLyricsViewport, "");
      clearRemainder();
      following.setViewport(viewport);
    }
    const text = nativeDescriptions(panel).find(
      (element) => element.getClientRects().length > 0,
    );
    if (text !== undefined && viewport.clientHeight > 0) {
      const offset = (name: string) => {
        const value = parseFloat(panel.style.getPropertyValue(name));
        return Number.isNaN(value) ? 0 : value;
      };
      const preceding = offset(plainLeading);
      const remainder = offset(scrollRemainder);
      const lineHeight = parseFloat(getComputedStyle(text).lineHeight);
      const naturalCenter =
        text.getBoundingClientRect().top -
        viewport.getBoundingClientRect().top -
        viewport.clientTop +
        viewport.scrollTop -
        preceding -
        remainder +
        lineHeight / 2;
      const leading = Math.max(
        0,
        Math.round(viewport.clientHeight * anchor - naturalCenter),
      );
      if (Number.isFinite(leading) && preceding !== leading)
        panel.style.setProperty(plainLeading, `${String(leading)}px`);
    }
    update();
  }
  const observer = new ResizeObserver(updateLayout);
  observer.observe(panel);
  if (pageScroller != null) observer.observe(pageScroller);
  signal.addEventListener(
    "abort",
    () => {
      clearRemainder();
      viewport.removeAttribute(plainLyricsViewport);
      panel.style.removeProperty(plainLeading);
      observer.disconnect();
    },
    { once: true },
  );
  updateLayout();
  watchPosition(video, update, () => !reducedMotion.matches, signal);
  return updateLayout;
}

function updateInstrumentalProgress(
  counter: HTMLElement,
  time: number,
  start: number,
  end: number,
): void {
  const progress = `${String(Math.round(((time - start) / (end - start)) * 1000) / 10)}%`;
  if (counter.style.getPropertyValue(progressProperty) !== progress)
    counter.style.setProperty(progressProperty, progress);
}

export function renderLyrics(
  panel: HTMLElement,
  video: HTMLVideoElement,
  lyrics: readonly TimedLyric[],
  signal: AbortSignal,
): HTMLElement {
  const viewport = document.createElement("div");
  viewport.className = viewportClass;
  viewport.tabIndex = 0;
  const list = document.createElement("div");
  list.className = listClass;
  const gaps = new Map<
    number,
    { start: number; end: number; counter: HTMLElement }
  >();
  let precedingEnd = 0;
  const rows = lyrics.map(({ text, start, end }, index) => {
    if (start - precedingEnd >= minimumInstrumentalGap) {
      const counter = document.createElement("div");
      counter.className = instrumentalClass;
      counter.hidden = true;
      gaps.set(index, { start: precedingEnd, end: start, counter });
      list.append(counter);
    }
    precedingEnd = Math.max(precedingEnd, end);
    const row = document.createElement("button");
    row.type = "button";
    row.textContent = text;
    list.append(row);
    return row;
  });
  viewport.append(list);
  const footer = document.createElement("div");
  footer.className = sourceClass;
  function updateSource(): void {
    const source = panel
      .querySelector(`${shelfSelector} .footer`)
      ?.textContent.trim();
    if (source === undefined || source === "") {
      footer.remove();
      return;
    }
    if (footer.textContent !== source) footer.textContent = source;
    if (footer.parentElement !== viewport) viewport.append(footer);
  }
  updateSource();
  const sourceObserver = new MutationObserver(updateSource);
  sourceObserver.observe(panel, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["is-track-lyrics-page"],
  });
  panel.append(viewport);
  panel.scrollTop = 0;
  panel.setAttribute(activeLyricsPanel, "");

  let active: HTMLButtonElement | undefined;
  let currentCounter: HTMLElement | undefined;
  let focus: HTMLElement | undefined;
  let previousTime: number | undefined;
  const rowMotions = new Map<HTMLButtonElement, Animation>();

  function cancelStagger(): void {
    for (const animation of rowMotions.values()) animation.cancel();
    rowMotions.clear();
  }

  function staggerRows(index: number, distance: number): void {
    const offsets = new Map<
      HTMLButtonElement,
      { start: string; peak: number }
    >();
    for (const [row, animation] of rowMotions) {
      if (animation.playState !== "running") continue;
      const start = getComputedStyle(row).translate;
      if (start !== "none") offsets.set(row, { start, peak: 0 });
    }
    cancelStagger();
    const bottom = viewport.scrollTop + distance + viewport.clientHeight;
    const step = Math.min(distance * 0.1, 5);
    for (let next = index + 1; next < rows.length; next += 1) {
      const row = rows[next];
      if (row === undefined || row.offsetTop >= bottom) break;
      offsets.set(row, {
        start: offsets.get(row)?.start ?? "0px 0px",
        peak: step * Math.min(next - index, 4),
      });
    }
    for (const [row, { start, peak }] of offsets) {
      const animation = row.animate(
        [
          { translate: start, offset: 0, easing: "ease-in-out" },
          {
            translate: `0px ${String(peak)}px`,
            offset: 0.45,
            easing: "ease-in-out",
          },
          { translate: "0px 0px", offset: 1 },
        ],
        { duration: cueTransitionDuration },
      );
      rowMotions.set(row, animation);
    }
  }

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const following = followScroll(
    viewport,
    () =>
      focus === undefined
        ? undefined
        : Math.max(
            0,
            focus.offsetTop +
              focus.offsetHeight / 2 -
              viewport.clientHeight * anchor,
          ),
    followDelay,
    reducedMotion,
    signal,
    { onManualScroll: cancelStagger },
  );

  function updateCounter(index: number, time: number) {
    const gap = gaps.get(index);
    const inGap =
      gap !== undefined && time >= gap.start && time < gap.end
        ? gap
        : undefined;
    const counter = inGap?.counter;
    if (currentCounter !== counter) {
      if (currentCounter !== undefined) currentCounter.hidden = true;
      if (counter !== undefined) counter.hidden = false;
      currentCounter = counter;
    }
    if (inGap !== undefined) {
      const remaining = Math.ceil((inGap.end - time) / 1000);
      const minutes = Math.floor(remaining / 60);
      const seconds = String(remaining % 60).padStart(2, "0");
      const text = `♪ ${String(minutes)}:${seconds}`;
      if (inGap.counter.textContent !== text) inGap.counter.textContent = text;
      if (!reducedMotion.matches)
        updateInstrumentalProgress(inGap.counter, time, inGap.start, inGap.end);
    }

    return counter;
  }
  function canStagger(
    nextActive: HTMLButtonElement | undefined,
    elapsed: number,
  ) {
    return (
      active !== undefined &&
      nextActive !== undefined &&
      active !== nextActive &&
      focus === active &&
      !video.paused &&
      !video.seeking &&
      elapsed > 0 &&
      elapsed <= cueContinuityLimit
    );
  }
  function update(animate: boolean, force = false): void {
    const time = video.currentTime * 1000;
    const index = activeLyricIndex(lyrics, time);
    const line = lyrics[index];
    const row = rows[index];
    if (line === undefined || row === undefined || !Number.isFinite(time))
      return;
    const elapsed = time - (previousTime ?? time);
    previousTime = time;
    if (video.seeking || elapsed < 0 || elapsed > cueContinuityLimit)
      cancelStagger();

    const counter = updateCounter(time < line.start ? index : index + 1, time);
    const nextActive =
      counter === undefined && time >= line.start ? row : undefined;
    const continuousTransition = canStagger(nextActive, elapsed);
    if (nextActive !== active) {
      active?.removeAttribute("aria-current");
      nextActive?.setAttribute("aria-current", "true");
      active = nextActive;
    }
    const nextFocus = counter ?? row;
    if (nextFocus !== focus || force) {
      focus = nextFocus;
      if (viewport.clientHeight > 0)
        following.follow(
          animate,
          continuousTransition
            ? (distance) => {
                staggerRows(index, distance);
              }
            : undefined,
        );
    }
  }

  function resize(): void {
    const leading = gaps.get(0)?.counter;
    const first =
      leading !== undefined && leading.hidden === false ? leading : rows[0];
    const last = rows.at(-1);
    const height = viewport.clientHeight;
    if (first === undefined || last === undefined || height === 0) return;
    list.style.paddingBlockStart = `${String(Math.max(0, height * anchor - first.offsetHeight / 2))}px`;
    list.style.paddingBlockEnd = `${String(Math.max(0, height * (1 - anchor) - last.offsetHeight / 2))}px`;
    update(false, true);
  }

  const observer = new ResizeObserver(resize);
  observer.observe(viewport);
  observer.observe(list);
  signal.addEventListener(
    "abort",
    () => {
      observer.disconnect();
      sourceObserver.disconnect();
      cancelStagger();
    },
    { once: true },
  );
  reducedMotion.addEventListener(
    "change",
    () => {
      if (reducedMotion.matches) {
        cancelStagger();
        update(false, true);
      }
    },
    { signal },
  );
  function lyricFor(target: EventTarget | null): TimedLyric | undefined {
    if (!(target instanceof HTMLButtonElement)) return;
    return lyrics[rows.indexOf(target)];
  }
  function seek(lyric: TimedLyric): void {
    cancelStagger();
    previousTime = undefined;
    video.currentTime = lyric.start / 1000;
    update(true);
    following.resume();
  }
  list.addEventListener(
    "click",
    (event) => {
      const lyric = lyricFor(event.target);
      if (lyric !== undefined) seek(lyric);
    },
    { signal },
  );
  function activateWithKey(event: KeyboardEvent): void {
    if (
      (event.key !== " " && event.key !== "Enter") ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    const lyric = lyricFor(event.target);
    if (lyric === undefined) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === "keydown" && !event.repeat) seek(lyric);
  }
  for (const event of ["keydown", "keyup"] as const)
    window.addEventListener(event, activateWithKey, { capture: true, signal });
  resize();
  watchPosition(
    video,
    () => {
      update(true);
    },
    () => !reducedMotion.matches,
    signal,
  );
  return viewport;
}
