import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";
import { build, formatMessages } from "esbuild";
import { minify } from "terser";
import ts from "typescript";

const entry = new URL("../youtube-tools.src.ts", import.meta.url);
const source = await readFile(entry, "utf8");
const header = source.match(
  /^\/\/ ==UserScript==\r?\n[\s\S]*?\/\/ ==\/UserScript==\r?\n/,
)?.[0];
if (header === undefined || header === "")
  throw new Error("A complete userscript metadata block is required");
const result = await build({
  entryPoints: [fileURLToPath(entry)],
  bundle: true,
  format: "iife",
  write: false,
  target: "es2022",
  legalComments: "none",
  logLevel: "silent",
});
if (result.warnings.length > 0) {
  const messages = await formatMessages(result.warnings, { kind: "warning" });
  throw new Error("esbuild warnings:\n" + messages.join("\n"));
}
const bundle = result.outputFiles[0]?.text;
if (bundle === undefined || bundle === "")
  throw new Error("The build produced no userscript");
const release = await minify(bundle, {
  compress: { passes: 10 },
  mangle: true,
  format: { comments: false },
});
const script = ts.createSourceFile(
  "youtube-tools.js",
  bundle,
  ts.ScriptTarget.ES2022,
);
const readable = ts
  .createPrinter({
    removeComments: true,
    newLine: ts.NewLineKind.LineFeed,
  })
  .printFile(script);
for (const [file, output] of [
  ["youtube-tools.user.js", release.code],
  ["youtube-tools.debug.js", readable],
] as const) {
  if (output === undefined || output.trim() === "")
    throw new Error(`The build produced no output for ${file}`);
  const contents = header + output.trimEnd() + "\n";
  new Script(contents, { filename: file });
  const path = new URL(`../${file}`, import.meta.url);
  if (process.argv.includes("--check") && file === "youtube-tools.user.js") {
    if ((await readFile(path, "utf8")) !== contents)
      throw new Error("Regenerate youtube-tools.user.js with npm run build");
  } else {
    await writeFile(path, contents);
  }
}
