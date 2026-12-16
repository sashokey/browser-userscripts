import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { projects, root } from "./projects.ts";

const configuration = JSON.stringify({
  extends: "../tsconfig.json",
  compilerOptions: { types: [] },
  include: [
    "../*.src.ts",
    "../src/**/*.ts",
    "../src/**/*.mts",
    "../src/**/*.cts",
  ],
});

export function browserProject(name: string): string {
  return join(root, name, ".build", "tsconfig.browser.json");
}

for (const { name } of projects) {
  await mkdir(join(root, name, ".build"), { recursive: true });
  await writeFile(browserProject(name), configuration);
}
