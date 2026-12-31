import type {
  EventDescription,
  Metamodel,
  Operation,
  Schema,
} from "@sincpro/client-framework/domains/codegen/domain/metamodel";
import {
  aliasOf,
  answerOf,
  claimed,
  contextOf,
  deprecationOf,
  docOf,
  headerOf,
  identifierOf,
  keyOf,
  localOf,
  siblingOf,
  sorted,
} from "@sincpro/client-framework/domains/codegen/domain/names";

/**
 * The domain of a bounded context as TypeScript, out of the contract sincpro_framework exports —
 * written in the files of `domain/generated/`, one per kind of thing, as the backend keeps them
 * apart:
 *
 *     models.ts      its entities and value objects — the domain's own words
 *     commands.ts    every operation's Command and Response, and the `<Name>Input` a caller
 *                    sends — the application layer's
 *     events.ts      its domain events and `DomainEvent`, their union — the facts (only when the
 *                    contract carries them)
 *     index.ts       the three, re-exported: what the adapters and an application import
 *
 * Only types — nothing in them runs.
 *
 * Context: types, never classes. The wire is JSON, and a type says exactly what it holds — a
 * decimal as text, a page as `{items, count, cursor}` —, where a class would claim more unless
 * every field had a reader. And the local bus routes by class: a generated class extending
 * `Command` could be registered and executed locally, the confusion between a remote operation
 * and a local use case this package keeps apart. Events read best as a union narrowed by `name`.
 *
 * Context: the files are a snapshot for whoever writes code — a person, or an agent reading the
 * repository —, never the truth at runtime: the transport keeps reading the live definition and
 * revalidates it by `model_version`. So they are written the same way for the same contract
 * (every key sorted, byte for byte, which is what `make verify-client` compares) and never
 * edited; an application extends a type by composition (`Wire & {…}`).
 *
 * A shared definition goes with the first kind that names it — the models, then the operations,
 * then the events —, and a file that names one written elsewhere imports it from there. Every
 * name is claimed once across the files: `index.ts` re-exports them side by side.
 *
 * criteria's grammar comes with every metamodel (`$defs.Criteria`); `@sincpro/criteria` already
 * types it, so it is imported, never written a second time. So is a text whose `format` this
 * package types: a ref to a record of any bounded context (`format: "entity-ref"`) is an
 * `EntityRef`, never a bare `string`.
 *
 *     domainFilesOf(JSON.parse(readFileSync("project.contract.json", "utf8")))
 *       -> { "models.ts": "…", "commands.ts": "…", "index.ts": "…" }
 */

const MODELS = "#/models/";
const DEFINITIONS = "#/$defs/";
/** A shared definition a package of the stack already types: imported, never written again. */
const IMPORTED: Readonly<Record<string, { name: string; from: string }>> = {
  Bucket: { name: "Bucket", from: "@sincpro/criteria" },
  Criteria: { name: "Criteria", from: "@sincpro/criteria" },
  Download: { name: "Download", from: "@sincpro/client-framework" },
  EntityCollection: { name: "EntityCollection", from: "@sincpro/client-framework" },
};
/** A text whose `format` a package of the stack already types — the backend's `EntityRef`,
 *  `bounded_context.Entity:key` —: the field is that type, imported. */
const FORMATS: Readonly<Record<string, { name: string; from: string }>> = {
  "entity-ref": { name: "EntityRef", from: "@sincpro/client-framework" },
};
/** Everything a file may import from the stack, by the name it imports. */
const STACK: ReadonlyMap<string, { name: string; from: string }> = new Map(
  [...Object.values(IMPORTED), ...Object.values(FORMATS)].map((one) => [one.name, one]),
);
/** A relation that holds several records: a reading answers it as a page of them. */
const TO_MANY = new Set(["one2many", "many2many"]);
/** The field types whose value is the record itself, not a key that names it. */
const RELATIONAL = new Set(["many2one", "one2many", "many2many", "embedded"]);
/** A related record: in an answer only when the read expands it. */
const EXPANDED = new Set(["many2one", "one2many", "many2many"]);
const SIMPLE_TYPE = /^[A-Za-z0-9_$.]+$/;

function union(members: readonly string[]): string {
  const distinct = [...new Set(members)];
  if (distinct.includes("unknown")) return "unknown";
  return distinct.join(" | ");
}

