import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { projects, root } from "./projects.ts";

for (const project of projects) {
  const files =
    project.name === "youtube-tools"
      ? ["youtube-tools.user.js", project.debug]
      : [undefined];
  for (const artifact of files) {
    const env = { ...process.env };
    if (artifact !== undefined) env["YOUTUBE_TOOLS_ARTIFACT"] = artifact;
    process.stdout.write("Testing " + (artifact ?? project.name) + "\n");
    execFileSync(
      process.execPath,
      [join(root, "tools/run-tests.ts"), "tests"],
      { cwd: join(root, project.name), env, stdio: "inherit" },
    );
  }
}
