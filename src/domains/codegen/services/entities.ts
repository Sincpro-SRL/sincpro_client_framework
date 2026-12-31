import type {
  Metamodel,
  Operation,
} from "@sincpro/client-framework/domains/codegen/domain/metamodel";
import {
  aliasOf,
  claimed,
  CLIENT_MODULE,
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
 * The entities of a bounded context as TypeScript: one `entity()` per model a client can list —
 * which operation is its list, its record, its edit, its trash, its history, its export, its
 * conversation and its Commands —, read off the contract: what a screen used to declare by hand, and what drifted from
 * the server when it did.
 *
 * Context: an entity is an index over the client's `operations`, never a second description of
 * them: no route, no verb, so its screens run over whatever wire the client does. Each role comes
 * from what the operation IS for its entity (`role`), never from its path. A role with more than
 * one operation for an entity takes the one the server marks `own`; with none marked, the
 * generator chooses nothing and says so — a guess here would send a screen to the wrong list. A
 * Command's record is the field its `targets` name for the model (`targeted`). Its model's
 * definition goes with it (`meta`, as `metasOf` reads it): a face that imports an entity draws it
 * with no contract to import and nothing to declare — only the models it uses travel.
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

type Declared = { name: string; source: string; missing: string[] };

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
): Declared | { missing: string } {
  const all = sorted(metamodel.operations).map(([identity, operation]): Candidate => ({
    local: localOf(metamodel, identity),
    operation,
  }));
  const owned = (role: string) =>
    all.filter(
      (one) => one.operation.role === role && ownerOf(metamodel, one.operation) === model,
    );

  const search = oneOf(owned("search"), "search");
  if (search === undefined) return { missing: "no `search`" };
  if ("missing" in search) return { missing: search.missing };

  const missing: string[] = [];
  const lines = [
    `  model: ${JSON.stringify(model)},`,
    `  search: operations.${search.found.local},`,
  ];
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
  if (chosen.has("edit") && get?.operation.input.properties?.["draft"]?.type === "boolean")
    lines.push("  drafts: true,");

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

  if (meta !== undefined) lines.push(metaSourceOf(meta));

  const name = pluralOf(identifierOf(model));
  claim(name, `the entity of ${model}`);
  const doc = [
    "/**",
    ` * \`${model}\`: its list, its record and the Commands that run on it or create it.`,
    ...(missing.length === 0
      ? []
      : [" *", " * Not declared:", ...missing.map((one) => ` * - ${one}.`)]),
    " */",
  ].join("\n");
  const key = JSON.stringify(entityKeyOf(domain, model));
  return {
    name,
    missing,
    source: `${doc}\nexport const ${name} = entity(${key}, {\n${lines.join("\n")}\n});`,
  };
}

/**
 * The TypeScript of the entities of `metamodel`, as the text of one file next to its `client.ts`.
 *
 * 1. Per model, by name: the one `search` for it (`own` when there are several) — none, and the
 *    model gets no entity, said in the file's own doc.
 * 2. Each other role the same way — `get` and `events` only when they name the record —, and
 *    `drafts` when its record is edited through `Edit` and read with the caller's draft.
 * 3. Every operation of role `command` that concerns it, by its name without the entity's.
 * 4. Its model's definition (`meta`), as `metasOf` reads it from the contract.
 * Final: an `entity()` per model listed, keyed `<domain>:<kind>`, over the client's
 *    `operations`, and `entities`, all of them, for `GlobalContext entities`.
 */
export function entitiesFileOf(metamodel: Metamodel, options: GenerateOptions = {}): string {
  const domain = options.domain ?? aliasOf(metamodel);
  const claim = claimed();
  claim("entities", "the list of every entity");
  claim("operations", "the client's operations");
  const declared: Declared[] = [];
  const left: string[] = [];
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
    );
    if ("source" in one) declared.push(one);
    else left.push(`\`${model}\`: ${one.missing}`);
  }
  const imports = [
    `import { entity } from "${FRAMEWORK}";`,
    "",
    `import { operations } from "${CLIENT_MODULE}";`,
  ].join("\n");
  const all = [
    "/**",
    ` * Every entity of «${aliasOf(metamodel)}», for \`GlobalContext entities\`.`,
    ...(left.length === 0
      ? []
      : [" *", " * Without an entity here:", ...left.map((one) => ` * - ${one}.`)]),
    " */",
    `export const entities = [${declared.map((one) => one.name).join(", ")}] as const;`,
  ].join("\n");
  return `${[headerOf("The entities", metamodel), imports, ...declared.map((one) => one.source), all].join("\n\n")}\n`;
}