function arrayOf(item: string): string {
  return SIMPLE_TYPE.test(item) ? `${item}[]` : `Array<${item}>`;
}

/** Whose record a key names — `EntityID[Customer]` on the server —, said where it is written. */
function keyNote(schema: Schema): string | undefined {
  const said = schema["x-sincpro"];
  if (said?.relation == null || RELATIONAL.has(said.type ?? "")) return undefined;
  return `The key of a \`${said.relation}\`.`;
}

/** What a reference names, and what a rendering reaches — so its file writes it or imports it. */
type Scope = {
  refer: (ref: string) => string;
  /** The shared definitions it names. */
  reached: Set<string>;
  /** What a package of the stack already types (`Criteria`, `EntityRef`), by the name imported. */
  imports: Set<string>;
  /** The models it names as records: written in `models.ts`. */
  models: Set<string>;
  /** The models written in an operation's body, each typed as its `<Name>Input`. */
  inputs: Set<string>;
};

/**
 * What each reference of a rendering names. `input`: the rendering is what a caller SENDS — an
 * operation's input —, so a model there is its `<Name>Input`, whose fields follow the contract's
 * `required`, not the record a read answers whole.
 */
function scopeOf(metamodel: Metamodel, shared?: Scope, input = false): Scope {
  const definitions = metamodel.$defs ?? {};
  const scope: Scope = {
    reached: shared?.reached ?? new Set(),
    imports: shared?.imports ?? new Set(),
    models: shared?.models ?? new Set(),
    inputs: shared?.inputs ?? new Set(),
    refer: (ref) => {
      const model = ref.startsWith(MODELS);
      if (!model && !ref.startsWith(DEFINITIONS))
        throw new Error(`"${ref}" points outside the metamodel of ${contextOf(metamodel)}`);
      const name = ref.slice(model ? MODELS.length : DEFINITIONS.length);
      // A model's own contract names a related model as a definition (`#/$defs/Run`).
      if (model || name in metamodel.models) {
        if (!(name in metamodel.models))
          throw new Error(`"${ref}" names no model of ${contextOf(metamodel)}`);
        if (!input) {
          scope.models.add(name);
          return identifierOf(name);
        }
        scope.inputs.add(name);
        return `${identifierOf(name)}Input`;
      }
      const imported = IMPORTED[name];
      if (imported !== undefined) {
        scope.imports.add(name);
        return imported.name;
      }
      if (!(name in definitions))
        throw new Error(`"${ref}" names no definition of ${contextOf(metamodel)}`);
      scope.reached.add(name);
      return identifierOf(name);
    },
  };
  return scope;
}

/**
 * Whether a property may be absent. In a record a model describes, every field comes but a
 * related record, which comes only when the read expands it: the server writes the whole record,
 * and its contract lists as required only what has no default (most fields have one). Anywhere
 * else — an operation's input or answer, a shared definition — `required` says it.
 */
function optional(name: string, property: Schema, schema: Schema, record: boolean): boolean {
  if (record) return EXPANDED.has(property["x-sincpro"]?.type ?? "");
  return !(schema.required ?? []).includes(name);
}

/** The records a to-many holds, when `property` is one: the `items` of the collection a reading
 *  answers (`{items, count, cursor}`). */
function heldRecords(property: Schema): Schema | undefined {
  if (!TO_MANY.has(property["x-sincpro"]?.type ?? "")) return undefined;
  const held = property.properties?.["items"];
  return held?.type === "array" ? held.items : undefined;
}

/**
 * A property's TypeScript. A to-many inside a record is an `EntityCollection` of its records —
 * a page with its count and cursor, as the read answers it — never an array, which would say the
 * page is all there is.
 */
function propertyTypeOf(
  property: Schema,
  scope: Scope,
  depth: number,
  record: boolean,
): string {
  const records = record ? heldRecords(property) : undefined;
  if (records === undefined) return typeOf(property, scope, depth, record);
  scope.imports.add("EntityCollection");
  return `EntityCollection<${typeOf(records, scope, depth, record)}>`;
}

