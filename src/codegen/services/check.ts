import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

import type * as TS from "typescript";

/**
 * The import rules of a Sincpro application, checked — what `sincpro-client check` runs in an
 * application's `make doctor`, on the web and on a phone alike.
 *
 *     src/domains/<bounded context>/{generated,domain,adapters,services,infrastructure,components,entrypoints}
 *     src/domains/common/            what bounded contexts share
 *     src/entrypoints/               where the outside comes in
 *
 * | Layer             | Never                                                                  |
 * | ----------------- | ---------------------------------------------------------------------- |
 * | generated, domain | React, the DOM's libraries (web-ui, composer), its own adapters        |
 * | adapters          | React, web-ui, composer                                                |
 * | services          | React, web-ui, composer                                                |
 * | infrastructure    | its own components                                                     |
 * | components        | composer, a router                                                     |
 * | common            | any bounded context                                                    |
 * | domain, services  | another bounded context — it is injected (`infrastructure/dependencies`)|
 * | any layer         | another bounded context's insides — only its doors, where they are used |
 * | entrypoints/ root | a bounded context's insides — only its doors (and `common`)            |
 * | entrypoints/<face>| another face's door: `index.ts` or its own (`sales/admin.ts`)          |
 *
 * A context's doors are the files in its root: `index.ts` — the bounded context itself — and one
 * per face of the application (`admin.ts`, `sitio.ts`, `portal.ts`) that exports what that face
 * draws of it. A face enters by its own door, so another face's screens never reach its bundle:
 * the public site does not load the back office's.
 *
 * Context: the architecture says these rules are enforced, not recommended; a rule only read in a
 * page is the first to go under a deadline. Each import is resolved the way the application's
 * compiler resolves it — its own `tsconfig.json`, its path aliases (`@/domains/…`) — with the
 * application's TypeScript, so a relative path and an alias are the same import. Nothing here is
 * a platform's: a React Native app has the same layers (`react-native` counts as React).
 */

export type Violation = {
  /** The importing file, from the root. */
  file: string;
  /** What it imports, as written. */
  imports: string;
  why: string;
};

const LAYERS = new Set([
  "generated",
  "domain",
  "adapters",
  "services",
  "infrastructure",
  "components",
  "entrypoints",
]);

/** Where a file is in the application's tree. */
export type Place =
  | {
      kind: "context";
      context: string;
      layer: string | null;
      index: boolean;
      /** A file in the context's root is one of its doors: `index`, `react`, or a face's (`admin`). */
      door: string | null;
      /** Inside its `entrypoints/<face>/`: that face. */
      face?: string;
    }
  /** An entrypoint, and the face of the application it belongs to (`entrypoints/admin/…`). */
  | { kind: "entrypoint"; face: string | null }
  | { kind: "other" };

/**
 * `domains/sales/services/close.ts` → the bounded context `sales`, the layer `services` — wherever
 * the `domains/` folder is (`src/domains/…`, a workspace's `domains/sales/src/services/…`).
 */
/** What a source file ends in — the checker reads every one, and names a door by what is before. */
const SOURCE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

export function placeOf(path: string): Place {
  const parts = path.split(/[\\/]/).filter((one) => one !== "");
  const start = parts[0] === "src" ? 1 : 0;
  if (parts[start] === "entrypoints")
    return {
      kind: "entrypoint",
      face: parts.length > start + 2 ? (parts[start + 1] ?? null) : null,
    };
  const at = parts.indexOf("domains");
  const context = at === -1 ? undefined : parts[at + 1];
  if (context === undefined || parts.length < at + 3) return { kind: "other" };
  // A bounded context that is a package of its own keeps its code under `src/`.
  const rest = parts.slice(at + 2);
  const inside = rest[0] === "src" && rest.length > 1 ? rest.slice(1) : rest;
  const first = inside[0] ?? "";
  const door = inside.length === 1 ? first.replace(SOURCE, "") : null;
  const index = door === "index";
  const face = first === "entrypoints" && inside.length > 2 ? inside[1] : undefined;
  return {
    kind: "context",
    context,
    layer: LAYERS.has(first) ? first : null,
    index,
    door,
    ...(face === undefined ? {} : { face }),
  };
}

const REACT = /^(react|react-dom|react-native)(\/|$)/;
const DRAWING = /^@sincpro\/(web-ui|web-composer)(\/|$)/;
const COMPOSER = /^@sincpro\/web-composer(\/|$)/;
const ROUTER =
  /^(react-router|react-router-dom|@tanstack\/react-router|next\/navigation|next\/router|expo-router)(\/|$)/;
/** web-framework draws; only its `core` is plain logic a service may use. */
const SCREENS = /^@sincpro\/web-framework(?!\/core(\/|$))(\/|$)/;

const PLAIN = new Set(["generated", "domain", "adapters", "services"]);

/** Within a bounded context, what each layer never imports of its own. */
const NEVER_OWN: Readonly<Record<string, readonly string[]>> = {
  generated: ["adapters", "services", "infrastructure", "components", "entrypoints"],
  domain: ["adapters", "services", "infrastructure", "components", "entrypoints"],
  adapters: ["services", "components", "entrypoints"],
  services: ["components", "entrypoints"],
  infrastructure: ["components", "entrypoints"],
  // A component is drawn by screens, never the other way: what a screen defines stays its own.
  components: ["entrypoints"],
};

