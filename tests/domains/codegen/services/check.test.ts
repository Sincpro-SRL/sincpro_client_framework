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
  // A context is entered by its entrypoints: the bounded context itself, what it lets others
  // embed, and what each face of the application draws of it.
  assert.deepEqual(placeOf("domains/sales/entrypoints/index.ts"), {
    kind: "context",
    context: "sales",
    layer: "entrypoints",
    index: true,
    door: "index",
  });
  assert.deepEqual(placeOf("domains/sales/entrypoints/react.ts"), {
    kind: "context",
    context: "sales",
    layer: "entrypoints",
    index: false,
    door: "react",
  });
  assert.deepEqual(placeOf("domains/sales/entrypoints/admin/index.ts"), {
    kind: "context",
    context: "sales",
    layer: "entrypoints",
    index: false,
    door: null,
    face: "admin",
  });
  // A file in a context's root is no door any more: nothing is written there.
  assert.deepEqual(placeOf("domains/sales/admin.ts"), {
    kind: "context",
    context: "sales",
    layer: null,
    index: false,
    door: null,
    root: true,
  });
  assert.deepEqual(placeOf("entrypoints/app.tsx"), { kind: "entrypoint", face: null });
  assert.deepEqual(placeOf("src/entrypoints/admin/menu.ts"), {
    kind: "entrypoint",
    face: "admin",
  });
  assert.deepEqual(placeOf("main.tsx"), { kind: "other" });
});

test("a bounded context's root holds no file: it is entered by its entrypoints", () => {
  for (const door of ["index.ts", "react.ts", "admin.ts", "sitio.tsx"])
    assert.match(
      placeViolationOf(placeOf(`domains/sales/${door}`)) ?? "",
      /root holds no file: it is entered by its entrypoints/,
      door,
    );
  assert.equal(placeViolationOf(placeOf("domains/sales/entrypoints/index.ts")), undefined);
  assert.equal(
    placeViolationOf(placeOf("domains/sales/entrypoints/admin/menu.ts")),
    undefined,
  );
});

test("a face enters a bounded context by its entrypoints/index.ts or by its own entrypoints/<face>/ — never another face's", () => {
  const admin = placeOf("entrypoints/admin/menu.ts");
  const site = placeOf("entrypoints/sitio/inicio.tsx");
  const adminOfSales = placeOf("domains/sales/entrypoints/admin/index.ts");
  // Its own face of the context: what it draws of it, and nothing of the other faces.
  assert.equal(
    violationOf(admin, "@/domains/sales/entrypoints/admin", adminOfSales),
    undefined,
  );
  assert.equal(
    violationOf(
      site,
      "@/domains/sales/entrypoints/sitio/guia",
      placeOf("domains/sales/entrypoints/sitio/guia.tsx"),
    ),
    undefined,
  );
  assert.equal(
    violationOf(
      site,
      "@/domains/sales/entrypoints",
      placeOf("domains/sales/entrypoints/index.ts"),
    ),
    undefined,
  );
  // Another face's would bring that face's screens into this face's bundle.
  assert.match(
    violationOf(site, "@/domains/sales/entrypoints/admin", adminOfSales) ?? "",
    /another face's entrypoints/,
  );
  // An entrypoint of no face (`entrypoints/app.tsx`) composes the faces: every one.
  assert.equal(
    violationOf(
      placeOf("entrypoints/app.tsx"),
      "@/domains/sales/entrypoints/admin",
      adminOfSales,
    ),
    undefined,
  );
  // A module that is neither a face nor a context (a helper, `main.tsx`) opens no face: a face
  // that imported it would reach another face's screens through it.
  assert.match(
    violationOf(placeOf("lib/menu.ts"), "@/domains/sales/entrypoints/admin", adminOfSales) ??
      "",
    /entered only by the admin face/,
  );
  assert.equal(
    violationOf(
      placeOf("lib/menu.ts"),
      "@/domains/sales/entrypoints",
      placeOf("domains/sales/entrypoints/index.ts"),
    ),
    undefined,
  );
  // Every file a context may be written in names its doors the same way.
  assert.equal(
    (placeOf("domains/sales/entrypoints/index.mjs") as { index: boolean }).index,
    true,
  );
  // Never the insides.
  assert.match(
    violationOf(
      admin,
      "@/domains/sales/components/organisms/factura",
      placeOf("domains/sales/components/organisms/factura.tsx"),
    ) ?? "",
    /entered by its entrypoints/,
  );
});