function objectOf(schema: Schema, scope: Scope, depth: number, record: boolean): string {
  const properties = sorted(schema.properties ?? {});
  if (properties.length === 0) {
    const extra = schema.additionalProperties;
    if (extra === false) return "Record<string, never>";
    const value =
      extra === undefined || extra === true ? "unknown" : typeOf(extra, scope, depth, record);
    return `Record<string, ${value}>`;
  }
  const pad = "  ".repeat(depth + 1);
  const lines = properties.map(([name, property]) => {
    const doc = docOf([property.description, keyNote(property)], pad);
    const mark = optional(name, property, schema, record) ? "?" : "";
    return `${doc}${pad}${keyOf(name)}${mark}: ${propertyTypeOf(property, scope, depth + 1, record)};`;
  });
  return `{\n${lines.join("\n")}\n${"  ".repeat(depth)}}`;
}

/** The TypeScript of `schema`; `record` when it is (inside) a record a model describes. */
function typeOf(schema: Schema, scope: Scope, depth: number, record: boolean): string {
  if (schema.$ref !== undefined) return scope.refer(schema.$ref);
  const options = schema.anyOf ?? schema.oneOf;
  if (options !== undefined)
    return union(options.map((one) => typeOf(one, scope, depth, record)));
  if ("const" in schema) return JSON.stringify(schema.const);
  if (schema.enum !== undefined) return union(schema.enum.map((one) => JSON.stringify(one)));
  const types = typeof schema.type === "string" ? [schema.type] : (schema.type ?? []);
  if (types.length > 1)
    return union(types.map((one) => typeOf({ ...schema, type: one }, scope, depth, record)));
  switch (types[0]) {
    case "string": {
      const typed = schema.format === undefined ? undefined : FORMATS[schema.format];
      if (typed === undefined) return "string";
      scope.imports.add(typed.name);
      return typed.name;
    }
    case "integer":
    case "number":
      return "number";
    case "boolean":
      return "boolean";
    case "null":
      return "null";
    case "array":
      return arrayOf(
        schema.items === undefined ? "unknown" : typeOf(schema.items, scope, depth, record),
      );
    case "object":
      return objectOf(schema, scope, depth, record);
    default:
      return schema.properties === undefined
        ? "unknown"
        : objectOf(schema, scope, depth, record);
  }
}

/** What a streamed answer is on the client — an export's bytes (`Download`) —, else nothing. */
function streamed(output: Schema, scope: Scope): string | undefined {
  if ((output as Record<string, unknown>)["x-sincpro-streamed"] === undefined)
    return undefined;
  scope.imports.add("Download");
  return "Download";
}

/** What the server says of an operation: its words, then what it is, for whom, on which field. */
function operationDoc(metamodel: Metamodel, local: string, operation: Operation): string {
  const runsOn = sorted(operation.targets).map(
    ([entity, field]) => `\`${entity}\` in \`${field}\``,
  );
  const whose = operation.entities.map((one) => `\`${one}\``).join(", ");
  const facts = [
    `\`${operation.role}\`${whose === "" ? "" : ` of ${whose}`}`,
    operation.query ? "reads only" : undefined,
    operation.dry_run ? "may run dry" : undefined,
    runsOn.length === 0 ? undefined : `its record: ${runsOn.join(", ")}`,
  ].filter((one): one is string => one !== undefined);
  return (
    docOf(
      [operation.description, `${facts.join(" · ")}.`, deprecationOf(metamodel, operation)],
      "",
    ) || `/** ${local} */\n`
  );
}

/** What the server says of an event: its words, then its wire name and who records or hears it. */
function eventDoc(metamodel: Metamodel, name: string, event: EventDescription): string {
  const alias = aliasOf(metamodel);
  const facts = [
    `\`${name}\` on the wire`,
    event.recorded ? `recorded by «${alias}»` : undefined,
    event.handled ? `handled by «${alias}»` : undefined,
  ].filter((one): one is string => one !== undefined);
  return docOf([event.description, `${facts.join(" · ")}.`], "");
}

/**
 * The shared definitions `scope` reaches that no other file writes (`elsewhere`) — and the ones
 * those reach, until none is new —, each as its type, by name.
 */
