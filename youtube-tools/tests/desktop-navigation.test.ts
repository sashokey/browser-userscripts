import assert from "node:assert/strict";
import { test } from "node:test";
import { appTag, hosts, withFixture, type Fixture } from "./fixture-dom.ts";

const createIcon =
  "M12 3a1 1 0 00-1 1v7H4a1 1 0 000 2h7v7a1 1 0 002 0v-7h7a1 1 0 000-2h-7V4a1 1 0 00-1-1Z";

const masthead = `<ytd-masthead><div id="buttons">
  <ytd-button-renderer id="create">
    <yt-button-shape><button aria-label="Создать"><svg><path d="${createIcon}"/></svg></button></yt-button-shape>
  </ytd-button-renderer>
  <ytd-button-renderer id="other">
    <yt-button-shape><button aria-label="Другое"><svg><path d="M1 1h2"/></svg></button></yt-button-shape>
  </ytd-button-renderer>
  <ytd-notification-topbar-button-renderer id="notifications"></ytd-notification-topbar-button-renderer>
</div></ytd-masthead>`;

function compactEntry(href: string, label: string): string {
  return `<ytd-mini-guide-entry-renderer>
    <a id="endpoint" class="yt-simple-endpoint" href="${href}" aria-label="${label}">
      <yt-icon id="icon"><svg><path d="M1 1h2"/></svg></yt-icon>
      <span class="title">${label}</span>
      <tp-yt-paper-tooltip animation-delay="0" offset="0" position="right">${label}</tp-yt-paper-tooltip>
    </a>
  </ytd-mini-guide-entry-renderer>`;
}

function guideEntry(href: string, label: string, path: string): string {
  return `<ytd-guide-entry-renderer>
    <a id="endpoint" href="${href}" title="${label}">
      <tp-yt-paper-item><yt-icon><svg><path d="${path}"/></svg></yt-icon>${label}</tp-yt-paper-item>
    </a>
  </ytd-guide-entry-renderer>`;
}

const watchLaterPath = "M2 2h3";
const historyPath = "M3 3h4";
function registerGuideIcons({ window }: Fixture) {
  window.customElements.define(
    "yt-icon",
    class extends window.HTMLElement {
      connectedCallback(): void {
        const name = this.getAttribute("icon");
        if (name !== "yt-icons:watch_later" && name !== "yt-icons:history")
          return;
        const path = name === "yt-icons:history" ? historyPath : watchLaterPath;
        this.innerHTML = `<svg viewBox="0 0 24 24"><path d="${path}"/></svg>`;
      }
    },
  );
}

const compactGuide = `<ytd-mini-guide-renderer>
  <div id="items">
    ${compactEntry("/", "Главная")}
    ${compactEntry("/shorts/", "Shorts")}
    ${compactEntry("/feed/subscriptions", "Подписки")}
    ${compactEntry("/feed/you", "Вы")}
  </div>
</ytd-mini-guide-renderer>`;
const expandedGuide = `<ytd-guide-renderer>
  ${guideEntry("/feed/subscriptions", "Подписки", "M4 4h5")}
  <ytd-guide-collapsible-section-entry-renderer>
    <div id="section-items">
      ${guideEntry("/feed/history", "История", historyPath)}
      ${guideEntry("/playlist?list=WL", "Смотреть позже", watchLaterPath)}
    </div>
  </ytd-guide-collapsible-section-entry-renderer>
</ytd-guide-renderer>`;

const compactLinks = "ytd-mini-guide-renderer a";
const originalRoutes = ["/", "/shorts/", "/feed/subscriptions", "/feed/you"];
const updatedRoutes = ["/", "/playlist?list=WL", "/feed/history", "/feed/you"];

for (const host of hosts) {
  const app = appTag(host);

  void test(`${host} only hides the desktop Create control in the masthead`, () =>
    withFixture({ host, html: `<${app}>${masthead}</${app}>` }, (fixture) => {
      assert.equal(fixture.visible("#create"), host === "m.youtube.com");
      assert.equal(fixture.visible("#other"), true);
      assert.equal(fixture.visible("#notifications"), true);
    }));
}

