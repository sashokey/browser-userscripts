import { finished } from "node:stream/promises";
import { globSync } from "node:fs";
import { relative } from "node:path";
import { run } from "node:test";
import { inspect } from "node:util";

const folder = process.argv[2] ?? "tests";
const files = globSync(folder + "/**/*.test.{ts,cts,mts}").sort();
if (files.length === 0) throw new Error("Missing tests in " + folder);
const pending = new Set(files);
const stream = run({ files, timeout: 90000 });
const result = { complete: false };
stream.on("test:pass", ({ file, name, details }) => {
  if (
    details.type !== "suite" &&
    file !== undefined &&
    file !== name &&
    relative(process.cwd(), file) !== name
  )
    pending.delete(relative(process.cwd(), file));
});
stream.on("test:fail", ({ name, details }) => {
  process.stderr.write(
    name + "\n" + inspect(details.error, { depth: 4 }) + "\n",
  );
});
stream.on("test:summary", ({ counts, file, success }) => {
  if (file !== undefined) return;
  process.stdout.write(folder + " " + JSON.stringify(counts) + "\n");
  result.complete =
    success &&
    counts.tests > 0 &&
    counts.passed === counts.tests &&
    counts.failed + counts.cancelled + counts.skipped + counts.todo === 0;
});
await finished(stream.resume());
if (pending.size > 0)
  throw new Error("No passing tests in " + [...pending].join(", "));
if (!result.complete) throw new Error("Incomplete test run");
