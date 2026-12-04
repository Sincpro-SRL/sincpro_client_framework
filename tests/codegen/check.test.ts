import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import {
  CheckError,
  checkImports,
  placeOf,
  placeViolationOf,
  violationOf,
} from "@sincpro/client-framework/codegen";
import { test } from "vitest";

/** An application's tree, written to a folder of its own, with `@/` as its alias for `src/`. */
function application(
  files: Readonly<Record<string, string>>,
  configs?: Readonly<Record<string, unknown>>,
): string {
  const root = mkdtempSync(join(tmpdir(), "check-"));
  symlinkSync(resolve("node_modules"), join(root, "node_modules"));
  for (const [name, config] of Object.entries(configs ?? {}))
    writeFileSync(join(root, name), JSON.stringify(config));
  if (configs === undefined)
    writeFileSync(
      join(root, "tsconfig.json"),
      JSON.stringify({
        // A comment-free config, as `tsc --init` would not write — read by TypeScript either way.
        compilerOptions: {
          baseUrl: ".",
          paths: { "@/*": ["./src/*"] },
          moduleResolution: "bundler",
          module: "esnext",
          jsx: "react-jsx",
        },
        include: ["src"],
      }),
    );
  for (const [name, source] of Object.entries(files)) {
    mkdirSync(dirname(join(root, "src", name)), { recursive: true });
    writeFileSync(join(root, "src", name), source);
  }
  return root;
}

test("a file's place is its bounded context and its layer", () => {
  assert.deepEqual(placeOf("domains/sales/services/close.ts"), {
    kind: "context",
    context: "sales",
    layer: "services",
    index: false,
    door: null,
  });
  assert.deepEqual(placeOf("domains/sales/index.ts"), {
    kind: "context",
    context: "sales",
    layer: null,
    index: true,
    door: "index",
  });
  // A file in a context's root is one of its doors: the one a face of the application enters by.
  assert.deepEqual(placeOf("domains/sales/admin.ts"), {
    kind: "context",
    context: "sales",
    layer: null,
    index: false,
    door: "admin",
  });
  assert.deepEqual(placeOf("entrypoints/app.tsx"), { kind: "entrypoint", face: null });
  assert.deepEqual(placeOf("src/entrypoints/admin/menu.ts"), {
    kind: "entrypoint",
    face: "admin",
  });
  assert.deepEqual(placeOf("main.tsx"), { kind: "other" });
});

test("a face enters a bounded context by its index or by its own door — never another face's", () => {
  const admin = placeOf("entrypoints/admin/menu.ts");
  const site = placeOf("entrypoints/sitio/inicio.tsx");
  // Its own door: what the face needs of the context, and nothing of the other faces.
  assert.equal(
    violationOf(admin, "@/domains/sales/admin", placeOf("domains/sales/admin.ts")),
    undefined,
  );
  assert.equal(
    violationOf(site, "@/domains/sales/sitio", placeOf("domains/sales/sitio.ts")),
    undefined,
  );
  assert.equal(
    violationOf(site, "@/domains/sales", placeOf("domains/sales/index.ts")),
    undefined,
  );
  // Another face's door would bring that face's screens into this face's bundle.
  assert.match(
    violationOf(site, "@/domains/sales/admin", placeOf("domains/sales/admin.ts")) ?? "",
    /another face's door/,
  );
  // An entrypoint of no face (`entrypoints/app.tsx`) composes the faces: every door.
  assert.equal(
    violationOf(
      placeOf("entrypoints/app.tsx"),
      "@/domains/sales/admin",
      placeOf("domains/sales/admin.ts"),
    ),
    undefined,
  );
  // A module that is neither a face nor a context (a helper, `main.tsx`) opens no face's door: a
  // face that imported it would reach another face's screens through it.
  assert.match(
    violationOf(
      placeOf("lib/menu.ts"),
      "@/domains/sales/admin",
      placeOf("domains/sales/admin.ts"),
    ) ?? "",
    /opened only by the faces' entrypoints/,
  );
  assert.equal(
    violationOf(placeOf("lib/menu.ts"), "@/domains/sales", placeOf("domains/sales/index.ts")),
    undefined,
  );
  // Every file a context may be written in names its door and its index the same way.
  assert.equal((placeOf("domains/sales/admin.cts") as { door: string }).door, "admin");
  assert.equal((placeOf("domains/sales/index.mjs") as { index: boolean }).index, true);
  // Never the insides — a face's screens are reached through its door.
  assert.match(
    violationOf(
      admin,
      "@/domains/sales/entrypoints/admin",
      placeOf("domains/sales/entrypoints/admin/index.ts"),
    ) ?? "",
    /its doors/,
  );
});