/**
 * Why a file may not be where it is, whatever it imports — said once per file, or nothing.
 * `common` orchestrates nothing and nothing comes in through it: no services, no screens.
 */
export function placeViolationOf(from: Place): string | undefined {
  if (from.kind !== "context" || from.context !== "common") return undefined;
  if (from.layer === "entrypoints")
    return "common holds no entrypoints: a screen is a bounded context's, a face's frame is entrypoints/<face>/";
  if (from.layer === "services")
    return "common holds no services: a use case is a bounded context's";
  return undefined;
}

/**
 * Why `from` may not import `specifier`, which resolves to `to` (`null`: a package), or nothing
 * when it may.
 */
export function violationOf(
  from: Place,
  specifier: string,
  to: Place | null,
  /** Only types are imported (`import type`): they decide nothing at run time. */
  how: { typeOnly?: boolean } = {},
): string | undefined {
  if (to === null) {
    if (from.kind !== "context" || from.layer === null) return undefined;
    if (
      PLAIN.has(from.layer) &&
      (REACT.test(specifier) || DRAWING.test(specifier) || SCREENS.test(specifier))
    )
      return `${from.layer}/ is plain logic: it never imports a screen's library (React, web-ui, composer, web-framework but its core)`;
    if (
      from.layer === "components" &&
      how.typeOnly !== true &&
      (COMPOSER.test(specifier) || ROUTER.test(specifier))
    )
      return "a component never decides where things open: no composer, no router";
    return undefined;
  }
  // The application's entrypoints compose everything; nothing imports them back.
  if (to.kind === "entrypoint")
    return from.kind === "entrypoint"
      ? undefined
      : "nothing imports the application's entrypoints";
  if (to.kind !== "context") return undefined;
  // Outside the bounded contexts (the entrypoints, `main.tsx`, a `lib/`): only their doors — its
  // index.ts, or the door of the face it belongs to (`sales/admin.ts` for `entrypoints/admin/`).
  // Another face's door would bring that face's screens into this face's bundle.
  if (from.kind !== "context") {
    if (to.context === "common" || to.index || to.door === "react") return undefined;
    if (to.door !== null) {
      // A module that is neither a face nor a context (a helper, `main.tsx`) opens no face's door:
      // a face that imported it would reach another face's screens through it.
      if (from.kind !== "entrypoint")
        return `a face's door (${to.door}) is opened only by the faces' entrypoints — a module outside them uses «${to.context}» through its index.ts`;
      // The composition root (`entrypoints/app.tsx`, of no face) puts the faces together.
      return from.face === null || to.door === from.face
        ? undefined
        : `the «${from.face}» face enters «${to.context}» by another face's door (${to.door}): by its index.ts or its ${from.face}.ts`;
    }
    return `outside a bounded context, it is used through its doors — its index.ts, or its face's — never its insides («${to.context}»)`;
  }
  if (from.context === "common")
    return to.context === "common" ? undefined : "common never imports a bounded context";
  if (to.context === "common") return undefined;
  // A door of the context: `index.ts` and `react.ts` never re-export a face — what a portal screen
  // defines would reach the site through them —; a face's door re-exports its own face only.
  if (to.context === from.context && from.door !== null && to.layer === "entrypoints") {
    if (from.door === "index" || from.door === "react")
      return `${from.door}.ts never re-exports a face: what it publishes lives in components/ (a face's screens go through its own door, <face>.ts)`;
    if (to.face !== undefined && to.face !== from.door)
      return `${from.door}.ts re-exports another face (${to.face}): a face's door holds its own face only`;
    return undefined;
  }
  if (to.context === from.context) {
    const never = from.layer === null ? undefined : NEVER_OWN[from.layer];
    return to.layer !== null && never?.includes(to.layer) === true
      ? `${from.layer}/ never imports its own ${to.layer}/`
      : undefined;
  }
  // Another context by its doors, where it is used: a file that only re-exports it says nothing.
  if (!to.index && to.door !== "react")
    return `a bounded context never imports another's insides («${to.context}»): only its doors, index.ts or react.ts`;
  if (from.layer === null)
    return `a door never re-exports another bounded context («${to.context}»): it publishes its own`;
  if (INJECTED.includes(from.layer))
    return `${from.layer}/ never names another bounded context («${to.context}»): it is injected (infrastructure/dependencies.ts)`;
  return undefined;
}

/** What a context is and does: another context reaches it injected, never imported. */
const INJECTED: readonly string[] = ["generated", "domain", "adapters", "services"];

function sources(root: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const path = join(root, entry.name);
    if (entry.isDirectory()) found.push(...sources(path));
    else if (SOURCE.test(entry.name) && !entry.name.endsWith(".d.ts")) found.push(path);
  }
  return found;
}

/** What stops the check before it starts: no root, no config, a config that does not parse. */
export class CheckError extends Error {}

