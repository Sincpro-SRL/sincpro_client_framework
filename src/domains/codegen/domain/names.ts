import type {
  Metamodel,
  Operation,
  Schema,
} from "@sincpro/client-framework/domains/codegen/domain/metamodel";

/**
 * How the generator names what the server names: a TypeScript identifier for a class, a method
 * for an operation, a value for an entity, the key the workspace refers to an entity by.
 *
 * Context: every name here is derived, the same way every time, from what the contract already
 * says — never chosen — so regenerating never renames by itself. Two things that come out with
 * one name are refused by whoever writes them, naming both (`claimed`): a silent rename would
 * break whoever imported the first.
 */

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/**
 * What a generated file imports, built in parts. The build rewrites this package's own
 * specifiers to relative paths (`tsc-alias`), and it reads `from "…"` inside a string too: written
 * whole, the generated files came out importing `"../index.js"` and `"./domain.js"`.
 */
export const FRAMEWORK = ["@sincpro", "client-framework"].join("/");

/** The door of one of its parts: `server` → `@sincpro/client-framework/server`. */
export function doorOf(part: string): string {
  return [FRAMEWORK, part].join("/");
}

/**
 * Where `generate` writes each layer of a bounded context, from its folder: the domain's types
 * (`models.ts`, `commands.ts`, `events.ts`, `index.ts`) and their structures (`metas.ts`), and the
 * adapters over the service's wire (`client.ts`, `entities.ts`) — each beside the code of its layer,
 * as the backend lays it out.
 */
export const GENERATED_DOMAIN = ["domain", "generated"].join("/");
export const GENERATED_ADAPTERS = ["adapters", "generated"].join("/");

/** What a generated adapter imports the domain's types from: `../../domain/generated/index`. */
export const DOMAIN_MODULE = ["..", "..", GENERATED_DOMAIN, "index"].join("/");

/** What the generated entities import their structures from: what a datum is belongs to the domain. */
export const METAS_MODULE = ["..", "..", GENERATED_DOMAIN, "metas"].join("/");

/** What the generated entities import their operations from: the client beside them. */
export const CLIENT_MODULE = [".", "client"].join("/");

/** A file of `domain/generated/` as its sibling imports it: `models` → `./models`. */
export function siblingOf(file: string): string {
  return [".", file].join("/");
}

/** A name of the server's as a TypeScript identifier: `shop__orders__Line` stays, `-` is `_`. */
export function identifierOf(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9_$]/g, "_");
  return /^[0-9]/.test(cleaned) ? `_${cleaned}` : cleaned;
}

/** A property key as TypeScript writes it: bare when it can be, quoted otherwise. */
export function keyOf(name: string): string {
  return IDENTIFIER.test(name) ? name : JSON.stringify(name);
}

