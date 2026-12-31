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
 * | any layer         | another bounded context's insides — only its entrypoints, where used  |
 * | entrypoints/ root | a bounded context's insides — only its entrypoints (and `common`)      |
 * | entrypoints/<face>| another face's screens: a context's `entrypoints/<face>/` is its own   |
 * | a context's root  | any file: what it opens to the outside is in its `entrypoints/`        |
 * | any `index.*`     | logic: only `export … from` — it names, it never declares or runs      |
 * | services          | a service of an operation that `services/index` does not load          |
 * | components/lib/   | anything: a rule is domain/, a constant constants/, composition templates/ |
 * | components/atoms/ | a context: its domain, services, adapters, hooks, or a higher level    |
 * | components/molecules/ | another molecule or an organism: one that composes is an organism   |
 *
 * A context is entered by its `entrypoints/`, as sincpro_framework's are: `entrypoints/index.ts`
 * — the bounded context itself: its entities, its Commands, its types —, `entrypoints/react.ts` —
 * what other contexts and faces embed — and `entrypoints/<face>/` — what one face of the
 * application (`admin`, `sitio`, `portal`) draws of it, entered by that face only, so another
 * face's screens never reach its bundle: the public site does not load the back office's. Its root
 * holds no file: a door there only re-exported what `entrypoints/` already is.
 *
 * `components/` is atomic design: an atom has no context, only props — the application's own on
 * top of web-ui's —; a molecule is one piece coupled to its context (its domain, its Commands,
 * the bus), even when it executes something; an organism orchestrates molecules; a template is a
 * root and its layout. What a level imports says which it is, so a piece in the wrong one is
 * caught by its imports alone.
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

/** A level of `components/`, by atomic design. */
export type Level = "atoms" | "molecules" | "organisms" | "templates";

const LEVELS: ReadonlySet<string> = new Set(["atoms", "molecules", "organisms", "templates"]);

