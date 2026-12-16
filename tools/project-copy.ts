import { cp, symlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { projects, root } from "./projects.ts";

export async function copyProject(target: string): Promise<void> {
  await symlink(
    join(root, "node_modules"),
    join(target, "node_modules"),
    "dir",
  );
  for (const file of [
    "package.json",
    "tsconfig.json",
    "eslint.config.ts",
    "tools",
    ...projects.map((p) => p.name),
  ]) {
    await cp(join(root, file), join(target, file), {
      recursive: true,
      filter: (path) => !["node_modules", ".build"].includes(basename(path)),
    });
  }
}
