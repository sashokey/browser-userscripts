import assert from "node:assert/strict";
import { test } from "node:test";
import { withFixture } from "./fixture-dom.ts";

void test("fixture serves only its local HTML and rejects unexpected transport", () =>
  withFixture(
    {
      host: "www.youtube.com",
      html: '<div id="fixture">Local markup</div><script>window.unexpected = true</script>',
    },
    async ({ window }) => {
      assert.equal(
        window.document.querySelector("#fixture")?.textContent,
        "Local markup",
      );
      assert.equal(Reflect.has(window, "unexpected"), false);
      await assert.rejects(
        window.fetch("/unexpected"),
        /Unexpected network request/,
      );
      assert.throws(
        () => new window.XMLHttpRequest(),
        /Unexpected network request/,
      );
      assert.throws(
        () => new window.WebSocket("wss://mock.invalid"),
        /Unexpected network request/,
      );
    },
  ));
