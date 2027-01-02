import type {
  Metamodel,
  Operation,
} from "@sincpro/client-framework/domains/codegen/domain/metamodel";
import {
  aliasOf,
  claimed,
  CLIENT_MODULE,
  docOf,
  entityModelsOf,
  entityNameOf,
  FRAMEWORK,
  headerOf,
  localOf,
  manyOf,
  memberOf,
  metaNameOf,
  METAS_MODULE,
  methodOf,
  ownerOf,
  sorted,
} from "@sincpro/client-framework/domains/codegen/domain/names";
import type { GenerateOptions } from "@sincpro/client-framework/domains/codegen/services/rest";

type Chosen<T> = { found: T } | { missing: string };

type Candidate = { local: string; operation: Operation };

/** What an entity is asked of many of its records: the role of each operation, and where it goes. */
const OF_MANY = { search: "search", export: "export" } as const;

/** What it is asked of one, in the order its record is written. */
const OF_ONE_RECORD = {
  get: "get",
  edit: "save",
  preview: "preview",
  delete: "remove",
  archive: "archive",
  restore: "restore",
  events: "history",
} as const;

/** What is said about one. */
const OF_CONVERSATION = [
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

/** What is written of a model, and whether a screen can list its records. */
type Declared = { model: string; source: string; listed: boolean; isAnswered: boolean };

/** A part of an entity — its `collection`, its `record` —, or nothing when nobody answers it. */
function partOf(name: string, lines: readonly string[]): string[] {
  if (lines.length === 0) return [];
  const body = lines.map((line) => `    ${line.replaceAll("\n", "\n    ")}`).join("\n");
  return [`  ${name}: {\n${body}\n  },`];
}

/** The commands of a part, each by its name. */
function commandsLineOf(commands: readonly [string, string][]): string[] {
  if (commands.length === 0) return [];
  const inside = claimed();
  for (const [name, local] of commands) inside(name, `operation ${local}`);
  const body = commands.map(([name, local]) => `  ${name}: operations.${local},`).join("\n");
  return [`commands: {\n${body}\n},`];
}

function entitySourceOf(
  metamodel: Metamodel,
  model: string,
  { domain, factory }: { domain: string; factory: string },
): Declared {
  const all = sorted(metamodel.operations).map(([identity, operation]): Candidate => ({
    local: localOf(metamodel, identity),
    operation,
  }));
  const missing: string[] = [];
  const chosen = new Map<string, Candidate>();
  const lineOf = (role: string, slot: string): string[] => {
    const owned = all.filter(
      (one) => one.operation.role === role && ownerOf(metamodel, one.operation) === model,
    );
    const one = oneOf(owned, role);
    if (one === undefined) {
      if (role === "search") missing.push("no `search`");
      return [];
    }
    if ("missing" in one) {
      missing.push(role === "search" ? one.missing : `${role}: ${one.missing}`);
      return [];
    }
    if (OF_ONE.has(role) && one.found.operation.targets[model] === undefined) {
      missing.push(`${role}: \`${one.found.local}\` names no ${model} in its input`);
      return [];
    }
    chosen.set(role, one.found);
    return [`${slot}: operations.${one.found.local},`];
  };
  const many = Object.entries(OF_MANY).flatMap(([role, slot]) => lineOf(role, slot));
  const one = Object.entries(OF_ONE_RECORD).flatMap(([role, slot]) => lineOf(role, slot));
  const said = OF_CONVERSATION.flatMap((role) => lineOf(role, role));

  const commands = commandsOf(
    all.filter(
      ({ operation }) => operation.role === "command" && operation.entities.includes(model),
    ),
    model,
  );
  // Which record it acts on is in its input: one, several at once, or none — one that is not there
  // yet, or all of them —, and that is what it is a command of. Of a model nobody searches there is
  // no collection: they are all its record's.
  const isOfOne = ([, local]: [string, string]) => {
    const { operation } = all.find((candidate) => candidate.local === local)!;
    const isNamed = operation.targets[model] !== undefined;
    return !chosen.has("search") || (isNamed && !manyOf(operation).includes(model));
  };
  const create = commands.find(([name]) => name === "create");
  const rest = commands.filter((command) => command !== create);
  // The trash is emptied at once: it is done with many, by its role's name.
  const purge = oneOf(
    all.filter(
      (one) => one.operation.role === "purge" && ownerOf(metamodel, one.operation) === model,
    ),
    "purge",
  );
  const emptied: [string, string][] =
    purge !== undefined && "found" in purge ? [["purge", purge.found.local]] : [];
  many.push(...commandsLineOf([...rest.filter((command) => !isOfOne(command)), ...emptied]));
  if (create !== undefined) one.push(`create: operations.${create[1]},`);
  // sincpro_framework's `Get` answers the caller's own draft only when asked (`draft`), and one
  // edited through `Edit` keeps its drafts there: its record is read with them, or a draft
  // kept on one visit never comes back on the next.
  const get = chosen.get("get");
  if (chosen.has("edit") && get?.operation.input.properties?.["draft"]?.type === "boolean")
    one.push("drafts: true,");
  one.push(...commandsLineOf(rest.filter(isOfOne)));

  const parts = [
    ...partOf("collection", many),
    ...partOf("record", one),
    ...partOf("conversation", said),
  ];
  const written: string[] = [];
  if (missing.length > 0)
    written.push(docOf([`${model} · Not declared: ${missing.join(", ")}.`], "").trimEnd());
  if (parts.length > 0)
    written.push(
      [
        `export const ${entityNameOf(model)} = ${factory}({`,
        `  name: ${JSON.stringify(model)},`,
        `  boundedContext: ${JSON.stringify(domain)},`,
        `  meta: ${metaNameOf(model)},`,
        ...parts,
        "});",
      ].join("\n"),
    );
  return {
    model,
    source: written.join("\n"),
    listed: chosen.has("search"),
    isAnswered: parts.length > 0,
  };
}

/**
 * `adapters/generated/entities.ts`: each entity of the contract — the name of a structure, and which
 * operation of the server answers each thing asked of many of its records, of one, and of what is said
 * about it —, and the list of the ones a screen can list, for the workspace.
 *
 *     export const issueEntity = defineEntity({
 *       name: "Issue",
 *       boundedContext: "project",
 *       meta: issueMeta,
 *       collection: { search: operations.ListIssues },
 *       record: { get: operations.GetIssue, commands: { close: operations.CloseIssue } },
 *     });
 *
 * An operation is taken for a role only when it is unambiguous; which was not, its comment says. An
 * application that answers some of it by itself writes its own, over the same structure.
 */
export function entitiesFileOf(metamodel: Metamodel, options: GenerateOptions = {}): string {
  const domain = options.domain ?? aliasOf(metamodel);
  const claim = claimed();
  claim("entities", "the list of every entity");
  claim("operations", "the client's operations");
  const models = entityModelsOf(metamodel);
  // A model whose entity would be called as the factory: the factory gives its name up.
  const isTaken = models.some((model) => entityNameOf(model) === "defineEntity");
  const factory = isTaken ? "describeEntity" : "defineEntity";
  claim(factory, "the entities' factory");
  const declared = models.map((model) =>
    entitySourceOf(metamodel, model, { domain, factory }),
  );
  const answered = declared.filter((one) => one.isAnswered);
  for (const { model } of answered) claim(entityNameOf(model), `the entity of ${model}`);
  const metas = answered.map((one) => metaNameOf(one.model)).sort();
  for (const meta of metas) claim(meta, "a structure of the domain");
  const imports =
    answered.length === 0
      ? []
      : [
          [
            `import { ${isTaken ? `defineEntity as ${factory}` : factory} } from "${FRAMEWORK}";`,
            "",
            `import { ${metas.join(", ")} } from "${METAS_MODULE}";`,
            `import { operations } from "${CLIENT_MODULE}";`,
          ].join("\n"),
        ];
  const all = [
    `/** The ones of «${domain}» a screen can list, for \`GlobalContext entities\`. */`,
    `export const entities = [${declared
      .filter((one) => one.listed)
      .map((one) => entityNameOf(one.model))
      .join(", ")}] as const;`,
  ].join("\n");
  return `${[
    headerOf("The entities", metamodel),
    ...imports,
    ...declared.map((one) => one.source).filter((one) => one !== ""),
    all,
  ].join("\n\n")}\n`;
}
