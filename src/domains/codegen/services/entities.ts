import type {
  Metamodel,
  Operation,
} from "@sincpro/client-framework/domains/codegen/domain/metamodel";
import {
  aliasOf,
  claimed,
  CLIENT_MODULE,
  docOf,
  DOMAIN_MODULE,
  FRAMEWORK,
  headerOf,
  identifierOf,
  isEntity,
  localOf,
  memberOf,
  methodOf,
  ownerOf,
  pluralOf,
  sorted,
} from "@sincpro/client-framework/domains/codegen/domain/names";
import type { GenerateOptions } from "@sincpro/client-framework/domains/codegen/services/rest";
import {
  type ClientContract,
  entityKeyOf,
  metasOf,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import type { Meta } from "@sincpro/criteria";

/**
 * Every identified model gets a declaration, including models with no list.
 * The generated records compose that same model with the unambiguous operations
 * of the contract. A consumer can reuse the declaration with other use cases.
 */

type Chosen<T> = { found: T } | { missing: string };

type Candidate = { local: string; operation: Operation };

/** The roles besides `search` an entity may have, in the order its declaration writes them. */
const ROLES = [
  "get",
  "edit",
  "preview",
  "delete",
  "archive",
  "restore",
  "purge",
  "events",
  "export",
  "timeline",
  "post_message",
  "edit_message",
  "change_message",
  "react_to_message",
  "message_revisions",
  "follow",
  "mark_read",
  "receive_message",
  "open_chat",
  "open_direct_chat",
  "change_chat_members",
  "edit_chat",
  "chat_list",
] as const;

/** Roles that work on ONE record: they need the field naming it (`targets`). */
const OF_ONE = new Set<string>([
  "get",
  "events",
  "timeline",
  "post_message",
  "edit_message",
  "change_message",
  "react_to_message",
  "message_revisions",
  "follow",
  "mark_read",
  "receive_message",
  "change_chat_members",
  "edit_chat",
]);

/** The one operation of `role` for an entity, by `own` when there are many. */
function oneOf(
  candidates: readonly Candidate[],
  role: string,
): Chosen<Candidate> | undefined {
  if (candidates.length === 0) return undefined;
  if (candidates.length === 1) return { found: candidates[0]! };
  const own = candidates.filter((one) => one.operation.own === true);
  if (own.length === 1) return { found: own[0]! };
  const names = candidates.map((one) => `\`${one.local}\``).join(", ");
  return { missing: `${candidates.length} of role \`${role}\` (${names}) and none \`own\`` };
}

/**
 * Its Commands by name — the operation's without the entity's (`memberOf`) —; two that a name
 * would join keep their whole names, so adding one never renames another.
 */
function commandsOf(candidates: readonly Candidate[], model: string): [string, string][] {
  const named = candidates.map((one) => [memberOf(one.local, model), one.local] as const);
  const counted = new Map<string, number>();
  for (const [name] of named) counted.set(name, (counted.get(name) ?? 0) + 1);
  return named.map(([name, local]) => [
    (counted.get(name) ?? 0) > 1 ? methodOf(local) : name,
    local,
  ]);
}

type Declared = { name: string; source: string; listed: boolean; hasOperations: boolean };

/** The maps whose order is the model's own — how its record is drawn —, never sorted. */
const IN_ITS_ORDER = new Set(["fields"]);

/** `value` with every map's keys sorted, but a model's fields in their order: the same contract
 *  in another key order writes the same file. */
function stable(value: unknown, keepOrder = false): unknown {
  if (Array.isArray(value)) return value.map((one) => stable(one));
  if (value === null || typeof value !== "object") return value;
  const entries = Object.entries(value);
  if (!keepOrder) entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return Object.fromEntries(
    entries.map(([key, one]) => [key, stable(one, IN_ITS_ORDER.has(key))]),
  );
}

/**
 * A model's definition as TypeScript inside its `entity()`: JSON, each part of it on its line and
 * each field on one — what a regenerated contract changes reads as a line in the diff.
 */
function metaSourceOf(meta: Meta): string {
  const parts = Object.entries(stable(meta) as Record<string, unknown>).map(
    ([name, value]) => {
      if (name !== "fields" || value === null || typeof value !== "object")
        return `    ${JSON.stringify(name)}: ${JSON.stringify(value)},`;
      const fields = Object.entries(value as Record<string, unknown>).map(
        ([field, definition]) =>
          `      ${JSON.stringify(field)}: ${JSON.stringify(definition)},`,
      );
      return `    "fields": {\n${fields.join("\n")}\n    },`;
    },
  );
  return `  meta: {\n${parts.join("\n")}\n  },`;
}

function entitySourceOf(
  metamodel: Metamodel,
  model: string,
  domain: string,
  claim: (name: string, by: string) => void,
  meta: Meta | undefined,
  factory: string,
): Declared {
  const all = sorted(metamodel.operations).map(([identity, operation]): Candidate => ({
    local: localOf(metamodel, identity),
    operation,
  }));
  const owned = (role: string) =>
    all.filter(
      (one) => one.operation.role === role && ownerOf(metamodel, one.operation) === model,
    );

  const search = oneOf(owned("search"), "search");
  const listed = search !== undefined && "found" in search;
  const missing: string[] = [];
  const lines: string[] = [];
  if (search !== undefined && "found" in search)
    lines.push(`  search: operations.${search.found.local},`);
  else missing.push(search?.missing ?? "no `search`");
  const chosen = new Map<string, Candidate>();
  for (const role of ROLES) {
    const one = oneOf(owned(role), role);
    if (one === undefined) continue;
    if ("missing" in one) missing.push(`${role}: ${one.missing}`);
    else if (OF_ONE.has(role) && one.found.operation.targets[model] === undefined)
      missing.push(`${role}: \`${one.found.local}\` names no ${model} in its input`);
    else {
      chosen.set(role, one.found);
      lines.push(`  ${role}: operations.${one.found.local},`);
    }
  }
  // sincpro_framework's `Get` answers the caller's own draft only when asked (`draft`), and an
  // entity edited through `Edit` keeps its drafts there: its record is read with them, or a draft
  // kept on one visit never comes back on the next.
  const get = chosen.get("get");
  const drafts =
    chosen.has("edit") && get?.operation.input.properties?.["draft"]?.type === "boolean";

  const commands = commandsOf(
    all.filter(
      (one) => one.operation.role === "command" && one.operation.entities.includes(model),
    ),
    model,
  );
  if (commands.length > 0) {
    const inside = claimed();
    for (const [name, local] of commands) inside(name, `operation ${local}`);
    lines.push(
      `  commands: {\n${commands.map(([name, local]) => `    ${name}: operations.${local},`).join("\n")}\n  },`,
    );
  }

  const type = identifierOf(model);
  const definition = `${type.charAt(0).toLowerCase()}${type.slice(1)}Entity`;
  claim(definition, `the definition of ${model}`);
  const key = JSON.stringify(entityKeyOf(domain, model));
  const fields = [`  model: ${JSON.stringify(model)},`];
  if (meta !== undefined) fields.push(metaSourceOf(meta));
  const name = pluralOf(type);
  const parts = [
    `export const ${definition} = entity<Models.${type}>(${key}, {\n${fields.join("\n")}\n});`,
  ];
  if (missing.length > 0)
    parts.push(docOf([`${model} · Not declared: ${missing.join(", ")}.`], "").trimEnd());
  if (lines.length > 0) {
    claim(name, `the records of ${model}`);
    const options = drafts ? ", { drafts: true }" : "";
    parts.push(
      `export const ${name} = ${factory}(${definition}, {\n${lines.join("\n")}\n}${options});`,
    );
  }
  return { name, source: parts.join("\n"), listed, hasOperations: lines.length > 0 };
}

/** The workspace catalog includes only records with an unambiguous list operation. */
export function entitiesFileOf(metamodel: Metamodel, options: GenerateOptions = {}): string {
  const domain = options.domain ?? aliasOf(metamodel);
  const claim = claimed();
  claim("entities", "the list of every entity");
  claim("operations", "the client's operations");
  const declared: Declared[] = [];
  claim("entity", "the entity factory");
  const factory = Object.keys(metamodel.models).some(
    (name) => pluralOf(identifierOf(name)) === "records",
  )
    ? "composeRecords"
    : "records";
  claim(factory, "the records factory");
  const recordsImport = factory === "records" ? factory : `records as ${factory}`;
  // eslint-disable-next-line no-restricted-syntax -- it reads of a contract only what a metamodel has
  const metas = metasOf(metamodel as unknown as ClientContract, domain);
  // A value a record holds (no identity) is no entity: it is never listed nor opened alone.
  for (const [model] of sorted(metamodel.models).filter(([name]) =>
    isEntity(metamodel, name),
  )) {
    const one = entitySourceOf(
      metamodel,
      model,
      domain,
      claim,
      metas[entityKeyOf(domain, model)],
      factory,
    );
    declared.push(one);
  }
  const hasOperations = declared.some((item) => item.hasOperations);
  const imports =
    declared.length === 0
      ? ""
      : [
          `import { entity${hasOperations ? `, ${recordsImport}` : ""} } from "${FRAMEWORK}";`,
          `import type * as Models from "${DOMAIN_MODULE}";`,
          ...(hasOperations ? ["", `import { operations } from "${CLIENT_MODULE}";`] : []),
        ].join("\n");
  const all = [
    `/** The lists of «${aliasOf(metamodel)}», for \`GlobalContext entities\`. */`,
    `export const entities = [${declared
      .filter((one) => one.listed)
      .map((one) => one.name)
      .join(", ")}] as const;`,
  ].join("\n");
  return `${[headerOf("The entities", metamodel), imports, ...declared.map((one) => one.source), all].join("\n\n")}\n`;
}