void test("desktop compact guide uses the labels, links, and icons from You", () =>
  withFixture(
    {
      host: "www.youtube.com",
      html: `<ytd-app>${compactGuide}${expandedGuide}</ytd-app>`,
      prepare: registerGuideIcons,
    },
    ({ document, window }) => {
      const links = Array.from(document.querySelectorAll(compactLinks));
      assert.deepEqual(
        links.map((link) => link.getAttribute("href")),
        updatedRoutes,
      );
      for (const [link, label, caption, path] of [
        [links[1], "Смотреть позже", "Смотреть\nпозже", watchLaterPath],
        [links[2], "История", "История", historyPath],
      ] as const) {
        assert.ok(link !== undefined);
        assert.equal(link.getAttribute("aria-label"), label);
        assert.equal(link.hasAttribute("title"), false);
        assert.equal(link.querySelector(".title")?.textContent, caption);
        assert.equal(link.querySelector("svg path")?.getAttribute("d"), path);

        let nativeActivation = false;
        link.parentElement?.addEventListener("click", () => {
          nativeActivation = true;
        });
        const click = new window.Event("click", {
          bubbles: true,
          cancelable: true,
        });
        assert.equal(link.dispatchEvent(click), true);
        assert.equal(nativeActivation, false);
      }

      const fullSubscriptions = document.querySelector(
        'ytd-guide-renderer a[href="/feed/subscriptions"]',
      );
      assert.equal(fullSubscriptions?.getAttribute("title"), "Подписки");
    },
  ));

void test("desktop shortcuts show native icons before the guide loads and adopt its labels", () =>
  withFixture(
    {
      host: "www.youtube.com",
      language: "ru-RU",
      html: `<ytd-app><div id="content">${compactGuide}</div><div id="guide-inner-content"></div></ytd-app>`,
      prepare: registerGuideIcons,
    },
    async (fixture) => {
      const routes = () =>
        Array.from(fixture.document.querySelectorAll(compactLinks), (link) =>
          link.getAttribute("href"),
        );
      assert.deepEqual(routes(), updatedRoutes);
      const later = fixture.element(
        'ytd-mini-guide-renderer a[href="/playlist?list=WL"]',
      );
      assert.equal(later.getAttribute("aria-label"), "Смотреть позже");
      assert.ok(
        (later.querySelector("svg path")?.getAttribute("d")?.length ?? 0) > 0,
      );
      const history = fixture.element(
        'ytd-mini-guide-renderer a[href="/feed/history"]',
      );
      const icons = [later, history].map((link) =>
        link.querySelector("yt-icon"),
      );
      assert.deepEqual(
        icons.map((icon) => icon?.getAttribute("icon")),
        ["yt-icons:watch_later", "yt-icons:history"],
      );
      for (const icon of icons)
        assert.equal(icon?.getAttribute("aria-hidden"), "true");
      assert.equal(
        later.querySelector("svg path")?.getAttribute("d"),
        watchLaterPath,
      );
      assert.equal(
        history.querySelector("svg path")?.getAttribute("d"),
        historyPath,
      );
      assert.equal(
        later.querySelector(".title")?.textContent,
        "Смотреть\nпозже",
      );

      fixture.element("#guide-inner-content").innerHTML = expandedGuide;
      await fixture.settle();
      assert.deepEqual(routes(), updatedRoutes);
      assert.equal(
        later.querySelector("svg path")?.getAttribute("d"),
        watchLaterPath,
      );
      fixture
        .element('ytd-guide-renderer a[href="/playlist?list=WL"]')
        .setAttribute("title", "Посмотреть позже");
      await fixture.settle();
      assert.equal(later.getAttribute("aria-label"), "Посмотреть позже");
      assert.equal(
        later.querySelector("tp-yt-paper-tooltip")?.textContent,
        "Посмотреть позже",
      );
      assert.equal(
        later.querySelector(".title")?.textContent,
        "Посмотреть\nпозже",
      );
      const source = fixture.element(
        'ytd-guide-renderer a[href="/feed/history"]',
      );
      source.querySelector("svg")?.remove();
      source.title = "Журнал";
      await fixture.settle();
      assert.equal(history.getAttribute("aria-label"), "Журнал");
      assert.equal(
        history.querySelector("tp-yt-paper-tooltip")?.textContent,
        "Журнал",
      );
      assert.equal(
        history.querySelector("svg path")?.getAttribute("d"),
        historyPath,
      );
      assert.equal(later.querySelector("yt-icon"), icons[0]);
      assert.equal(history.querySelector("yt-icon"), icons[1]);

      fixture.element("#content").innerHTML = compactGuide;
      fixture.navigate("/feed/history");
      await fixture.settle();
      assert.deepEqual(routes(), updatedRoutes);
    },
  ));