test("a context publishes components and hooks by react.ts — and no door leaks a face", () => {
  const react = placeOf("domains/pagos/react.ts");
  // react.ts is a door every context may use from its infrastructure, and every face from outside.
  assert.equal(
    violationOf(
      placeOf("domains/tienda/infrastructure/pagos.ts"),
      "@/domains/pagos/react",
      react,
    ),
    undefined,
  );
  assert.equal(
    violationOf(placeOf("entrypoints/sitio/inicio.tsx"), "@/domains/pagos/react", react),
    undefined,
  );
  // The bounded context's doors never re-export a face: what a portal screen defines would
  // reach the site through them.
  const mine = placeOf("domains/pagos/entrypoints/portal/mis_pagos.tsx");
  assert.match(
    violationOf(placeOf("domains/pagos/index.ts"), "./entrypoints/portal/mis_pagos", mine) ??
      "",
    /never re-exports a face/,
  );
  assert.match(
    violationOf(react, "./entrypoints/portal/mis_pagos", mine) ?? "",
    /never re-exports a face/,
  );
  // A face's door re-exports its own face only.
  assert.equal(
    violationOf(placeOf("domains/pagos/portal.ts"), "./entrypoints/portal/mis_pagos", mine),
    undefined,
  );
  assert.match(
    violationOf(placeOf("domains/pagos/admin.ts"), "./entrypoints/portal/mis_pagos", mine) ??
      "",
    /another face/,
  );
});

test("a component never imports its context's screens, and common holds neither screens nor services", () => {
  const row = placeOf("domains/pagos/components/pago/fila.organism.tsx");
  assert.match(
    violationOf(
      row,
      "@/domains/pagos/entrypoints/portal/mis_pagos",
      placeOf("domains/pagos/entrypoints/portal/mis_pagos.view.tsx"),
    ) ?? "",
    /components\/ never imports its own entrypoints/,
  );
  // common orchestrates nothing and nothing comes in through it — said once per file.
  assert.match(
    placeViolationOf(placeOf("domains/common/entrypoints/admin/panel.tsx")) ?? "",
    /common holds no entrypoints/,
  );
  assert.match(
    placeViolationOf(placeOf("domains/common/services/x.ts")) ?? "",
    /common holds no services/,
  );
  assert.equal(
    placeViolationOf(placeOf("domains/common/components/money/money.molecule.tsx")),
    undefined,
  );
});

test("a component may name the workspace's types — never import the workspace", () => {
  const row = placeOf("domains/common/components/hosts/menu.ts");
  // A type decides nothing about where things open: a host's contract names `ViewSpec`.
  assert.equal(
    violationOf(row, "@sincpro/web-composer", null, { typeOnly: true }),
    undefined,
  );
  assert.match(violationOf(row, "@sincpro/web-composer", null) ?? "", /where things open/);
});

test("a file that imports the workspace's types and a value of it imports the workspace", async () => {
  const root = application({
    "domains/common/components/hosts/menu.ts":
      'import type { ViewSpec } from "@sincpro/web-composer";\nexport type Entry = { view: ViewSpec };\n',
    "domains/common/components/hosts/phone.ts":
      'import type { ViewProps } from "@sincpro/web-composer";\nimport { usePhone } from "@sincpro/web-composer";\nexport const phone = (api: ViewProps["api"]) => usePhone(api);\n',
  });
  const found = await checkImports(join(root, "src"));
  assert.deepEqual(
    [...new Set(found.map((one) => one.file))],
    ["domains/common/components/hosts/phone.ts"],
  );
});

