import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { Script } from "node:vm";
import { build, formatMessages } from "esbuild";
import { minify } from "terser";
import ts from "typescript";
import { readHeader, validateHeader } from "./metadata.ts";
import { projects, root, type Project } from "./projects.ts";

async function bundle(project: Project) {
  const entry = project.name + ".src.ts";
  const header = await readHeader(project);
  validateHeader(project, header);
  const base = join(root, project.name);
  const result = await build({
    absWorkingDir: base,
    entryPoints: [entry],
    metafile: true,
    bundle: true,
    write: false,
    format: "iife",
    target: "es2022",
    legalComments: "none",
    logLevel: "silent",
  });
  if (result.warnings.length > 0) {
    const warnings = await formatMessages(result.warnings, { kind: "warning" });
    throw new Error("esbuild warnings:\n" + warnings.join("\n"));
  }
  for (const path of Object.keys(result.metafile.inputs)) {
    if (path !== entry && !/^src\/.*\.[cm]?ts$/.test(path))
      throw new Error("Unchecked input " + path);
  }
  const code = result.outputFiles[0]?.text;
  assert.ok(code !== undefined && code.trim() !== "", "Missing bundle");
  return { project, header, code };
}

async function outputs({
  project,
  header,
  code,
}: Awaited<ReturnType<typeof bundle>>) {
  const result = await minify(code, {
    compress: { passes: 10 },
    mangle: true,
    format: { comments: false },
  });
  const file = ts.createSourceFile(
    project.name + ".js",
    code,
    ts.ScriptTarget.ES2022,
  );
  const readable = ts
    .createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed })
    .printFile(file);
  return [
    [project.name + ".user.js", result.code],
    [project.debug, readable],
  ].map(([name, body]) => {
    assert.ok(
      name !== undefined && body !== undefined && body.trim() !== "",
      "Missing executable code",
    );
    const content = header + body.trimEnd() + "\n";
    new Script(content, { filename: name });
    return {
      path: join(root, project.name, name),
      content,
      release: name.endsWith(".user.js"),
    };
  });
}

assert.equal(relative(root, process.cwd()), "", "Run from repository root");
await import("./check-settings.ts");
const bundles = await Promise.all(projects.map(bundle));
await import("./typecheck.ts");
execFileSync(
  process.execPath,
  [
    "node_modules/eslint/bin/eslint.js",
    "**/*.{ts,mts,cts}",
    "--max-warnings",
    "0",
  ],
  { stdio: "inherit" },
);
const files = (await Promise.all(bundles.map(outputs))).flat();
const verify = process.argv.includes("--check");
for (const { path, content, release } of files) {
  if (verify && release) {
    if ((await readFile(path, "utf8")) !== content)
      throw new Error("Regenerate " + path + " with npm run build");
  } else {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }
}
