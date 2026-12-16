import assert from "node:assert/strict";
import { test } from "node:test";
import { artifacts, withDom } from "../dom.ts";
import { listing, product } from "../fixtures/listing.ts";

for (const artifact of artifacts) {
  void test(
    artifact + ": Fresh tracks delivery role changes on a reused control",
    () => {
      const row = product("card123", "4.6", "11")
        .replace("<button>", "<div id='eta'>")
        .replace("</button>", "</div>");
      return withDom(
        artifact,
        listing(row),
        "/category/supermarket-25000/",
        async (dom, code) => {
          dom.run(code);
          await dom.control("switch", "За 30 минут").setChecked(true);
          await dom.find("#card123[data-ozr-hidden]").waitFor();
          await dom.afterLayout();
          const delivery = await dom.find("#eta").element();
          for (const role of ["button", "presentation", "button"]) {
            delivery.setAttribute("role", role);
            await dom.afterLayout();
            assert.equal(
              dom.find("#card123").visible(),
              role === "button",
              "Fresh button role updates visibility",
            );
          }
        },
      );
    },
  );
}