test("a context publishes components and hooks by entrypoints/react.ts — and no door leaks a face", () => {
  const react = placeOf("domains/pagos/entrypoints/react.ts");
  // react.ts is a door every context may use from its infrastructure, and every face from outside.
  assert.equal(
    violationOf(
      placeOf("domains/tienda/infrastructure/pagos.ts"),
      "@/domains/pagos/entrypoints/react",
      react,
    ),
    undefined,
  );
  assert.equal(
    violationOf(
      placeOf("entrypoints/sitio/inicio.tsx"),
      "@/domains/pagos/entrypoints/react",
      react,
    ),
    undefined,
  );
  // The doors to everyone never re-export a face: what a portal screen defines would reach the
  // site through them.
  const mine = placeOf("domains/pagos/entrypoints/portal/mis_pagos.tsx");
  assert.match(
    violationOf(placeOf("domains/pagos/entrypoints/index.ts"), "./portal/mis_pagos", mine) ??
      "",
    /never re-exports a face/,
  );
  assert.match(
    violationOf(react, "./portal/mis_pagos", mine) ?? "",
    /never re-exports a face/,
  );
  // A face's screens are its own: they never import another face's.
  assert.equal(
    violationOf(placeOf("domains/pagos/entrypoints/portal/index.ts"), "./mis_pagos", mine),
    undefined,
  );
  assert.match(
    violationOf(
      placeOf("domains/pagos/entrypoints/admin/index.ts"),
      "../portal/mis_pagos",
      mine,
    ) ?? "",
    /another face's screens/,
  );
});

