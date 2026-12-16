import assert from "node:assert/strict";

export function assertTrial(
  { status, output }: { status: number | null; output: string },
  expected: readonly string[],
  kind: "baseline" | "mutation",
  reason: string,
): void {
  const mutation = kind === "mutation";
  assert.ok(expected.length > 0);
  assert.equal(status, mutation ? 1 : 0, output);
  const names = [...output.matchAll(/^(not ok|ok) \d+ - (.+)$/gm)].map(
    ([, result, name]) => {
      assert.equal(result, mutation ? "not ok" : "ok", output);
      return name;
    },
  );
  assert.deepEqual(names, [...expected], output);
  const assertions = output.match(/^ {2}code: 'ERR_ASSERTION'$/gm) ?? [];
  assert.equal(assertions.length, mutation ? expected.length : 0, output);
  if (mutation) {
    const failures = output.split(/^not ok \d+ - /m).slice(1);
    for (const failure of failures) {
      const firstLine = failure.match(
        /^ {2}error: (?:\|-?\n {4}([^\n]+)|'([^'\n]+)')/m,
      );
      assert.equal(firstLine?.[1] ?? firstLine?.[2], reason, output);
    }
  }
  const summary: Record<string, number> = {};
  for (const [, key, value] of output.matchAll(/^# (\w+) (\d+)$/gm)) {
    if (key !== undefined) summary[key] = Number(value);
  }
  assert.partialDeepStrictEqual(
    summary,
    {
      tests: expected.length,
      pass: mutation ? 0 : expected.length,
      fail: mutation ? expected.length : 0,
      cancelled: 0,
      skipped: 0,
      todo: 0,
    },
    output,
  );
}