/** Where a file is in the application's tree. */
export type Place =
  | {
      kind: "context";
      context: string;
      layer: string | null;
      index: boolean;
      /** One of the context's doors to everyone: `entrypoints/index` or `entrypoints/react`. */
      door: "index" | "react" | null;
      /** Inside its `entrypoints/<face>/`: that face — the door its face alone enters by. */
      face?: string;
      /** A file in the context's root, where nothing is written. */
      root?: true;
      /** Inside a `lib/` folder of its layer — a drawer that says nothing of what it holds. */
      lib?: true;
      /** Its level in `components/` — atomic design: `atoms`, `molecules`, `organisms`, `templates`. */
      level?: Level;
      /** Inside `components/hooks/`. */
      hooks?: true;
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
  const named =
    first === "entrypoints" && inside.length === 2 ? inside[1]!.replace(SOURCE, "") : "";
  const door = named === "index" || named === "react" ? named : null;
  const face = first === "entrypoints" && inside.length > 2 ? inside[1] : undefined;
  return {
    kind: "context",
    context,
    layer: LAYERS.has(first) ? first : null,
    index: door === "index",
    door,
    ...(face === undefined ? {} : { face }),
    ...(inside.length === 1 ? { root: true as const } : {}),
    ...(inside[1] === "lib" && inside.length > 2 ? { lib: true as const } : {}),
    ...(first === "components" && inside.length > 2 && LEVELS.has(inside[1]!)
      ? { level: inside[1] as Level }
      : {}),
    ...(first === "components" && inside[1] === "hooks" && inside.length > 2
      ? { hooks: true as const }
      : {}),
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
  if (from.kind !== "context") return undefined;
  if (from.root === true && from.context !== "common")
    return "a bounded context's root holds no file: it is entered by its entrypoints/ — index.ts, react.ts, <face>/";
  if (from.layer === "components" && from.lib === true)
    return "components/ holds no lib/: a rule goes to domain/, a constant to components/constants/, composition to components/templates/, the browser's IO to infrastructure/";
  if (from.context !== "common") return undefined;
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
  // Outside the bounded contexts (the entrypoints, `main.tsx`, a `lib/`): only their entrypoints —
  // `entrypoints/index.ts`, `entrypoints/react.ts`, or the face's own `entrypoints/<face>/`.
  // Another face's would bring that face's screens into this face's bundle.
  if (from.kind !== "context") {
    if (to.context === "common" || to.door !== null) return undefined;
    if (to.face !== undefined) {
      // A module that is neither a face nor a context (a helper, `main.tsx`) opens no face: a face
      // that imported it would reach another face's screens through it.
      if (from.kind !== "entrypoint")
        return `a context's entrypoints/${to.face}/ is entered only by the ${to.face} face — a module outside the faces uses «${to.context}» through its entrypoints/index.ts`;
      // The composition root (`entrypoints/app.tsx`, of no face) puts the faces together.
      return from.face === null || to.face === from.face
        ? undefined
        : `the «${from.face}» face enters «${to.context}» by another face's entrypoints (${to.face}): by its entrypoints/index.ts or its entrypoints/${from.face}/`;
    }
    return `outside a bounded context, it is entered by its entrypoints — index.ts, react.ts, or the face's own — never its insides («${to.context}»)`;
  }
  // The level of a component is read by what it imports, in its own context and in common.
  if (from.level === "atoms" && to.context !== from.context && to.context !== "common")
    return `an atom has no context, only props: it never imports a bounded context («${to.context}») — coupled to one, it is a molecule`;
  if (from.level !== undefined && (to.context === from.context || to.context === "common")) {
    const said = levelViolationOf(from.level, to);
    if (said !== undefined) return said;
  }
  if (from.context === "common")
    return to.context === "common" ? undefined : "common never imports a bounded context";
  if (to.context === "common") return undefined;
  // A door to everyone never re-exports a face — what a portal screen defines would reach the
  // site through it —; one face's screens never import another face's.
  if (to.context === from.context && to.face !== undefined && from.layer === "entrypoints") {
    if (from.door !== null)
      return `entrypoints/${from.door}.ts never re-exports a face: what it publishes lives in components/ (a face's screens are its entrypoints/<face>/)`;
    if (from.face !== undefined && from.face !== to.face)
      return `entrypoints/${from.face}/ imports another face's screens (${to.face}): what both draw lives in components/`;
    return undefined;
  }
  if (to.context === from.context) {
    const never = from.layer === null ? undefined : NEVER_OWN[from.layer];
    return to.layer !== null && never?.includes(to.layer) === true
      ? `${from.layer}/ never imports its own ${to.layer}/`
      : undefined;
  }
  // Another context by its entrypoints, where it is used: a file that only re-exports it says nothing.
  if (to.door === null)
    return `a bounded context never imports another's insides («${to.context}»): only its entrypoints/index.ts or entrypoints/react.ts`;
  if (from.door !== null || from.root === true)
    return `a door never re-exports another bounded context («${to.context}»): it publishes its own`;
  if (from.layer !== null && INJECTED.includes(from.layer))
    return `${from.layer}/ never names another bounded context («${to.context}»): it is injected (infrastructure/dependencies.ts)`;
  return undefined;
}

/** What a context's layer an atom never imports: an atom has no context, only props. */
const CONTEXT_LAYERS: ReadonlySet<string> = new Set([
  "generated",
  "domain",
  "adapters",
  "services",
  "entrypoints",
]);

/** What each level of `components/` never imports of the others (its own context's or common's). */
const NEVER_LEVEL: Readonly<Record<Level, readonly string[]>> = {
  atoms: ["molecules", "organisms", "templates", "hooks"],
  // A template's Context API is read below it (`useSession`): importing one says nothing of a level.
  molecules: ["molecules", "organisms"],
  organisms: [],
  templates: [],
};

/** Why a piece of `components/` is in the wrong level, by what it imports — or nothing. */
function levelViolationOf(level: Level, to: Place & { kind: "context" }): string | undefined {
  if (level === "atoms" && to.layer !== null && CONTEXT_LAYERS.has(to.layer))
    return `an atom has no context, only props: it never imports a context's ${to.layer}/ — coupled to one, it is a molecule`;
  if (to.layer !== "components") return undefined;
  const into = to.level ?? (to.hooks === true ? "hooks" : undefined);
  if (into === undefined || !NEVER_LEVEL[level].includes(into)) return undefined;
  if (level === "atoms")
    return `an atom never imports components/${into}/: it has no context — what composes or reads is a molecule or an organism`;
  return `a molecule never imports components/${into}/: one that composes others is an organism`;
}

/** An index file, in any of the languages a source is written in. */
const INDEX = /(^|\/)index\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

/**
 * Why an index file holds more than exports, or nothing: an index names what its folder offers —
 * `export … from`, `export * as ns from` —; it never declares, computes or runs anything, not
 * even an import for its effect (a service registers itself when its Command is exported).
 */
export function indexViolationOf(ts: Ts, name: string, source: string): string | undefined {
  if (!INDEX.test(name) || name.endsWith(".d.ts")) return undefined;
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, false);
  const logic = file.statements.find(
    (one) => !(ts.isExportDeclaration(one) && one.moduleSpecifier !== undefined),
  );
  return logic === undefined
    ? undefined
    : `an index never holds logic — only \`export … from\` (line ${file.getLineAndCharacterOfPosition(logic.getStart(file)).line + 1}): what it declares lives in a file of its own`;
}