test("what each layer never imports — and what it may", () => {
  const services = placeOf("domains/sales/services/close.ts");
  assert.match(violationOf(services, "react", null) ?? "", /plain logic/);
  assert.match(violationOf(services, "@sincpro/web-ui", null) ?? "", /plain logic/);
  assert.match(violationOf(services, "@sincpro/web-framework", null) ?? "", /plain logic/);
  assert.equal(violationOf(services, "@sincpro/web-framework/core", null), undefined);
  assert.equal(violationOf(services, "@sincpro/client-framework", null), undefined);
  const components = placeOf("domains/sales/components/invoice/Row.tsx");
  assert.equal(violationOf(components, "@sincpro/web-ui", null), undefined);
  assert.match(
    violationOf(components, "@sincpro/web-composer", null) ?? "",
    /where things open/,
  );
  assert.match(
    violationOf(placeOf("domains/sales/domain/money.ts"), "react-native", null) ?? "",
    /plain/,
  );
});

test("an application that keeps the layers passes; each break is said, with its file and why", async () => {
  const root = application({
    "domains/common/infrastructure/transport.ts": "export const transport = {};\n",
    "domains/common/domain/money.ts": "export type Money = { amount: string };\n",
    "domains/auth/index.ts": "export const auth = {};\n",
    "domains/auth/services/session.ts": "export const session = {};\n",
    "domains/sales/domain/invoice.ts":
      'import type { Money } from "@/domains/common/domain/money";\nexport type Invoice = { total: Money };\n',
    "domains/sales/adapters/printer.ts": "export const printer = {};\n",
    "domains/sales/infrastructure/dependencies.ts":
      'import { auth } from "@/domains/auth";\nimport { transport } from "../../common/infrastructure/transport";\nexport const deps = { auth, transport };\n',
    "domains/sales/services/close.ts":
      'import { deps } from "../infrastructure/dependencies";\nexport const close = () => deps;\n',
    "domains/sales/index.ts": 'export { close } from "./services/close";\n',
    "entrypoints/app.tsx":
      'import { close } from "@/domains/sales";\nexport const app = close;\n',
  });
  assert.deepEqual(await checkImports(join(root, "src")), []);

  const broken = application({
    "domains/auth/services/session.ts": "export const session = {};\n",
    "domains/auth/index.ts": "export const auth = {};\n",
    "domains/sales/adapters/printer.ts": "export const printer = {};\n",
    "domains/sales/domain/invoice.ts":
      'import { printer } from "../adapters/printer";\nexport const invoice = printer;\n',
    "domains/sales/services/close.ts":
      'import { useState } from "react";\nimport { session } from "@/domains/auth/services/session";\nexport const close = [useState, session];\n',
    "domains/common/domain/x.ts":
      'import { auth } from "../../auth";\nexport const x = auth;\n',
    "entrypoints/app.tsx":
      'import { close } from "../domains/sales/services/close";\nexport const app = close;\n',
  });
  const found = await checkImports(join(broken, "src"));
  assert.deepEqual(found.map(({ file, imports }) => `${file} → ${imports}`).sort(), [
    "domains/common/domain/x.ts → ../../auth",
    "domains/sales/domain/invoice.ts → ../adapters/printer",
    "domains/sales/services/close.ts → @/domains/auth/services/session",
    "domains/sales/services/close.ts → react",
    "entrypoints/app.tsx → ../domains/sales/services/close",
  ]);
  assert.match(
    found.find((one) => one.imports.includes("auth/services"))?.why ?? "",
    /never imports another's insides/,
  );
});

const ALIASED = {
  compilerOptions: {
    baseUrl: ".",
    paths: { "@/*": ["./src/*"] },
    moduleResolution: "bundler",
    module: "esnext",
    jsx: "react-jsx",
  },
  include: ["src"],
};

const CROSSING = {
  "domains/auth/services/session.ts": "export const session = {};\n",
  "domains/sales/services/close.ts":
    'import { session } from "@/domains/auth/services/session";\nexport const close = session;\n',
};