function definitionsOf(
  metamodel: Metamodel,
  scope: Scope,
  elsewhere: ReadonlySet<string>,
): Map<string, string> {
  const definitions = metamodel.$defs ?? {};
  const written = new Map<string, string>();
  const pending = () =>
    [...scope.reached].filter((name) => !elsewhere.has(name) && !written.has(name));
  for (let next = pending(); next.length > 0; next = pending()) {
    for (const name of next) {
      const schema = definitions[name]!;
      written.set(
        name,
        `${docOf([schema.description], "")}export type ${identifierOf(name)} = ${typeOf(schema, scope, 0, false)};`,
      );
    }
  }
  return written;
}

/**
 * A file's imports: one line per package of the stack, then one per sibling it names something
 * of (`import type { Issue } from "./models"`), each with its names sorted.
 */
function importsOf(
  scope: Scope,
  siblings: readonly (readonly [string, Iterable<string>])[],
): string[] {
  const byPackage = new Map<string, string[]>();
  for (const name of [...scope.imports].sort()) {
    const imported = STACK.get(name)!;
    byPackage.set(imported.from, [...(byPackage.get(imported.from) ?? []), imported.name]);
  }
  const packages = [...byPackage.keys()]
    .sort()
    .map((from) => `import type { ${byPackage.get(from)!.join(", ")} } from "${from}";`);
  const own = siblings.flatMap(([file, names]) => {
    const named = [...new Set([...names].map(identifierOf))].sort();
    return named.length === 0
      ? []
      : [`import type { ${named.join(", ")} } from "${siblingOf(file)}";`];
  });
  return [packages, own].filter((group) => group.length > 0).map((group) => group.join("\n"));
}

/** A file of `domain/generated/`: its header, its imports, then its types. */
function fileOf(
  header: string,
  imports: readonly string[],
  types: readonly string[],
): string {
  return `${[header, ...imports, ...types].join("\n\n")}\n`;
}

/** The written definitions, sorted by name, each name claimed. */
function claimedDefinitions(
  written: ReadonlyMap<string, string>,
  claim: (name: string, by: string) => void,
): string[] {
  return [...written.keys()].sort().map((name) => {
    claim(identifierOf(name), `definition ${name}`);
    return written.get(name)!;
  });
}

/**
 * The TypeScript of every DTO of `metamodel`, as the files of `domain/generated/`, by name.
 *
 * 1. `models.ts`: the models, by name — an entity's contract, a related model by its own name, a
 *    value an entity holds —, and the shared definitions they reach.
 * 2. `commands.ts`: each operation, by its local name (its identity without `<context>.`): its
 *    input as `<Name>` and its answer by the backend's own name for it (`answerOf`: `ResponseX`) —
 *    or as `<Name>Answer` when it has no name. A model an input carries — and the ones it carries,
 *    until none is new — as `<Name>Input`: what a caller sends follows the contract's `required`;
 *    the server fills the rest. Then the definitions only they reach.
 * 3. `events.ts`, when the contract carries events: each one by its class's name (`title`), a
 *    record as it is received — every field present, `name` its wire name as a literal —, and
 *    `DomainEvent`, the union of them all, which a `switch` on `name` narrows. Then the
 *    definitions only they reach.
 * 4. `index.ts`: the files above, re-exported.
 * Final: each file with a header that says where it came from and not to edit it, its imports —
 *    a package of the stack never typed twice (`Criteria`), a sibling's type imported from it —,
 *    then its types, each sorted by name; two of them with one TypeScript name, in any file, are
 *    refused, naming both.
 */