/** A service registered for an operation of the contract: `feature(operations.CommandX`, or a list. */
const FOR_AN_OPERATION = /\.(?:feature|appService)\(\s*\[?\s*operations\./;

/** A bounded context's folder, its `services/` index, and what each file there loads. */
type Loading = {
  readonly registers: ReadonlySet<string>;
  readonly loads: ReadonlyMap<string, readonly string[]>;
};

/**
 * The services registered for an operation that their `services/index` does not load:
 *
 *     services/index.ts               export { CancelIssue } from "./issue/cancel.feature"
 *     services/issue/cancel.feature   ->  loaded
 *     services/issue/send.feature     ->  not loaded: said
 *
 * Context: a use case with a Command of the application is loaded by whoever names the Command. One
 * for an operation of the contract is asked by the operation, which the server answers when nobody
 * else is registered: a service nobody loaded would be skipped in silence, and its rule with it.
 */
function unloadedServices({ registers, loads }: Loading): string[] {
  return [...registers].filter((file) => {
    const services = /^(.*\/services\/|services\/)/.exec(file)?.[0] ?? "";
    const pending = [...loads.keys()].filter(
      (one) =>
        one.startsWith(services) &&
        INDEX.test(one) &&
        !one.slice(services.length).includes("/"),
    );
    const loaded = new Set(pending);
    for (const one of pending)
      for (const next of loads.get(one) ?? [])
        if (!loaded.has(next)) {
          loaded.add(next);
          pending.push(next);
        }
    return !loaded.has(file);
  });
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
  const registers = new Set<string>();
  const loads = new Map<string, string[]>();
  for (const file of sources(root)) {
    const name = relative(root, file).split(sep).join("/");
    const from = placeOf(name);
    const source = readFileSync(file, "utf8");
    const loaded: string[] = [];
    loads.set(name, loaded);
    if (from.kind === "context" && from.layer === "services" && FOR_AN_OPERATION.test(source))
      registers.add(name);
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
    // Named for its types alone, in an import or a re-export: it is not loaded.
    const typesAlone = new Set(
      [...source.matchAll(/^(?:import|export)\s+type\b[^;]*?from\s+["']([^"']+)["']/gms)]
        .map((m) => m[1]!)
        .filter((specifier) => !asValues.has(specifier)),
    );
    const misplaced = placeViolationOf(from);
    if (misplaced !== undefined) violations.push({ file: name, imports: "", why: misplaced });
    const logic = indexViolationOf(ts, name, source);
    if (logic !== undefined) violations.push({ file: name, imports: "", why: logic });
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
      if (inside && !typesAlone.has(specifier))
        loaded.push(relative(root, resolved!.resolvedFileName).split(sep).join("/"));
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
  for (const file of unloadedServices({ registers, loads }))
    violations.push({
      file,
      imports: "",
      why: "it registers a service for an operation and services/index does not load it: the server would answer in its place — export it from services/index",
    });
  return violations;
}
