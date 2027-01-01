import type {
  Metamodel,
  Operation,
} from "@sincpro/client-framework/domains/codegen/domain/metamodel";
import {
  aliasOf,
  claimed,
  CLIENT_MODULE,
  docOf,
  ENTITIES_MODULE,
  entityModelsOf,
  entityNameOf,
  FRAMEWORK,
  headerOf,
  identifierOf,
  localOf,
  memberOf,
  methodOf,
  ownerOf,
  pluralOf,
  sorted,
} from "@sincpro/client-framework/domains/codegen/domain/names";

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

/** What is written of a model's records, and whether a screen can list them. */
type Declared = {
  model: string;
  name: string;
  source: string;
  listed: boolean;
  hasOperations: boolean;
};

function recordsSourceOf(
  metamodel: Metamodel,
  model: string,
  claim: (name: string, by: string) => void,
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

  const name = pluralOf(identifierOf(model));
  const parts: string[] = [];
  if (missing.length > 0)
    parts.push(docOf([`${model} · Not declared: ${missing.join(", ")}.`], "").trimEnd());
  if (lines.length > 0) {
    claim(name, `the records of ${model}`);
    const options = drafts ? ", { drafts: true }" : "";
    parts.push(
      `export const ${name} = ${factory}(${entityNameOf(model)}, {\n${lines.join("\n")}\n}${options});`,
    );
  }
  return { model, name, source: parts.join("\n"), listed, hasOperations: lines.length > 0 };
}

/**
 * `adapters/generated/records.ts`: what may be done with the records of each entity — the operations
 * of the contract by what they are for —, and the list of the ones a screen can list, for the
 * workspace.
 *
 *     export const issues = records(issueEntity, { search: operations.ListIssues, … });
 *
 * An operation is taken for a role only when it is unambiguous; which was not, its comment says. Any
 * other use case makes its own records over the same entity.
 */
export function recordsFileOf(metamodel: Metamodel): string {
  const claim = claimed();
  claim("entities", "the list of every entity");
  claim("operations", "the client's operations");
  const models = entityModelsOf(metamodel);
  // A model whose records would be called as the factory: the factory gives its name up.
  const factory = models.some((model) => pluralOf(identifierOf(model)) === "records")
    ? "composeRecords"
    : "records";
  claim(factory, "the records factory");
  const declared = models.map((model) => recordsSourceOf(metamodel, model, claim, factory));
  const withOperations = declared.filter((one) => one.hasOperations);
  const entities = withOperations.map((one) => entityNameOf(one.model)).sort();
  for (const entity of entities) claim(entity, "an entity of the domain");
  const imports =
    withOperations.length === 0
      ? []
      : [
          [
            `import { ${factory === "records" ? factory : `records as ${factory}`} } from "${FRAMEWORK}";`,
            "",
            `import { ${entities.join(", ")} } from "${ENTITIES_MODULE}";`,
            `import { operations } from "${CLIENT_MODULE}";`,
          ].join("\n"),
        ];
  const all = [
    `/** The lists of «${aliasOf(metamodel)}», for \`GlobalContext entities\`. */`,
    `export const entities = [${declared
      .filter((one) => one.listed)
      .map((one) => one.name)
      .join(", ")}] as const;`,
  ].join("\n");
  return `${[
    headerOf("The records", metamodel),
    ...imports,
    ...declared.map((one) => one.source).filter((one) => one !== ""),
    all,
  ].join("\n\n")}\n`;
}