test("components/ holds no lib/: each piece goes where it is — domain/, constants/, templates/", () => {
  for (const file of [
    "domains/pagos/components/lib/meses.ts",
    "domains/common/components/lib/formato/mes.ts",
  ])
    assert.match(placeViolationOf(placeOf(file)) ?? "", /components\/ holds no lib\//, file);
  assert.equal(
    placeViolationOf(placeOf("domains/pagos/components/constants/meses.ts")),
    undefined,
  );
  assert.equal(placeViolationOf(placeOf("domains/pagos/domain/quien_paga.ts")), undefined);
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

test("an index never holds logic: only exports, never a declaration nor an import for its effect", async () => {
  const root = application({
    "domains/sales/services/close.feature.ts":
      "export class CommandClose {}\nexport const close = 1;\n",
    // What a folder offers, named: its Commands, a namespace — nothing else.
    "domains/sales/services/index.ts":
      'export { CommandClose } from "./close.feature";\nexport * as cierre from "./close.feature";\n',
    "domains/sales/entrypoints/index.ts": 'export { CommandClose } from "../services";\n',
    // A menu declared in an index, a service imported for its effect, a component in an index.
    "domains/sales/entrypoints/admin/index.ts":
      'import { close } from "../../services/close.feature";\nexport const menu = { close };\n',
    "domains/auth/services/index.ts": 'import "./login.feature";\n',
    "domains/auth/services/login.feature.ts": "export {};\n",
    "domains/auth/entrypoints/admin/bitacora/index.tsx":
      "export function Bitacora() { return null; }\n",
  });
  const found = (await checkImports(join(root, "src"))).filter((one) => one.imports === "");
  assert.deepEqual(found.map(({ file }) => file).sort(), [
    "domains/auth/entrypoints/admin/bitacora/index.tsx",
    "domains/auth/services/index.ts",
    "domains/sales/entrypoints/admin/index.ts",
  ]);
  assert.match(found[0]?.why ?? "", /an index never holds logic/);
});

test("a service of one's own for an operation is loaded by its services/index, or the check says it", async () => {
  const service = (operation: string) =>
    `import { operations } from "../../adapters/generated/client";\nimport { bc } from "../../infrastructure/framework";\n@bc.feature(operations.${operation})\nexport class ${operation} {}\n`;
  const own = {
    "domains/sales/adapters/generated/client.ts": "export const operations = {};",
    "domains/sales/infrastructure/framework.ts": "export const bc = {};",
    "domains/sales/services/sale/pay.feature.ts": service("Pay"),
    "domains/sales/services/sale/refund.feature.ts": `${service("Refund")}export type Refunded = string;\n`,
    "domains/sales/services/sale/both.feature.ts": service("Both").replace(
      "feature(operations.Both",
      "feature([operations.Both, operations.Other]",
    ),
    // Its Command is named by whoever uses it: that loads it.
    "domains/sales/services/sale/quote.feature.ts":
      "export class CommandQuote {}\nexport const registered = { feature: (dto: unknown) => dto }.feature(CommandQuote);",
  };
  const said = async (index: string) =>
    (
      await checkImports(
        join(application({ ...own, "domains/sales/services/index.ts": index }), "src"),
      )
    ).map(({ file, why }) => `${file}: ${why.split(":")[0]}`);

  assert.deepEqual(
    await said(
      'export { Pay } from "./sale/pay.feature";\nexport { Refund } from "@/domains/sales/services/sale/refund.feature";\nexport * from "./sale/both.feature";\n',
    ),
    [],
  );
  // One left out, and one named for its type alone: neither is there when the screen asks.
  assert.deepEqual(
    (
      await said(
        'export type { Refunded } from "./sale/refund.feature";\nexport { Both } from "./sale/both.feature";\n',
      )
    ).toSorted(),
    ["pay", "refund"].map(
      (one) =>
        `domains/sales/services/sale/${one}.feature.ts: it registers a service for an operation and services/index does not load it`,
    ),
  );
});

test("what loads a service is read from the code: a type, a list, an alias, an import for later", async () => {
  const framework = 'import { bc } from "../infrastructure/framework";\n';
  const files = {
    "domains/bank/adapters/generated/client.ts": "export const operations = {};",
    "domains/bank/infrastructure/framework.ts": "export const bc = {};",
    "domains/bank/services/mixed.feature.ts": `import { operations } from "../adapters/generated/client";\n${framework}export class CommandAsk {}\nbc.feature([CommandAsk, operations.Ask], class Ask {});\nexport type Asked = string;\n`,
    "domains/bank/services/renamed.feature.ts": `import { operations as bank } from "../adapters/generated/client";\n${framework}bc.appService(bank.Pay, class Pay {});\nexport type Paid = string;\n`,
    "domains/bank/services/whole.feature.ts": `import * as contract from "../adapters/generated/client";\n${framework}@bc.feature(contract.operations.Send)\nexport class Send {}\n`,
  };
  const missing = async (index: string, configs?: Readonly<Record<string, unknown>>) =>
    (
      await checkImports(
        join(
          application(
            {
              ...files,
              "domains/bank/services/index.ts": 'export * from "./all";\n',
              "domains/bank/services/all.ts": index,
            },
            configs,
          ),
          "src",
        ),
      )
    )
      .map(({ file }) => file.replace(/^.*services\/|\.feature\.ts$/g, ""))
      .toSorted();
  const whole = 'export * from "./whole.feature";\n';

  assert.deepEqual(await missing(""), ["mixed", "renamed", "whole"]);
  assert.deepEqual(
    // For its effect, whatever else is taken from it as a type.
    await missing(
      `${whole}import "./mixed.feature";\nimport type { Asked } from "./mixed.feature";\nimport "./renamed.feature";\nexport type Said = Asked;\n`,
    ),
    [],
  );
  assert.deepEqual(
    await missing(
      `${whole}export { type Asked } from "./mixed.feature";\nexport const later = () => import("./renamed.feature");\n`,
    ),
    ["mixed", "renamed"],
  );
  // The compiler that keeps every import as it is written does load it.
  assert.deepEqual(
    await missing(
      `${whole}export { type Asked } from "./mixed.feature";\nimport { type Paid } from "./renamed.feature";\nexport type Said = Paid;\n`,
      { "tsconfig.json": { compilerOptions: { verbatimModuleSyntax: true } } },
    ),
    [],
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
    "domains/auth/infrastructure/framework.ts": "export const auth = {};\n",
    "domains/auth/entrypoints/index.ts":
      'export { auth } from "../infrastructure/framework";\n',
    "domains/auth/services/session.ts": "export const session = {};\n",
    "domains/sales/domain/invoice.ts":
      'import type { Money } from "@/domains/common/domain/money";\nexport type Invoice = { total: Money };\n',
    "domains/sales/adapters/printer.ts": "export const printer = {};\n",
    "domains/sales/infrastructure/dependencies.ts":
      'import { auth } from "@/domains/auth/entrypoints";\nimport { transport } from "../../common/infrastructure/transport";\nexport const deps = { auth, transport };\n',
    "domains/sales/services/close.ts":
      'import { deps } from "../infrastructure/dependencies";\nexport const close = () => deps;\n',
    "domains/sales/entrypoints/index.ts": 'export { close } from "../services/close";\n',
    "entrypoints/app.tsx":
      'import { close } from "@/domains/sales/entrypoints";\nexport const app = close;\n',
  });
  assert.deepEqual(await checkImports(join(root, "src")), []);

  const broken = application({
    "domains/auth/services/session.ts": "export const session = {};\n",
    "domains/auth/infrastructure/framework.ts": "export const auth = {};\n",
    "domains/auth/entrypoints/index.ts":
      'export { auth } from "../infrastructure/framework";\n',
    "domains/sales/admin.ts": 'export { close } from "./services/close";\n',
    "domains/sales/adapters/printer.ts": "export const printer = {};\n",
    "domains/sales/domain/invoice.ts":
      'import { printer } from "../adapters/printer";\nexport const invoice = printer;\n',
    "domains/sales/services/close.ts":
      'import { useState } from "react";\nimport { session } from "@/domains/auth/services/session";\nexport const close = [useState, session];\n',
    "domains/common/domain/x.ts":
      'import { auth } from "../../auth/entrypoints";\nexport const x = auth;\n',
    "entrypoints/app.tsx":
      'import { close } from "../domains/sales/services/close";\nexport const app = close;\n',
  });
  const found = await checkImports(join(broken, "src"));
  assert.deepEqual(found.map(({ file, imports }) => `${file} → ${imports}`).sort(), [
    "domains/common/domain/x.ts → ../../auth/entrypoints",
    "domains/sales/admin.ts → ",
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

test("an adapter written by hand is put in place by infrastructure, and nobody else takes it", async () => {
  const root = application({
    "domains/sales/adapters/generated/client.ts": "export const operations = {};\n",
    "domains/sales/adapters/printer.ts":
      "export type Printer = { print(): void };\nexport const printer: Printer = { print() {} };\n",
    "domains/sales/adapters/receipts.ts":
      'import { printer } from "./printer";\nexport const receipts = printer;\n',
    "domains/sales/infrastructure/dependencies.ts":
      'import { printer } from "../adapters/printer";\nexport const deps = { printer };\n',
    // What it is, by its type, and what the contract generates, are anybody's.
    "domains/sales/services/print.ts":
      'import type { Printer } from "../adapters/printer";\nimport { operations } from "../adapters/generated/client";\nexport const print = (to: Printer) => [to, operations];\n',
    "domains/sales/services/close.ts":
      'import { printer } from "../adapters/printer";\nexport const close = printer;\n',
    "domains/sales/components/organisms/ticket.tsx":
      'import { printer } from "../../adapters/printer";\nexport const ticket = printer;\n',
  });
  const found = await checkImports(join(root, "src"));
  assert.deepEqual(found.map(({ file }) => file).sort(), [
    "domains/sales/components/organisms/ticket.tsx",
    "domains/sales/services/close.ts",
  ]);
  assert.match(found[0]?.why ?? "", /infrastructure\/ puts it in place/);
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

test("a bounded context that is a package of its own (a monorepo): its src/ is its layers, its entrypoints its doors", () => {
  assert.deepEqual(placeOf("domains/ventas/src/services/close.ts"), {
    kind: "context",
    context: "ventas",
    layer: "services",
    index: false,
    door: null,
  });
  assert.deepEqual(placeOf("domains/ventas/src/entrypoints/index.ts"), {
    kind: "context",
    context: "ventas",
    layer: "entrypoints",
    index: true,
    door: "index",
  });
  assert.deepEqual(placeOf("src/entrypoints/app.tsx"), { kind: "entrypoint", face: null });
});

test("another context is imported by its entrypoints where it is used — never a file that re-exports it", () => {
  const index = placeOf("domains/pagos/entrypoints/index.ts");
  const react = placeOf("domains/pagos/entrypoints/react.ts");
  // A component, a screen and an adapter of infrastructure reach another context by its doors.
  for (const from of [
    "domains/tienda/components/organisms/carrito.tsx",
    "domains/tienda/entrypoints/admin/pedidos/index.ts",
    "domains/tienda/infrastructure/dependencies.ts",
  ]) {
    assert.equal(
      violationOf(placeOf(from), "@/domains/pagos/entrypoints", index),
      undefined,
      from,
    );
    assert.equal(
      violationOf(placeOf(from), "@/domains/pagos/entrypoints/react", react),
      undefined,
      from,
    );
  }
  // What it is and what it does never name another context: services get it injected.
  for (const from of [
    "domains/tienda/domain/pedido.ts",
    "domains/tienda/services/comprar.feature.ts",
  ])
    assert.match(
      violationOf(placeOf(from), "@/domains/pagos/entrypoints", index) ?? "",
      /injected/,
      from,
    );
  // Never another context's face: a face's screens are entered by that face only.
  assert.match(
    violationOf(
      placeOf("domains/tienda/components/organisms/carrito.tsx"),
      "@/domains/pagos/entrypoints/portal/mis_pagos",
      placeOf("domains/pagos/entrypoints/portal/mis_pagos.tsx"),
    ) ?? "",
    /never imports another's insides/,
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

test("components/ is atomic design: each level is read by what it imports", () => {
  const atom = placeOf("domains/common/components/atoms/marca/titulo.tsx");
  const molecule = placeOf("domains/pagos/components/molecules/qr.tsx");
  const organism = placeOf("domains/cursos/components/organisms/curso/tarjeta.tsx");
  assert.equal(atom.kind === "context" ? atom.level : null, "atoms");

  // An atom has no context, only props.
  assert.match(
    violationOf(
      atom,
      "@/domains/common/domain/mes",
      placeOf("domains/common/domain/mes.ts"),
    ) ?? "",
    /an atom has no context/,
  );
  assert.match(
    violationOf(
      placeOf("domains/pagos/components/atoms/avance.tsx"),
      "@/domains/pagos/services/pago/recibo.feature",
      placeOf("domains/pagos/services/pago/recibo.feature.ts"),
    ) ?? "",
    /never imports a context's services\//,
  );
  assert.match(
    violationOf(
      atom,
      "@/domains/common/components/hooks/portal/lista",
      placeOf("domains/common/components/hooks/portal/lista.ts"),
    ) ?? "",
    /an atom never imports components\/hooks\//,
  );
  // Not another bounded context either, not even by its entrypoints.
  assert.match(
    violationOf(
      placeOf("domains/pagos/components/atoms/avance.tsx"),
      "@/domains/cursos/entrypoints",
      placeOf("domains/cursos/entrypoints/index.ts"),
    ) ?? "",
    /never imports a bounded context \(«cursos»\)/,
  );
  // What an atom may use: another atom, a constant, the app's technical infrastructure.
  for (const [specifier, file] of [
    [
      "@/domains/common/components/atoms/layout/tarjeta",
      "domains/common/components/atoms/layout/tarjeta.tsx",
    ],
    [
      "@/domains/common/components/constants/formato/cifras",
      "domains/common/components/constants/formato/cifras.ts",
    ],
    [
      "@/domains/common/infrastructure/navegacion",
      "domains/common/infrastructure/navegacion.tsx",
    ],
  ] as const)
    assert.equal(violationOf(atom, specifier, placeOf(file)), undefined, specifier);

  // A molecule is one piece: composing another makes it an organism.
  assert.match(
    violationOf(
      molecule,
      "@/domains/common/components/molecules/formato/persona",
      placeOf("domains/common/components/molecules/formato/persona.tsx"),
    ) ?? "",
    /one that composes others is an organism/,
  );
  // It may execute its context's Commands, read its domain, use an atom.
  for (const [specifier, file] of [
    [
      "@/domains/pagos/services/codigo_qr/cobro.feature",
      "domains/pagos/services/codigo_qr/cobro.feature.ts",
    ],
    ["@/domains/pagos/domain/deuda", "domains/pagos/domain/deuda.ts"],
    [
      "@/domains/common/components/atoms/layout/tarjeta",
      "domains/common/components/atoms/layout/tarjeta.tsx",
    ],
  ] as const)
    assert.equal(violationOf(molecule, specifier, placeOf(file)), undefined, specifier);

  // An organism orchestrates molecules; a template's Context API is read by any level but an atom.
  assert.equal(
    violationOf(
      organism,
      "@/domains/cursos/components/molecules/curso/precios",
      placeOf("domains/cursos/components/molecules/curso/precios.tsx"),
    ),
    undefined,
  );
  assert.equal(
    violationOf(
      molecule,
      "@/domains/common/components/templates/sesion/sesion",
      placeOf("domains/common/components/templates/sesion/sesion.tsx"),
    ),
    undefined,
  );
  assert.match(
    violationOf(
      atom,
      "@/domains/common/components/templates/sesion/sesion",
      placeOf("domains/common/components/templates/sesion/sesion.tsx"),
    ) ?? "",
    /an atom never imports components\/templates\//,
  );
});