void test("desktop rail keeps shortcut icons and native spacing without labels", () =>
  withFixture(
    {
      host: "www.youtube.com",
      language: "ru",
      prepare: registerGuideIcons,
      html: `<style>ytd-mini-guide-entry-renderer a#endpoint { padding: 8px 0 }</style>
        <ytd-app><ytd-mini-guide-renderer rail no-labels>
          ${[
            compactEntry("/", "Главная"),
            compactEntry("/shorts/", "Shorts"),
            compactEntry("/feed/you", "Вы"),
            compactEntry("/feed/subscriptions", "Подписки"),
            compactEntry("#", "Ещё"),
          ]
            .join("")
            .replaceAll(
              "<ytd-mini-guide-entry-renderer>",
              "<ytd-mini-guide-entry-renderer rail no-labels>",
            )
            .replaceAll('class="title"', 'class="title" hidden')}
        </ytd-mini-guide-renderer></ytd-app>`,
    },
    async (fixture) => {
      const guide = fixture.element("ytd-mini-guide-renderer");
      assert.deepEqual(
        Array.from(guide.querySelectorAll("a"), (link) =>
          link.getAttribute("href"),
        ),
        [...updatedRoutes, "#"],
      );
      const home = fixture.element('ytd-mini-guide-renderer a[href="/"]');
      const padding = (link: Element) =>
        fixture.window.getComputedStyle(link).padding;
      for (const [href, label] of [
        ["/playlist?list=WL", "Смотреть позже"],
        ["/feed/history", "История"],
      ] as const) {
        const selector = `ytd-mini-guide-renderer a[href="${href}"]`;
        const link = fixture.element(selector);
        assert.equal(link.getAttribute("aria-label"), label);
        const tips = link.querySelectorAll(":scope > tp-yt-paper-tooltip");
        assert.equal(tips.length, 1);
        const tip = tips[0];
        assert.ok(tip !== undefined);
        assert.equal(tip.textContent, label);
        assert.equal(tip.getAttribute("position"), "right");
        assert.equal(tip.getAttribute("offset"), "0");
        assert.equal(tip.getAttribute("animation-delay"), "0");
        assert.equal(fixture.window.getComputedStyle(tip).width, "max-content");
        assert.equal(link.hasAttribute("title"), false);
        assert.equal(fixture.visible(selector + " svg"), true);
        assert.equal(fixture.visible(selector + " .title"), false);
        assert.equal(padding(link), padding(home));
      }
      for (const item of [guide, ...guide.querySelectorAll("[no-labels]")])
        item.removeAttribute("no-labels");
      await fixture.settle();
      assert.equal(fixture.visible('a[href="/playlist?list=WL"] .title'), true);
      assert.equal(fixture.visible('a[href="/feed/history"] .title'), true);
    },
  ));

void test("hovering History reaches its tooltip without opening the Subscriptions menu", () =>
  withFixture(
    {
      host: "www.youtube.com",
      html: `<ytd-app>${compactGuide}${expandedGuide}</ytd-app>`,
    },
    (fixture) => {
      const history = fixture.element(
        'ytd-mini-guide-renderer a[href="/feed/history"]',
      );
      const account = fixture.element(
        'ytd-mini-guide-renderer a[href="/feed/you"]',
      );
      const hovered: string[] = [];
      for (const [target, name] of [
        [history.parentElement, "Subscriptions"],
        [history, "History"],
        [account.parentElement, "You"],
      ] as const) {
        assert.ok(target !== null);
        target.addEventListener("mouseenter", () => {
          hovered.push(name);
        });
        target.dispatchEvent(new fixture.window.MouseEvent("mouseenter"));
      }
      assert.deepEqual(hovered, ["History", "You"]);
    },
  ));

