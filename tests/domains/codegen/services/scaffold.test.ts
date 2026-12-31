import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import type { Metamodel } from "@sincpro/client-framework/codegen";
import { scaffoldFilesOf } from "@sincpro/client-framework/codegen";
import ts from "typescript";
import { test } from "vitest";

import contract from "../../../support/forge-contract/project.contract.json";

const project = contract as unknown as Metamodel;

test("a bounded context's skeleton is the backend's layout, named after the contract", () => {
  const files = scaffoldFilesOf(project);
  assert.deepEqual(Object.keys(files).sort(), [
    "entrypoints/index.ts",
    "infrastructure/dependencies.ts",
    "infrastructure/framework.ts",
    "services/client.ts",
    "services/index.ts",
  ]);
  assert.ok(
    files["infrastructure/dependencies.ts"]?.includes(
      "export interface ProjectDependencies {",
    ),
  );
  assert.ok(
    files["infrastructure/dependencies.ts"]?.includes(
      'boundedContext.addDependency("client", clientOf(operations));',
    ),
  );
  const framework = files["infrastructure/framework.ts"] ?? "";
  assert.ok(
    framework.includes(
      "export const { Feature, ApplicationService, AnsweredByServer } = servicesWith<ProjectDependencies>();",
    ),
  );
  assert.ok(
    framework.includes(
      'export const projectBoundedContext = configProjectBoundedContext("project", operations);',
    ),
  );
  assert.ok(
    framework.includes(
      'import { operations } from "../../common/infrastructure/operations";',
    ),
  );
  assert.ok(
    scaffoldFilesOf(project, { operations: "@/app/operations" })[
      "infrastructure/framework.ts"
    ]?.includes('import { operations } from "@/app/operations";'),
  );
  // Its operations are use cases from the first day, and its client asks through them.
  const client = files["services/client.ts"] ?? "";
  assert.ok(
    client.includes("projectBoundedContext.extend(AnsweredByServer.of(operations));"),
  );
  assert.ok(client.includes('import "./index";'), "its own services are loaded with it");
  assert.ok(
    client.includes(
      "export const projectClient = clientOf(boundedContextOperations(projectBoundedContext));",
    ),
  );
  // The door only exports: the bounded context and its Commands — no import for its effect.
  assert.equal(
    files["entrypoints/index.ts"]
      ?.split("\n")
      .filter((line) => line !== "" && !line.startsWith("//"))
      .join("\n"),
    [
      'export { projectBoundedContext } from "../infrastructure/framework";',
      'export * from "../services";',
      'export { projectClient } from "../services/client";',
    ].join("\n"),
  );
});

test("the constant says it is a bounded context, whatever the alias: never a bare word or an abbreviation", () => {
  const named = (alias: string) =>
    scaffoldFilesOf({ ...project, alias })["infrastructure/framework.ts"] ?? "";
  assert.ok(named("import").includes("export const importBoundedContext ="));
  assert.ok(named("operations").includes("export const operationsBoundedContext ="));
  assert.ok(named("sales-orders").includes("export const salesOrdersBoundedContext ="));
  const files = Object.values(scaffoldFilesOf(project)).join("\n");
  assert.ok(!/\b(bc|ctx)\b/.test(files));
});

// It runs the compiler: on a loaded machine, more than the five seconds a test is given.
test("the skeleton compiles as it is written, beside what the generator writes", () => {
  const root = mkdtempSync(join(tmpdir(), "scaffold-"));
  // The application's own packages: what the generated files import (`@sincpro/criteria`).
  symlinkSync(resolve("node_modules"), join(root, "node_modules"));
  const own = join(root, "domains", "project");
  // What `generate` writes, in its layers: `domain/generated/`, `adapters/generated/`.
  cpSync(resolve("tests/support/forge-contract/project"), own, { recursive: true });
  for (const [name, source] of Object.entries(scaffoldFilesOf(project))) {
    mkdirSync(join(own, name, ".."), { recursive: true });
    writeFileSync(join(own, name), source);
  }
  // A service the application writes: it uses `this.client` and declares no dependency.
  mkdirSync(join(own, "services", "project"), { recursive: true });
  writeFileSync(
    join(own, "services", "project", "count.feature.ts"),
    [
      'import { Command } from "@sincpro/client-framework";',
      'import { Feature, projectBoundedContext } from "../../infrastructure/framework";',
      "export class CommandCount extends Command<number> {}",
      "export class Count extends Feature<CommandCount, number> {",
      "  execute(): number {",
      '    return typeof this.client === "object" ? 1 : 0;',
      "  }",
      "}",
      "projectBoundedContext.feature(CommandCount, Count);",
      "",
    ].join("\n"),
  );
  writeFileSync(
    join(own, "services", "index.ts"),
    'export { CommandCount } from "./project/count.feature";\n',
  );
  mkdirSync(join(root, "domains", "common", "infrastructure"), { recursive: true });
  writeFileSync(
    join(root, "domains", "common", "infrastructure", "operations.ts"),
    'import { memoryTransport, restOperations } from "@sincpro/client-framework";\nexport const operations = restOperations(memoryTransport({}));\n',
  );
  const program = ts.createProgram([join(own, "entrypoints", "index.ts")], {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    skipLibCheck: true,
    noUnusedLocals: true,
    baseUrl: resolve("."),
    paths: {
      "@sincpro/client-framework": ["./src/entrypoints/index.ts"],
      "@sincpro/client-framework/core": ["./src/entrypoints/core.ts"],
      "@sincpro/client-framework/*": ["./src/*"],
    },
    typeRoots: [resolve("node_modules/@types")],
    types: [],
  });
  const problems = ts
    .getPreEmitDiagnostics(program)
    .filter((one) => one.file?.fileName.startsWith(root))
    .map((one) => ts.flattenDiagnosticMessageText(one.messageText, "\n"));
  assert.deepEqual(problems, []);
}, 60_000);
