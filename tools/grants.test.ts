import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const project = new URL("../", import.meta.url);

async function grantFixture(t: TestContext) {
  const cwd = await mkdtemp(join(tmpdir(), "youtube-grants-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const modules = join(cwd, "node_modules");
  const dependency = join(modules, "@violentmonkey/types");
  await mkdir(dependency, { recursive: true });
  for (const name of ["typescript", "typescript7"])
    await symlink(
      fileURLToPath(new URL("node_modules/" + name, project)),
      join(modules, name),
      "dir",
    );
  for (const name of ["tools", "package.json"])
    await cp(new URL(name, project), join(cwd, name), { recursive: true });
  for (const site of ["ozon-search", "youtube-tools"])
    await mkdir(join(cwd, site));
  await writeFile(
    join(cwd, "ozon-search/ozon-search.src.ts"),
    "// ==UserScript==\n// @grant none\n// ==/UserScript==\n",
  );
  await writeFile(
    join(dependency, "package.json"),
    JSON.stringify({ main: "index.d.ts", types: "index.d.ts" }),
  );
  await writeFile(
    join(cwd, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { strict: true, types: [], skipLibCheck: false },
      include: ["youtube-tools/*.ts", "youtube-tools/.build/*.ts"],
    }),
  );
  const env = { ...process.env };
  delete env["NODE_TEST_CONTEXT"];
  return async (header: string, code: string, declarations: string) => {
    await writeFile(join(dependency, "index.d.ts"), declarations);
    await writeFile(
      join(cwd, "youtube-tools/youtube-tools.src.ts"),
      header + "\n" + code,
    );
    const options = { cwd, env, encoding: "utf8", timeout: 60000 } as const;
    const extract = spawnSync(
      process.execPath,
      ["tools/extract-types.ts"],
      options,
    );
    assert.ifError(extract.error);
    if (extract.status !== 0)
      return {
        status: extract.status,
        output: extract.stdout + extract.stderr,
      };
    const result = spawnSync(
      process.execPath,
      ["node_modules/typescript7/bin/tsc", "--noEmit"],
      {
        cwd,
        env,
        encoding: "utf8",
        timeout: 60000,
      },
    );
    assert.ifError(result.error);
    return { status: result.status, output: result.stdout + result.stderr };
  };
}

const header = "// ==UserScript==\n// @grant GM_probe\n// ==/UserScript==";
const api = `
  declare function GM_probe(key: number): Box<string>;
  declare function GM_probe(key: string): Box<number>;
  interface Box<T> { entry: Entry<T> }
  type Entry<T> = { value: T }
  declare const GM_other: number;
  declare const GM_unused: BrowserOnly;
`;

void test("typecheck follows overloads, nested types and updated package signatures", async (t) => {
  const check = await grantFixture(t);
  const code =
    'const text: string = GM_probe(1).entry.value; const count: number = GM_probe("k").entry.value;';
  const original = await check(header, code, api);
  assert.equal(original.status, 0, original.output);
  const update = await check(
    header,
    code,
    api.replace("Box<string>", "Box<boolean>"),
  );
  assert.equal(update.status, 1, update.output);
  assert.match(
    update.output,
    /TS2322: Type 'boolean' is not assignable to type 'string'/,
  );
});

void test("typecheck drops a removed grant and ignores grants after the header", async (t) => {
  const check = await grantFixture(t);
  const both = header.replace("GM_probe", "GM_probe\n// @grant GM_other");
  const original = await check(both, "void GM_other;", api);
  assert.equal(original.status, 0, original.output);
  const changed = await check(
    header,
    "// @grant GM_other\nvoid GM_other;",
    api,
  );
  assert.notEqual(changed.status, 0, changed.output);
  assert.match(changed.output, /Cannot find name 'GM_other'/);
});

void test("typecheck rejects incomplete metadata and damaged dependencies", async (t) => {
  const check = await grantFixture(t);
  const missing = await check("// ==UserScript==", "", api);
  assert.notEqual(missing.status, 0, missing.output);
  assert.match(missing.output, /complete userscript metadata/);
  const broken = await check(header, "", "declare const GM_probe: ;");
  assert.notEqual(broken.status, 0, broken.output);
  assert.match(broken.output, /Type expected/);
  const unresolved = await check(header, "", "declare const GM_probe: Absent;");
  assert.notEqual(unresolved.status, 0, unresolved.output);
  assert.match(unresolved.output, /Cannot find name 'Absent'/);
});

for (const [name, definition, diagnostic] of [
  [
    "granted variable",
    "declare const GM_probe: string; declare const GM_probe: number;",
    /Cannot redeclare.*GM_probe/,
  ],
  ["helper", api + "type Entry<T> = T;", /Duplicate identifier 'Entry'/],
] as const) {
  void test(
    "typecheck rejects conflicting declarations for a " + name,
    async (t) => {
      const check = await grantFixture(t);
      const result = await check(header, "", definition);
      assert.notEqual(result.status, 0, result.output);
      assert.match(result.output, diagnostic);
    },
  );
}

void test("typecheck clears declarations when all grants are removed", async (t) => {
  const check = await grantFixture(t);
  const initial = await check(header, "void GM_probe;", api);
  assert.equal(initial.status, 0, initial.output);
  const removed = await check(
    header.replace("GM_probe", "none"),
    "void GM_probe;",
    api,
  );
  assert.notEqual(removed.status, 0, removed.output);
  assert.match(removed.output, /Cannot find name 'GM_probe'/);
});