test("Vite's layout — a tsconfig of references, the aliases in tsconfig.app.json — is followed", async () => {
  const root = application(CROSSING, {
    "tsconfig.json": { files: [], references: [{ path: "./tsconfig.app.json" }] },
    "tsconfig.app.json": ALIASED,
  });
  const found = await checkImports(join(root, "src"), {
    tsconfig: join(root, "tsconfig.json"),
  });
  assert.deepEqual(
    found.map(({ imports }) => imports),
    ["@/domains/auth/services/session"],
  );
});

test("a tsconfig that is not there, or an alias no config finds, stops the check — never a green", async () => {
  const root = application(CROSSING, {
    "tsconfig.json": { compilerOptions: { paths: { "@/*": ["./nowhere/*"] } } },
  });
  await assert.rejects(
    checkImports(join(root, "src"), { tsconfig: join(root, "nope.json") }),
    CheckError,
  );
  await assert.rejects(checkImports(join(root, "missing")), /does not exist/);
  const found = await checkImports(join(root, "src"));
  assert.match(found[0]?.why ?? "", /does not resolve/);
});

test("within a bounded context, each layer never imports what the table forbids; nothing imports the entrypoints", async () => {
  const root = application({
    "domains/sales/components/Row.tsx": "export const Row = 1;\n",
    "domains/sales/services/close.ts":
      'import { Row } from "../components/Row";\nexport const close = Row;\n',
    "domains/sales/domain/invoice.ts":
      'import { close } from "../services/close";\nexport const invoice = close;\n',
    "domains/common/infrastructure/x.ts":
      'import { app } from "@/entrypoints/app";\nexport const x = app;\n',
    "entrypoints/app.tsx": "export const app = 1;\n",
    // A stylesheet is the bundler's: never read as an alias that does not resolve.
    "main.tsx":
      'import "@/entrypoints/styles.css";\nimport { close } from "@/domains/sales/services/close";\nexport const main = close;\n',
  });
  const found = await checkImports(join(root, "src"));
  assert.deepEqual(found.map(({ file, imports }) => `${file} → ${imports}`).sort(), [
    "domains/common/infrastructure/x.ts → @/entrypoints/app",
    "domains/sales/domain/invoice.ts → ../services/close",
    "domains/sales/services/close.ts → ../components/Row",
    "main.tsx → @/domains/sales/services/close",
  ]);
});

test("a bounded context that is a package of its own (a monorepo): its src/ is its layers, its name its index", () => {
  assert.deepEqual(placeOf("domains/ventas/src/services/close.ts"), {
    kind: "context",
    context: "ventas",
    layer: "services",
    index: false,
    door: null,
  });
  assert.deepEqual(placeOf("src/domains/ventas/index.ts"), {
    kind: "context",
    context: "ventas",
    layer: null,
    index: true,
    door: "index",
  });
  assert.deepEqual(placeOf("src/entrypoints/app.tsx"), { kind: "entrypoint", face: null });
});

test("another context is imported by its door where it is used — never a file that re-exports it", () => {
  const index = placeOf("domains/pagos/index.ts");
  const react = placeOf("domains/pagos/react.ts");
  // A component, a screen and an adapter of infrastructure reach another context by its doors.
  for (const from of [
    "domains/tienda/components/organisms/carrito.tsx",
    "domains/tienda/entrypoints/admin/pedidos/index.ts",
    "domains/tienda/infrastructure/dependencies.ts",
  ]) {
    assert.equal(violationOf(placeOf(from), "@/domains/pagos", index), undefined, from);
    assert.equal(violationOf(placeOf(from), "@/domains/pagos/react", react), undefined, from);
  }
  // What it is and what it does never name another context: services get it injected.
  for (const from of [
    "domains/tienda/domain/pedido.ts",
    "domains/tienda/services/comprar.feature.ts",
  ])
    assert.match(
      violationOf(placeOf(from), "@/domains/pagos", index) ?? "",
      /injected/,
      from,
    );
  // And never its insides, from anywhere.
  assert.match(
    violationOf(
      placeOf("domains/tienda/components/organisms/carrito.tsx"),
      "@/domains/pagos/components/organisms/qr",
      placeOf("domains/pagos/components/organisms/qr.tsx"),
    ) ?? "",
    /never imports another's insides/,
  );
});
