import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { test } from "vitest";

/**
 * How the package is laid out, held by the build: what it asks an application (`sincpro-client check`),
 * asked of itself.
 *
 * Context: a rule only read in a page is the first to go under a deadline. The context knew the
 * operations and the spans, and both knew it back, and nobody saw it in the tree.
 */
const SOURCE = "src";
const PACKAGE = "@sincpro/client-framework";

/** Each domain and the ones it may know: always below it, so nothing goes round in a circle. */
const KNOWS: Readonly<Record<string, readonly string[]>> = {
  common: [],
  // Level 0, contracts: what a datum is, and what a server publishes of it.
  contracts: ["common"],
  // Level 2, use cases: what they run with, how they are observed, and themselves.
  context: ["common"],
  observability: ["common", "context"],
  // What a device does near enough the same on every platform.
  device: ["common", "observability"],
  use_cases: ["common", "contracts", "context", "observability"],
  // Who carries a use case's facts, and who answers its questions: neither knows the other.
  event_driven: ["common", "context", "observability", "use_cases"],
  server: ["common", "contracts", "context", "observability", "use_cases"],
  // What a field of a record is and how it reads; a question that is kept; a file on its way.
  fields: ["common", "contracts"],
  queries: ["common", "contracts", "observability", "use_cases", "server"],
  files: ["common", "fields", "server"],
  // Who has the rows when it is neither a server nor the screen: a file, another thread, others.
  sources: ["common", "contracts", "server"],
  // Level 3, the controllers: many data, one datum, and what is said about it. None knows the other
  // two, and none knows what an entity is.
  collections: ["common", "contracts", "server", "sources", "fields"],
  records: ["common", "contracts", "server", "fields", "queries", "files"],
  conversations: ["common", "contracts", "server", "files"],
  // Level 5, the entity: a name for the three, and how it is found.
  entities: ["common", "contracts", "fields", "collections", "records", "conversations"],
  // Level 6: how the parts of an application join, one knowing nothing of the other.
  composition: [
    "common",
    "contracts",
    "observability",
    "use_cases",
    "server",
    "fields",
    "queries",
    "records",
    "entities",
  ],
  // What a screen holds of all of it, in React: the only one that knows it.
  screens: [
    "common",
    "contracts",
    "context",
    "use_cases",
    "server",
    "fields",
    "queries",
    "files",
    "collections",
    "records",
    "conversations",
    "entities",
    "composition",
  ],
  // Apart: it writes an application's files, and no application runs it.
  codegen: ["common", "contracts"],
};

/** What each layer of a domain may know of its own: never the ones that stand on it. */
const LAYERS: Readonly<Record<string, readonly string[]>> = {
  domain: ["domain"],
  infrastructure: ["domain", "adapters", "services", "infrastructure"],
  adapters: ["domain", "adapters", "infrastructure"],
  services: ["domain", "adapters", "services", "infrastructure"],
  entrypoints: ["domain", "adapters", "services", "infrastructure", "entrypoints"],
};

const filesIn = (folder: string): string[] =>
  readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    return statSync(path).isDirectory() ? filesIn(path) : [path];
  });

/** `src/domains/server/adapters/rest.ts` → `["server", "adapters", "rest.ts"]`. */
const placeOf = (path: string) => path.split("/").slice(2);

const FILES = filesIn(join(SOURCE, "domains"));

/** Every import of the package's own: who asks, and what for (`domains/server/adapters/rest`). */
const IMPORTS = FILES.flatMap((path) =>
  [
    ...readFileSync(path, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .matchAll(/(?:from|import\() ?"@sincpro\/client-framework\/domains\/([^"]+)"/g),
  ].map((found) => ({ path, asked: found[1] ?? "" })),
);

test("src/ holds the domains and the package's entries, and nothing else", () => {
  assert.deepEqual(readdirSync(SOURCE).sort(), ["domains", "entrypoints"]);
  assert.deepEqual(
    readdirSync(join(SOURCE, "domains")).sort(),
    Object.keys(KNOWS).sort(),
    "a new domain says here which ones it knows",
  );
});

test("a domain is its layers, and is entered by its entrypoints", () => {
  const loose = FILES.filter((path) => {
    const [domain, layer, file] = placeOf(path);
    // `common` is entered by any of its files, as an application's is: it only lists them.
    if (domain === "common" && layer === "index.ts") return false;
    return file === undefined || LAYERS[layer ?? ""] === undefined;
  });
  assert.deepEqual(loose, []);
});

test("a domain knows only the ones below it, by their door", () => {
  const wrong = IMPORTS.filter(({ path, asked }) => {
    const [from = ""] = placeOf(path);
    const [to = "", layer, file] = asked.split("/");
    if (to === from) return false;
    if (KNOWS[from]?.includes(to) !== true) return true;
    const isDoor = layer === "entrypoints" && (file === undefined || file === "internal");
    return !(to === "common" || isDoor);
  });
  assert.deepEqual(
    wrong.map(({ path, asked }) => `${path} -> ${asked}`),
    [],
  );
});

test("inside a domain, no layer knows one that stands on it", () => {
  const wrong = IMPORTS.filter(({ path, asked }) => {
    const [from, layer = ""] = placeOf(path);
    const [to, asks = ""] = asked.split("/");
    // What `common` lists of its own is every layer it has.
    if (from === "common" && layer === "index.ts") return false;
    return to === from && LAYERS[layer]?.includes(asks) !== true;
  });
  assert.deepEqual(
    wrong.map(({ path, asked }) => `${path} -> ${asked}`),
    [],
  );
});

test("no module imports itself back, not even through types", () => {
  const graph = new Map<string, string[]>();
  for (const { path, asked } of IMPORTS) {
    const from = path.replace(/^src\/domains\//, "").replace(/\.ts$/, "");
    const [, layer, file] = asked.split("/");
    const to = layer === "entrypoints" && file === undefined ? `${asked}/index` : asked;
    graph.set(from, [...(graph.get(from) ?? []), to]);
  }
  const done = new Set<string>();
  const circles: string[] = [];
  const visit = (module: string, path: readonly string[]) => {
    if (path.includes(module)) {
      circles.push([...path.slice(path.indexOf(module)), module].join(" -> "));
      return;
    }
    if (done.has(module)) return;
    for (const next of graph.get(module) ?? []) visit(next, [...path, module]);
    done.add(module);
  };
  for (const module of graph.keys()) visit(module, []);
  assert.deepEqual(circles, []);
});

test("a door only names what its domain gives", () => {
  const doors = [...FILES, ...filesIn(join(SOURCE, "entrypoints"))].filter((path) =>
    /(^|\/)(index|internal)\.ts$|^src\/entrypoints\//.test(path),
  );
  const holding = doors.filter((path) =>
    readFileSync(path, "utf8")
      .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "")
      .replace(/export (type )?(\*|\{[^}]*\}) from "[^"]+";/g, "")
      .trim(),
  );
  assert.deepEqual(holding, []);
  assert.ok(doors.every((path) => readFileSync(path, "utf8").includes(PACKAGE)));
});
