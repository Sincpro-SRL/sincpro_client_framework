import assert from "node:assert/strict";
import { join } from "node:path";

import ts from "typescript";
import { test } from "vitest";

const root = process.cwd();
const doorOf = (name: string) => join(root, "src", "entrypoints", `${name}.ts`);

/** What a door gives, each thing by its public name. */
function givenBy(program: ts.Program, door: string): ReadonlyMap<ts.Symbol, string> {
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(door);
  const module = source === undefined ? undefined : checker.getSymbolAtLocation(source);
  assert.ok(module !== undefined, `${door} is a module`);
  return new Map(
    checker
      .getExportsOfModule(module)
      .map((one) => [checker.getAliasedSymbol(one), one.name] as const),
  );
}

/** The types a function names in what it takes and in what it answers. */
function namedIn(program: ts.Program, symbol: ts.Symbol): readonly ts.Symbol[] {
  const checker = program.getTypeChecker();
  const named: ts.Symbol[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isTypeReferenceNode(node)) {
      const found = checker.getSymbolAtLocation(node.typeName);
      if (found !== undefined)
        named.push(
          found.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(found) : found,
        );
    }
    ts.forEachChild(node, visit);
  };
  for (const declaration of symbol.declarations ?? []) {
    if (!ts.isFunctionDeclaration(declaration)) continue;
    for (const { type } of declaration.parameters) if (type !== undefined) visit(type);
    if (declaration.type !== undefined) visit(declaration.type);
  }
  return named;
}

test("what a hook of the short door takes and answers is named from that door", () => {
  const { config } = ts.readConfigFile(join(root, "tsconfig.json"), (path) =>
    ts.sys.readFile(path),
  );
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, root);
  const program = ts.createProgram([doorOf("react"), doorOf("screens")], options);

  const door = givenBy(program, doorOf("react"));
  const part = givenBy(program, doorOf("screens"));
  const named = [...door].flatMap(([symbol, hook]) =>
    namedIn(program, symbol).map((type) => ({ hook, type })),
  );
  assert.ok(named.length > 50, `${named.length} types were read`);

  const missing = named
    .filter(({ type }) => part.has(type) && !door.has(type))
    .map(({ hook, type }) => `${part.get(type)} of ${hook}`);
  assert.deepEqual([...new Set(missing)].sort(), []);
}, 60_000);