export function sorted<V>(record: Readonly<Record<string, V>>): [string, V][] {
  return Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/** `{ Issue: "issue_id" }`: a record of texts as TypeScript writes it, keys sorted. */
export function recordLiteral(record: Readonly<Record<string, string>>): string {
  const entries = sorted(record).map(
    ([key, value]) => `${keyOf(key)}: ${JSON.stringify(value)}`,
  );
  return entries.length === 0 ? "{}" : `{ ${entries.join(", ")} }`;
}

/** The bounded context's own name: what every operation's identity starts with. */
export function contextOf(metamodel: Metamodel): string {
  const name = metamodel.bounded_context;
  if (name === undefined) throw new Error("the contract names no bounded context");
  return name;
}

/** What a client names the context by: its `alias`, else its own name. */
export function aliasOf(metamodel: Metamodel): string {
  return metamodel.alias ?? contextOf(metamodel);
}

/** A model the contract names is an entity when it has an identity; else a value it holds. */
export function isEntity(metamodel: Metamodel, model: string): boolean {
  return metamodel.models[model]?.["x-sincpro"]?.identity !== undefined;
}

/** The models that are entities, by name. */
export function entityModelsOf(metamodel: Metamodel): string[] {
  return sorted(metamodel.models)
    .map(([model]) => model)
    .filter((model) => isEntity(metamodel, model));
}

/** What the entity of a model is called: `ProjectEvent` → `projectEventEntity`. */
export function entityNameOf(model: string): string {
  return `${groupNameOf(model)}Entity`;
}

/** What the structure of a model is called: `ProjectEvent` → `projectEventMeta`. */
export function metaNameOf(model: string): string {
  return `${groupNameOf(model)}Meta`;
}

/** An operation's name in its context: its identity without `<bounded_context>.`. */
export function localOf(metamodel: Metamodel, identity: string): string {
  const prefix = `${contextOf(metamodel)}.`;
  return identifierOf(identity.startsWith(prefix) ? identity.slice(prefix.length) : identity);
}

const ANSWERS = new WeakMap<Metamodel, ReadonlyMap<string, string>>();

/** The output's own name, when it has one a TypeScript type can take. */
function titleOf(output: Schema | null): string | undefined {
  if (output === null || output.$ref !== undefined) return undefined;
  const title = output.title;
  return typeof title === "string" && /^[A-Za-z_$][\w$]*$/.test(title) ? title : undefined;
}

function answersOf(metamodel: Metamodel): ReadonlyMap<string, string> {
  const operations = Object.entries(metamodel.operations);
  const taken = new Set([
    ...Object.keys(metamodel.models).map(identifierOf),
    ...Object.keys(metamodel.$defs ?? {}).map(identifierOf),
  ]);
  for (const [identity] of operations) {
    const local = localOf(metamodel, identity);
    taken.add(local);
    taken.add(`${local}Answer`);
  }
  // A title is one type when every output that carries it is the same schema — the backend
  // answering two Commands with one Response class; two different schemas under one title are
  // two types, and neither takes the name.
  const shapes = new Map<string, Set<string>>();
  for (const [, operation] of operations) {
    const title = titleOf(operation.output);
    if (title === undefined) continue;
    const seen = shapes.get(title) ?? new Set<string>();
    seen.add(JSON.stringify(operation.output));
    shapes.set(title, seen);
  }
  const names = new Map<string, string>();
  for (const [identity, operation] of operations) {
    const title = titleOf(operation.output);
    if (title !== undefined && shapes.get(title)?.size === 1 && !taken.has(title))
      names.set(identity, title);
  }
  return names;
}

/**
 * What an operation's answer is called: the backend's own name for it — its output's title,
 * `ResponseCancelIssue` — when that name is one type (every output with it is the same schema)
 * and no other type has it; `<Name>Answer` when the output has no name of its own (a model, a
 * list) or two different shapes share it. A new operation answering with the same Response keeps
 * the name: regenerating never renames by itself.
 *
 * Context: the ubiquitous language. The backend writes `CommandCancelIssue` → `ResponseCancelIssue`,
 * and a client that calls it `CommandCancelIssueAnswer` makes a person learn two words for one
 * thing.
 */
export function answerOf(metamodel: Metamodel, identity: string): string {
  let known = ANSWERS.get(metamodel);
  if (known === undefined) {
    known = answersOf(metamodel);
    ANSWERS.set(metamodel, known);
  }
  return known.get(identity) ?? `${localOf(metamodel, identity)}Answer`;
}

/** The method an operation is called by: `CommandSendIssue` → `sendIssue`. */
export function methodOf(local: string): string {
  const bare = local.replace(/^(Command|Query)(?=[A-Z])/, "");
  return `${bare.charAt(0).toLowerCase()}${bare.slice(1)}`;
}

/** `Issue` → `issues`, `ProjectEvent` → `projectEvents`, `Policy` → `policies`. */
export function pluralOf(name: string): string {
  const value = `${name.charAt(0).toLowerCase()}${name.slice(1)}`;
  if (/[^aeiou]y$/.test(value)) return `${value.slice(0, -1)}ies`;
  if (/(s|x|z|ch|sh)$/.test(value)) return `${value}es`;
  return `${value}s`;
}

/** A JSDoc block, or nothing: the paragraphs given, each one kept. */
export function docOf(lines: readonly (string | null | undefined)[], pad: string): string {
  const text = lines
    .filter((one): one is string => typeof one === "string" && one.trim() !== "")
    .join("\n\n")
    .replace(/\*\//g, "*\\/")
    .trim();
  if (text === "") return "";
  const parts = text.split("\n");
  if (parts.length === 1) return `${pad}/** ${parts[0]} */\n`;
  const body = parts.map((one) => `${pad} *${one === "" ? "" : ` ${one}`}`).join("\n");
  return `${pad}/**\n${body}\n${pad} */\n`;
}

/** The first lines of every generated file: what it is, where it came from, not to edit it. */
export function headerOf(what: string, metamodel: Metamodel): string {
  const alias = aliasOf(metamodel);
  const own = contextOf(metamodel);
  return [
    `// ${what} of «${alias}»${alias === own ? "" : ` (${own})`}, generated by @sincpro/client-framework.`,
    `// Version ${metamodel.version}.`,
    `// Do not edit: regenerate it (\`sincpro-client generate\`).`,
  ].join("\n");
}

/** What a deprecated operation says: since when it goes and what replaces it. */
export function deprecationOf(
  metamodel: Metamodel,
  operation: { deprecated?: boolean; sunset?: string | null; replacement?: string | null },
): string | undefined {
  if (operation.deprecated !== true) return undefined;
  const sunset = operation.sunset ? ` It stops being served on ${operation.sunset}.` : "";
  const replacement = operation.replacement
    ? ` Use \`${localOf(metamodel, operation.replacement)}\`.`
    : "";
  return `@deprecated${sunset}${replacement}`;
}

/** Refuses a second thing under a name already given, naming both. */
export function claimed(): (name: string, by: string) => void {
  const named = new Map<string, string>();
  return (name, by) => {
    const before = named.get(name);
    if (before !== undefined)
      throw new Error(`${by} and ${before} are both "${name}" in TypeScript: rename one`);
    named.set(name, by);
  };
}

/**
 * The one entity a read belongs to: its only entity, or — when it concerns several — the one
 * whose model its answer carries. `undefined` when that still leaves more than one.
 */
export function ownerOf(metamodel: Metamodel, operation: Operation): string | undefined {
  if (operation.entities.length === 1) return operation.entities[0];
  const answer = JSON.stringify(operation.output ?? {});
  const carried = operation.entities.filter(
    (one) => one in metamodel.models && answer.includes(`"#/models/${one}"`),
  );
  return carried.length === 1 ? carried[0] : undefined;
}

/** `Issue` → `issue`: how the API names an entity's group. */
export function groupNameOf(model: string): string {
  const name = identifierOf(model);
  return `${name.charAt(0).toLowerCase()}${name.slice(1)}`;
}

/**
 * The method an operation is called by in its entity's group: its name without the entity's —
 * `CommandCancelIssue` → `cancel`, `CommandListIssues` → `list`, `CommandAprobarInscripcion` →
 * `aprobar` —, the whole name when the entity's is not a word of it.
 */
export function memberOf(local: string, model: string): string {
  const bare = local.replace(/^(Command|Query)(?=[A-Z])/, "");
  const name = identifierOf(model);
  const plural = pluralOf(name);
  const words = [
    ...new Set([
      `${name}es`,
      `${name}s`,
      `${plural.charAt(0).toUpperCase()}${plural.slice(1)}`,
    ]),
  ]
    .sort((a, b) => b.length - a.length)
    .concat(name);
  for (const word of words) {
    const stripped = bare.replace(new RegExp(`${word}(?=[A-Z0-9_]|$)`), "");
    if (stripped !== bare && stripped !== "") return methodOf(stripped);
  }
  return methodOf(bare);
}

/** The entities whose target field holds a list of keys (`list[EntityID[Order]]`), not one. */
export function manyOf(operation: Operation): string[] {
  return Object.entries(operation.targets)
    .filter(([, field]) => {
      const schema = operation.input.properties?.[field];
      const held = schema?.anyOf?.find((one) => one.type !== "null") ?? schema;
      return held?.type === "array";
    })
    .map(([model]) => model)
    .sort();
}