type Ts = typeof TS;
type Options = TS.CompilerOptions;

/**
 * The compiler options the application resolves with: its config's, and those of every config it
 * references — Vite writes `files: []` in `tsconfig.json` and keeps its aliases in
 * `tsconfig.app.json`.
 */
function optionsOf(ts: Ts, path: string, seen: Set<string>): Options[] {
  if (seen.has(path)) return [];
  seen.add(path);
  const read = ts.readConfigFile(path, ts.sys.readFile);
  if (read.error !== undefined)
    throw new CheckError(
      `${path}: ${ts.flattenDiagnosticMessageText(read.error.messageText, " ")}`,
    );
  const parsed = ts.parseJsonConfigFileContent(
    read.config,
    ts.sys,
    dirname(path),
    undefined,
    path,
  );
  // «No inputs were found» is what a config of references only says: not an error here.
  const broken = parsed.errors.find(
    (one) => one.category === ts.DiagnosticCategory.Error && one.code !== 18003,
  );
  if (broken !== undefined)
    throw new CheckError(
      `${path}: ${ts.flattenDiagnosticMessageText(broken.messageText, " ")}`,
    );
  return [
    parsed.options,
    ...(parsed.projectReferences ?? []).flatMap((one) =>
      optionsOf(ts, ts.resolveProjectReferencePath(one), seen),
    ),
  ];
}

/** A style, an image, a font, data: what a bundler loads and TypeScript does not resolve. */
const ASSET =
  /\.(css|scss|sass|less|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|json|md|mdx)(\?.*)?$/;

/** `@acme/ventas`, `ventas` — a package named whole, never a path inside it. */
const BARE = /^(@[^/]+\/)?[^/.@][^/]*$/;

/**
 * Every import under `root` that breaks a rule, resolved by the application's own TypeScript and
 * `tsconfig` (its path aliases and its references included). An alias that does not resolve is a
 * break too — read as a package it would switch every rule off.
 */
export async function checkImports(
  root: string,
  options: { tsconfig?: string } = {},
): Promise<Violation[]> {
  if (!existsSync(root))
    throw new CheckError(
      `${root} does not exist: say where the application's code is (--root)`,
    );
  const { default: ts } = await import("typescript");
  if (options.tsconfig !== undefined && !ts.sys.fileExists(options.tsconfig))
    throw new CheckError(`${options.tsconfig} does not exist`);
  const configPath = options.tsconfig ?? ts.findConfigFile(root, ts.sys.fileExists);
  const compilers = configPath === undefined ? [{}] : optionsOf(ts, configPath, new Set());
  const aliases = compilers
    .flatMap((one) => Object.keys(one.paths ?? {}))
    .map((pattern) => pattern.replace(/\*.*$/, ""))
    .filter((prefix) => prefix !== "");
  const own = (path: string) => {
    const from = relative(root, path);
    return !from.startsWith("..") && !from.split(sep).includes("node_modules");
  };
  const violations: Violation[] = [];
  for (const file of sources(root)) {
    const name = relative(root, file).split(sep).join("/");
    const from = placeOf(name);
    const source = readFileSync(file, "utf8");
    // What a file imports only as types (`import type { … } from "x"`): a type opens nothing.
    const asValues = new Set(
      [
        ...source.matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?from\s+["']([^"']+)["']/gms),
      ].map((m) => m[1]!),
    );
    const typeOnly = new Set(
      [...source.matchAll(/^import type [^;]*?from\s+["']([^"']+)["']/gms)]
        .map((m) => m[1]!)
        .filter((specifier) => !asValues.has(specifier)),
    );
    const misplaced = placeViolationOf(from);
    if (misplaced !== undefined) violations.push({ file: name, imports: "", why: misplaced });
    for (const { fileName: specifier } of ts.preProcessFile(source, true, true)
      .importedFiles) {
      if (ASSET.test(specifier)) continue;
      // The first config that finds it inside the application, else any that finds it.
      let resolved: TS.ResolvedModuleFull | undefined;
      for (const compiler of compilers) {
        const found = ts.resolveModuleName(specifier, file, compiler, ts.sys).resolvedModule;
        if (found === undefined) continue;
        resolved ??= found;
        if (own(found.resolvedFileName)) {
          resolved = found;
          break;
        }
      }
      if (resolved === undefined && aliases.some((prefix) => specifier.startsWith(prefix))) {
        violations.push({
          file: name,
          imports: specifier,
          why: "it does not resolve: an alias of the application that no tsconfig finds",
        });
        continue;
      }
      const inside = resolved !== undefined && own(resolved.resolvedFileName);
      let to: Place | null = inside
        ? placeOf(relative(root, resolved!.resolvedFileName).split(sep).join("/"))
        : specifier.startsWith(".")
          ? { kind: "other" }
          : null;
      // A bounded context that is a package, named whole (`@acme/ventas`): its index.
      if (to?.kind === "context" && BARE.test(specifier)) to = { ...to, index: true };
      const why = violationOf(from, specifier, to, { typeOnly: typeOnly.has(specifier) });
      if (why !== undefined) violations.push({ file: name, imports: specifier, why });
    }
  }
  return violations;
}
