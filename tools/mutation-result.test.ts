import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertTrial } from "./mutation-result.ts";

void test("mutation evidence requires the named assertion and no unrelated failures", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "mutation-evidence-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "trial.test.ts");
  const env = { ...process.env };
  delete env["NODE_TEST_CONTEXT"];
  async function run(body: string) {
    await writeFile(
      path,
      'import {test} from "node:test"; import assert from "node:assert/strict";' +
        body,
    );
    const child = spawnSync(
      process.execPath,
      ["--test", "--test-reporter=tap", path],
      { encoding: "utf8", env, timeout: 5000 },
    );
    assert.ifError(child.error);
    return { status: child.status, output: child.stdout + child.stderr };
  }
  const fails = 'void test("observed",()=>{assert.fail("wrong outcome")});';
  const green = await run('void test("observed",()=>{assert.ok(true)});');
  assertTrial(green, ["observed"], "baseline", "wrong outcome");
  assert.throws(() => {
    assertTrial(green, ["observed"], "mutation", "wrong outcome");
  });
  const rejected = await run(fails);
  assertTrial(rejected, ["observed"], "mutation", "wrong outcome");
  assert.throws(() => {
    assertTrial(rejected, ["different"], "mutation", "wrong outcome");
  });
  for (const body of [
    'void test("observed",()=>{assert.fail("unrelated fixture failed")});',
    'void test("observed",()=>{throw new Error("unrelated")});',
    fails + 'void test("extra",()=>{assert.fail()});',
    'void test.skip("observed",()=>{assert.fail()});',
    'void test.todo("observed",()=>{assert.fail()});',
  ]) {
    const trial = await run(body);
    assert.throws(() => {
      assertTrial(trial, ["observed"], "mutation", "wrong outcome");
    });
    assert.throws(() => {
      assertTrial(trial, ["observed"], "baseline", "wrong outcome");
    });
  }
});