export function domainFilesOf(metamodel: Metamodel): Record<string, string> {
  const claim = claimed();

  // 1. The entities and the values they hold.
  const held = scopeOf(metamodel);
  const models = sorted(metamodel.models).map(([name, schema]) => {
    claim(identifierOf(name), `model ${name}`);
    return `${docOf([schema.description], "")}export type ${identifierOf(name)} = ${typeOf(schema, held, 0, true)};`;
  });
  const heldDefinitions = definitionsOf(metamodel, held, new Set());

  // 2. The operations. A Response two Commands share is written once, under the first that
  //    answers with it.
  const answering = scopeOf(metamodel);
  const sent = scopeOf(metamodel, answering, true);
  const answered = new Set<string>();
  const operations = sorted(metamodel.operations).flatMap(([identity, operation]) => {
    const local = localOf(metamodel, identity);
    const named = answerOf(metamodel, identity);
    claim(local, `operation ${identity}`);
    const answer =
      operation.output === null
        ? "unknown"
        : (streamed(operation.output, answering) ??
          typeOf(operation.output, answering, 0, false));
    const written = [
      `${operationDoc(metamodel, local, operation)}export type ${local} = ${typeOf(operation.input, sent, 0, false)};`,
    ];
    if (!answered.has(named)) {
      answered.add(named);
      claim(named, `the answer of ${identity}`);
      written.push(`/** What \`${local}\` answers. */\nexport type ${named} = ${answer};`);
    }
    return written;
  });

  // 3. The events. An event is a fact received whole: every field is there, as in a record a read
  //    answers. An event whose class is also a model — a context's base event, when a Feature
  //    hears it — is that model's type, narrowed to its own name: one class, one type.
  const heard = scopeOf(metamodel);
  const members: string[] = [];
  const events = sorted(metamodel.events ?? {}).flatMap(([name, event]) => {
    const type = identifierOf(event.title);
    if (event.title in metamodel.models) {
      heard.models.add(event.title);
      members.push(`(${type} & { name: ${JSON.stringify(name)} })`);
      return [];
    }
    claim(type, `event ${name}`);
    members.push(type);
    return [
      `${eventDoc(metamodel, name, event)}export type ${type} = ${typeOf(event.schema, heard, 0, true)};`,
    ];
  });
  if (members.length > 0) {
    claim("DomainEvent", "the union of the domain events");
    events.push(
      `${docOf([`Every domain event of «${aliasOf(metamodel)}» in the contract: a \`switch\` on \`name\` tells which.`], "")}export type DomainEvent =\n${members.map((one) => `  | ${one}`).join("\n")};`,
    );
  }

  // What a caller sends of a model, and the models those carry, until none is new.
  const inputs = new Map<string, string>();
  for (let pending = [...answering.inputs]; pending.length > 0;) {
    for (const name of pending) {
      const schema = metamodel.models[name]!;
      inputs.set(
        name,
        `${docOf([`What a caller sends of a \`${name}\`: what the contract requires; the server fills the rest.`], "")}export type ${identifierOf(name)}Input = ${typeOf(schema, sent, 0, false)};`,
      );
    }
    pending = [...answering.inputs].filter((name) => !inputs.has(name));
  }
  const sentModels = [...inputs.keys()].sort().map((name) => {
    claim(`${identifierOf(name)}Input`, `what a caller sends of model ${name}`);
    return inputs.get(name)!;
  });

  // Each shared definition in the first file that names it: models, operations, events.
  const inModels = new Set(heldDefinitions.keys());
  const operationDefinitions = definitionsOf(metamodel, answering, inModels);
  const inCommands = new Set(operationDefinitions.keys());
  const eventDefinitions = definitionsOf(
    metamodel,
    heard,
    new Set([...inModels, ...inCommands]),
  );
  const ownModels = claimedDefinitions(heldDefinitions, claim);
  const ownOperations = claimedDefinitions(operationDefinitions, claim);
  const ownEvents = claimedDefinitions(eventDefinitions, claim);

  /** What a file names that `models.ts` writes: models as records, and their definitions. */
  const ofModels = (scope: Scope) => [
    ...scope.models,
    ...[...scope.reached].filter((name) => inModels.has(name)),
  ];

  const files: Record<string, string> = {
    "models.ts": fileOf(
      headerOf("The entities and value objects", metamodel),
      importsOf(held, []),
      [...models, ...ownModels],
    ),
    "commands.ts": fileOf(
      headerOf("The Commands and Responses", metamodel),
      importsOf(answering, [["models", ofModels(answering)]]),
      [...sentModels, ...ownOperations, ...operations],
    ),
  };
  if (events.length > 0)
    files["events.ts"] = fileOf(
      headerOf("The domain events", metamodel),
      importsOf(heard, [
        ["models", ofModels(heard)],
        ["commands", [...heard.reached].filter((name) => inCommands.has(name))],
      ]),
      [...ownEvents, ...events],
    );
  files["index.ts"] = fileOf(
    headerOf("The domain", metamodel),
    [],
    [
      Object.keys(files)
        .map((file) => `export type * from "${siblingOf(file.replace(/\.ts$/, ""))}";`)
        .join("\n"),
    ],
  );
  return files;
}
