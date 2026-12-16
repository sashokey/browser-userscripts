import { browserProject } from "./browser-project.ts";
import "./extract-types.ts";
import { execFileSync } from "node:child_process";
import { projects, root } from "./projects.ts";

function check(compiler: string, config: string) {
  execFileSync(
    process.execPath,
    ["node_modules/" + compiler + "/bin/tsc", "--noEmit", "-p", config],
    { cwd: root, stdio: "inherit" },
  );
}
for (const project of [".", ...projects.map((p) => p.name)]) {
  check("typescript7", project + "/tsconfig.json");
  check("typescript", project + "/tsconfig.json");
  if (project !== ".") check("typescript7", browserProject(project));
}
