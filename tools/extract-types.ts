import { projects } from "./projects.ts";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { readHeader } from "./metadata.ts";

function grants(header: string): Set<string> {
  const names = new Set<string>();
  for (const line of header.split(/\r?\n/)) {
    if (!/^\/\/\s+@grant\b/.test(line)) continue;
    const name = /^\/\/\s+@grant\s+(\w+)\s*$/.exec(line)?.[1];
    if (name === undefined) throw new Error("Invalid @grant: " + line);
    names.add(name);
  }
  if (names.size === 0) throw new Error("Missing userscript grants");
  if (names.has("none")) {
    if (names.size > 1) throw new Error("Conflicting @grant none");
    names.clear();
  }
  return names;
}

function grantStatement(declaration: ts.Declaration): ts.Statement {
  if (ts.isFunctionDeclaration(declaration)) return declaration;
  if (ts.isVariableDeclaration(declaration)) {
    const list = declaration.parent;
    if (
      ts.isVariableDeclarationList(list) &&
      list.declarations.length === 1 &&
      ts.isVariableStatement(list.parent)
    )
      return list.parent;
  }
  throw new Error("Unsupported grant declaration: " + declaration.getText());
}

function selectDeclarations(program: ts.Program, names: Set<string>) {
  const checker = program.getTypeChecker();
  const selected = new Set<ts.Statement>();
  function visit(node: ts.Node): void {
    if (ts.isIdentifier(node)) {
      const symbol = checker.getSymbolAtLocation(node);
      for (const declaration of symbol?.declarations ?? []) {
        if (program.isSourceFileDefaultLibrary(declaration.getSourceFile()))
          continue;
        if (
          ts.isTypeAliasDeclaration(declaration) ||
          ts.isInterfaceDeclaration(declaration)
        )
          selected.add(declaration);
      }
    }
    ts.forEachChild(node, visit);
  }

  for (const name of names) {
    const symbol = checker.resolveName(
      name,
      undefined,
      ts.SymbolFlags.Value,
      false,
    );
    if (
      symbol?.declarations === undefined ||
      symbol.declarations.some((declaration) =>
        program.isSourceFileDefaultLibrary(declaration.getSourceFile()),
      )
    )
      throw new Error("Unknown grant: " + name);
    for (const declaration of symbol.declarations)
      selected.add(grantStatement(declaration));
  }
  for (const statement of selected) visit(statement);
  return selected;
}

function validateDeclarations(
  program: ts.Program,
  selected: Set<ts.Statement>,
) {
  const sources = new Set(
    [...selected].map((statement) => statement.getSourceFile()),
  );
  for (const source of sources) {
    for (const diagnostic of program.getSemanticDiagnostics(source)) {
      const { start } = diagnostic;
      if (
        start !== undefined &&
        source.statements.some(
          (statement) =>
            selected.has(statement) &&
            statement.getStart() <= start &&
            start < statement.end,
        )
      )
        throw new Error(
          ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
        );
    }
  }
}

function extractTypes(names: Set<string>): string {
  if (names.size === 0) return "";
  const path = fileURLToPath(import.meta.resolve("@violentmonkey/types"));
  const program = ts.createProgram([path], {
    target: ts.ScriptTarget.ES2022,
    noResolve: true,
    types: ["user-agent-data-types"],
  });
  const source = program.getSourceFile(path);
  if (source === undefined || !source.isDeclarationFile)
    throw new Error("Missing Violentmonkey declaration file");
  const [error] = program.getSyntacticDiagnostics(source);
  if (error !== undefined)
    throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n"));

  const selected = selectDeclarations(program, names);
  validateDeclarations(program, selected);
  const printer = ts.createPrinter({
    removeComments: true,
    newLine: ts.NewLineKind.LineFeed,
  });
  return (
    program
      .getSourceFiles()
      .flatMap((file) => file.statements)
      .filter((statement) => selected.has(statement))
      .map((statement) =>
        printer.printNode(
          ts.EmitHint.Unspecified,
          statement,
          statement.getSourceFile(),
        ),
      )
      .join("\n") + "\n"
  );
}

for (const project of projects) {
  const directory = new URL("../" + project.name + "/.build/", import.meta.url);
  const output = new URL("violentmonkey.d.ts", directory);
  await mkdir(directory, { recursive: true });
  await rm(output, { force: true });
  const names = grants(await readHeader(project));
  if (names.size > 0)
    await writeFile(output, extractTypes(names), { flag: "wx" });
}