void test("the compact guide keeps History before You after YouTube moves the original entries", () =>
  withFixture(
    {
      host: "www.youtube.com",
      language: "ru",
      html: `<ytd-app>${compactGuide.replaceAll("</ytd-mini-guide-entry-renderer>", '<button id="ally-menu-button">Menu</button></ytd-mini-guide-entry-renderer>')}${expandedGuide}</ytd-app>`,
    },
    async (fixture) => {
      const guide = fixture.element("ytd-mini-guide-renderer");
      const account = fixture.element(
        'ytd-mini-guide-renderer a[href="/feed/you"]',
      );
      const history = fixture.element(
        'ytd-mini-guide-renderer a[href="/feed/history"]',
      );
      const accountEntry = account.parentElement;
      const historyEntry = history.parentElement;
      assert.ok(accountEntry !== null && historyEntry !== null);
      for (const labels of [false, true]) {
        guide.toggleAttribute("no-labels", !labels);
        historyEntry.before(accountEntry);
        await fixture.settle();
        assert.deepEqual(
          Array.from(guide.querySelectorAll("a"), (link) =>
            link.getAttribute("href"),
          ),
          updatedRoutes,
        );
        assert.equal(guide.querySelector('a[href="/feed/you"]'), account);
        assert.equal(guide.querySelector('a[href="/feed/history"]'), history);
      }
      assert.equal(
        fixture.visible('a[href="/feed/history"] + #ally-menu-button'),
        false,
      );
      assert.equal(
        fixture.visible('a[href="/feed/you"] + #ally-menu-button'),
        true,
      );
    },
  ));

void test("desktop Watch later fits two lines in the standard compact button height", () =>
  withFixture(
    {
      host: "www.youtube.com",
      language: "ru-RU",
      html: `<style>
        ytd-mini-guide-entry-renderer a#endpoint { padding: 16px 0 14px }
        ytd-mini-guide-entry-renderer .title { line-height: 16px }
      </style><ytd-app>${compactGuide}</ytd-app>`,
    },
    ({ document, window }) => {
      const verticalSpace = (href: string) => {
        const link = document.querySelector(
          `ytd-mini-guide-renderer a[href="${href}"]`,
        );
        const caption = link?.querySelector(".title");
        assert.ok(
          link !== null && caption != null && caption.textContent.length > 0,
        );
        const button = window.getComputedStyle(link);
        return (
          Number.parseFloat(button.paddingTop) +
          Number.parseFloat(button.paddingBottom) +
          Number.parseFloat(window.getComputedStyle(caption).lineHeight) *
            caption.textContent.split("\n").length
        );
      };
      assert.equal(
        verticalSpace("/playlist?list=WL"),
        verticalSpace("/feed/history"),
      );
    },
  ));

void test("desktop shortcuts use the English labels before the full guide loads", () =>
  withFixture(
    { host: "www.youtube.com", html: `<ytd-app>${compactGuide}</ytd-app>` },
    ({ document }) => {
      assert.deepEqual(
        Array.from(document.querySelectorAll(compactLinks), (link) =>
          link.getAttribute("aria-label"),
        ),
        ["Главная", "Watch later", "History", "Вы"],
      );
    },
  ));

void test("desktop shortcuts survive guide reparenting without navigation", () =>
  withFixture(
    {
      host: "www.youtube.com",
      html: `<ytd-app><div>${compactGuide}</div><div id="next"></div>${expandedGuide}</ytd-app>`,
    },
    async (fixture) => {
      const next = fixture.element("#next");
      next.append(fixture.element("ytd-mini-guide-renderer"));
      await fixture.settle();
      next.innerHTML = compactGuide;
      await fixture.settle();
      assert.deepEqual(
        Array.from(next.querySelectorAll(compactLinks), (link) =>
          link.getAttribute("href"),
        ),
        updatedRoutes,
      );
    },
  ));

void test("the shortcuts leave mobile and YouTube Music navigation alone", async () => {
  for (const host of ["m.youtube.com", "music.youtube.com"] as const) {
    await withFixture(
      { host, html: `<ytd-app>${compactGuide}${expandedGuide}</ytd-app>` },
      ({ document }) => {
        assert.deepEqual(
          Array.from(document.querySelectorAll(compactLinks), (link) =>
            link.getAttribute("href"),
          ),
          originalRoutes,
        );
      },
    );
  }
});
