import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = new URL("../", import.meta.url);

test("normalizes pasted domains and URLs, ignores blank lines, and deduplicates", async () => {
  const { parseDomains } = await import(new URL("settings.js", source));
  assert.deepEqual(
    parseDomains("\n [*.]EXAMPLE.COM \r\nhttps://example.com/path\n*.site.test\nhttps://пример.рф\nlocalhost\n"),
    ["example.com", "site.test", "xn--e1afmkfd.xn--p1ai", "localhost"],
  );
});

test("rejects malformed or unsupported entries without returning a partial list", async () => {
  const { parseDomains } = await import(new URL("settings.js", source));
  assert.throws(() => parseDomains("example.com\ninvalid host"), /line 2/);
  assert.throws(() => parseDomains("file:///local"), /line 1/);
  assert.throws(() => parseDomains("https://user@example.com"), /line 1/);
});

test("startup clears only cookies and uses the configured profile's domains", async () => {
  const startup = [];
  const removals = [];
  let stored = {};
  globalThis.chrome = {
    runtime: { onStartup: { addListener: (listener) => startup.push(listener) } },
    storage: { local: { get: async () => stored } },
    browsingData: { removeCookies: async (options) => removals.push(options) },
  };

  await import(new URL("background.js", source));
  assert.equal(startup.length, 1);
  assert.deepEqual(removals, []);
  await startup[0]();
  stored = { settings: { domains: ["example.com"], enabled: false } };
  await startup[0]();
  stored = { settings: { domains: [], enabled: true } };
  await startup[0]();
  stored = { settings: { domains: ["example.com", "invalid host"], enabled: true } };
  await startup[0]();
  assert.deepEqual(removals, []);

  stored = { settings: { domains: ["site.test", "storage.googleapis.com"], enabled: true } };
  await startup[0]();
  assert.deepEqual(removals, [{ excludeOrigins: ["https://site.test", "https://storage.googleapis.com"] }]);
});

test("v2 manifest exposes the editor and uses a strictly numeric internal version", () => {
  const manifest = JSON.parse(readFileSync(new URL("manifest.json", source), "utf8"));
  assert.equal(manifest.version, "2.0.0");
  assert.equal(manifest.version_name, "v2");
  assert.equal(manifest.action.default_popup, "options.html");
  assert.deepEqual(manifest.permissions, ["browsingData", "storage"]);
  assert.equal(manifest.host_permissions, undefined);
});
