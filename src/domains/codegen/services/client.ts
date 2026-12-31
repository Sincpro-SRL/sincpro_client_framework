import type {
  Metamodel,
  Operation,
} from "@sincpro/client-framework/domains/codegen/domain/metamodel";
import {
  aliasOf,
  answerOf,
  claimed,
  deprecationOf,
  docOf,
  DOMAIN_MODULE,
  FRAMEWORK,
  groupNameOf,
  headerOf,
  identifierOf,
  localOf,
  memberOf,
  methodOf,
  ownerOf,
  recordLiteral,
  sorted,
} from "@sincpro/client-framework/domains/codegen/domain/names";
import {
  type GenerateOptions,
  type Reached,
  restOf,
} from "@sincpro/client-framework/domains/codegen/services/rest";

/**
 * The client of a bounded context as TypeScript: every operation as typed data, and the API that
 * groups them by the entity they work on (`issue.cancel`), and an Interaction's operations by
 * that class (`buyTicketInteraction.validate`) — a description `apiOf` implements over
 * an `OperationTransport`, so a script, a test, a Feature or a hook calls the service typed, over
 * whatever wire the application injects.
 *
 * Context: the generated client names an operation and its input, never a route, a verb or an
 * RPC method: those are the contract's bindings, in `operations`, and the adapter reads the one of
 * its wire (`restOperations`, `jsonRpcOperations`, a platform's gRPC). So the same client, and the
 * Features that use it, run over REST today and JSON-RPC or gRPC tomorrow without regenerating.
 * No method is written here: what a method does — its input, its answer, the key an edit mints —
 * is the operation's data, and one function implements them all (`apiOf`).
 */

const WIRES: readonly [keyof NonNullable<Metamodel["bindings"]>, string][] = [
  ["rest", "REST"],
  ["rpc", "JSON-RPC"],
  ["grpc", "gRPC"],
  ["mcp", "MCP"],
];

/** The wires that publish an operation, by name. */
function wiresOf(metamodel: Metamodel, identity: string): string[] {
  return WIRES.filter(([wire]) => metamodel.bindings?.[wire]?.[identity] !== undefined).map(
    ([, name]) => name,
  );
}

/** Whether an operation answers bytes as they are produced — an export —, not JSON. */
function isStreamed(operation: Operation): boolean {
  return (
    operation.output !== null &&
    (operation.output as Record<string, unknown>)["x-sincpro-streamed"] !== undefined
  );
}

/**
 * The field of an edit that names its record, minted by the client when the caller names none.
 *
 * Context: an operation of role `edit` is sincpro_framework's `Edit` (`role_of`: what descends
 * from it), whose `id` — the record's key — the server mints with `new_entity_id()` when none is
 * sent. Over REST its route carries the key in its path (`PUT /invoices/{id}/edit`), so creating
 * a record through the generated method failed before it left («needs "id"»). The method mints it
 * as the server would (`newEntityId`, a UUID v7), the same on every wire; a key the caller names
 * — a stored record's, or the one a form minted for its draft — goes as it is.
 */
const EDIT_KEY = "id";

/** Whether `operation` is an edit whose key the caller may leave out — the method mints it. */
function mintsKey(operation: Operation): boolean {
  return (
    operation.role === "edit" &&
    operation.input.properties?.[EDIT_KEY] !== undefined &&
    !(operation.input.required ?? []).includes(EDIT_KEY)
  );
}

/** The entities whose target field holds a list of keys (`list[EntityID[Order]]`), not one. */
function manyOf(operation: Operation): string[] {
  return Object.entries(operation.targets)
    .filter(([, field]) => {
      const schema = operation.input.properties?.[field];
      const held = schema?.anyOf?.find((one) => one.type !== "null") ?? schema;
      return held?.type === "array";
    })
    .map(([model]) => model)
    .sort();
}

/** The data of one operation: what it is, how each wire reaches it, and — as types — what it
 *  takes and answers. */
function dataOf(
  metamodel: Metamodel,
  identity: string,
  operation: Operation,
  rest: Reached | undefined,
): string {
  const lines = [
    `    identity: ${JSON.stringify(identity)},`,
    `    role: ${JSON.stringify(operation.role)},`,
    `    query: ${operation.query},`,
    `    entities: ${JSON.stringify(operation.entities)},`,
    `    targets: ${recordLiteral(operation.targets)},`,
  ];
  if (isStreamed(operation)) lines.push("    streamed: true,");
  const many = manyOf(operation);
  if (many.length > 0) lines.push(`    many: ${JSON.stringify(many)},`);
  if (mintsKey(operation)) lines.push(`    mints: ${JSON.stringify(EDIT_KEY)},`);
  // Said of every write, `false` too: a server that does not know `dry_run` does the whole thing.
  if (!operation.query) lines.push(`    dryRunnable: ${operation.dry_run},`);
  if (operation.interaction)
    lines.push(`    interaction: ${JSON.stringify(operation.interaction)},`);
  if (rest !== undefined)
    lines.push(
      `    rest: { method: ${JSON.stringify(rest.method)}, path: ${JSON.stringify(rest.path)} },`,
    );
  const rpc = metamodel.bindings?.rpc?.[identity];
  if (rpc !== undefined) lines.push(`    rpc: { method: ${JSON.stringify(rpc.method)} },`);
  const grpc = metamodel.bindings?.grpc?.[identity];
  if (grpc !== undefined) lines.push(`    grpc: { method: ${JSON.stringify(grpc.method)} },`);
  const mcp = metamodel.bindings?.mcp?.[identity];
  if (mcp !== undefined) lines.push(`    mcp: { tool: ${JSON.stringify(mcp.tool)} },`);
  const local = localOf(metamodel, identity);
  const optional = (operation.input.required ?? []).length === 0;
  const input = optional ? `dto.${local} | undefined` : `dto.${local}`;
  const typed = `operation<${input}, dto.${answerOf(metamodel, identity)}>`;
  return `  ${local}: ${typed}({\n${lines.join("\n")}\n  }),`;
}

/**
 * The entity whose group an operation's method goes in: the one it works on — its only entity,
 * or the one its answer carries (`ownerOf`), or the one record it targets —; none, and it is the
 * context's own, at the top of the API.
 *
 * An Interaction is not an entity (`interactionOf`). This function does not see it.
 */
function groupOf(metamodel: Metamodel, operation: Operation): string | undefined {
  const owner = ownerOf(metamodel, operation);
  if (owner !== undefined) return owner;
  const targeted = Object.keys(operation.targets);
  return targeted.length === 1 ? targeted[0] : undefined;
}

const MEMBER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/**
 * The group of an Interaction's operation, `BuyTicket` → `BuyTicketInteraction`, or none.
 *
 * Context: the client has a method of the context and a method of one entity. A session is
 * neither, and its steps share a short name (`validate`) that only means something inside the
 * session. The suffix keeps the group from being read as an aggregate called `BuyTicket`.
 * `member` is that short name. Without it the generator would invent one from the DTO, and
 * `start` would come out `startBuyTicket`.
 */
function interactionOf(
  identity: string,
  operation: Operation,
): { group: string; member: string } | undefined {
  const interaction = operation.interaction;
  if (interaction === undefined || interaction === "") return undefined;
  const member = operation.member;
  if (member === undefined || !MEMBER.test(member))
    throw new Error(
      `operation ${identity} of interaction ${JSON.stringify(interaction)} names no member the client can call`,
    );
  return { group: `${interaction}Interaction`, member };
}

/** A name of the server's as a client calls it: `a_payment_waiting` → `aPaymentWaiting`. */
function calledAs(name: string): string {
  return name.replace(/_+([A-Za-z0-9])/g, (_, one: string) => one.toUpperCase());
}

/**
 * The place the contract gives an operation, `seeds` + `a_payment_waiting` → `seeds.aPaymentWaiting`,
 * or none when it gives none. An empty group is the context's own. A group or a member the client
 * cannot call is refused.
 */
function placeIn(
  identity: string,
  operation: Operation,
): { group: string | undefined; member: string } | undefined {
  if (operation.group === undefined || operation.interaction) return undefined;
  const group = calledAs(operation.group);
  const member = calledAs(operation.member ?? "");
  if (!MEMBER.test(member) || (group !== "" && !MEMBER.test(group)))
    throw new Error(
      `operation ${identity} of group ${JSON.stringify(operation.group)} names no member the client can call`,
    );
  return { group: group === "" ? undefined : group, member };
}

type Member = {
  identity: string;
  operation: Operation;
  group: string | undefined;
  name: string;
  /** Its place is the contract's (`placeIn`): it keeps its name. */
  placed: boolean;
};

/**
 * Every operation's place in the API: its group and its method — the contract's, when it says
 * one (`placeIn`). Two operations a group would call the same are both called by their whole name,
 * so adding one never renames another; one the contract places keeps the name it says, and a second
 * of that name is refused when it is written.
 */
function membersOf(metamodel: Metamodel): Member[] {
  const members = sorted(metamodel.operations).map(([identity, operation]): Member => {
    const local = localOf(metamodel, identity);
    const placed = placeIn(identity, operation);
    if (placed !== undefined)
      return { identity, operation, group: placed.group, name: placed.member, placed: true };
    const interaction = interactionOf(identity, operation);
    const group = interaction?.group ?? groupOf(metamodel, operation);
    const name =
      interaction?.member ?? (group === undefined ? methodOf(local) : memberOf(local, group));
    return { identity, operation, group, name, placed: false };
  });
  const placeOf = (one: Member) => `${one.group ?? ""}.${one.name}`;
  const counted = new Map<string, number>();
  for (const one of members) counted.set(placeOf(one), (counted.get(placeOf(one)) ?? 0) + 1);
  return members.map((one) =>
    !one.placed && (counted.get(placeOf(one)) ?? 0) > 1
      ? { ...one, name: methodOf(localOf(metamodel, one.identity)) }
      : one,
  );
}

/** The API's entry of one operation: its doc, its method, the operation it calls. */
function entryOf(metamodel: Metamodel, member: Member, pad: string): string {
  const { identity, operation } = member;
  const wires = wiresOf(metamodel, identity);
  const doc = docOf(
    [
      operation.description,
      deprecationOf(metamodel, operation),
      mintsKey(operation)
        ? `A new record's \`${EDIT_KEY}\` is minted here when the input names none (\`newEntityId\`).`
        : undefined,
      wires.length === 0 ? undefined : `Published over ${wires.join(", ")}.`,
    ],
    pad,
  );
  return `${doc}${pad}${member.name}: operations.${localOf(metamodel, identity)},`;
}

/**
 * The API as a description: a group per entity, by its name, with its operations; a group per
 * Interaction, `{Class}Interaction`, with the class's own method names; a group per name the
 * contract itself gives one; the context's own
 * operations at the top. Every name is claimed once at each level.
 */
function apiDescriptionOf(metamodel: Metamodel, members: readonly Member[]): string {
  const top = claimed();
  const groups = new Map<string, Member[]>();
  const own: string[] = [];
  for (const member of members) {
    if (member.group === undefined) {
      top(member.name, `operation ${member.identity}`);
      own.push(entryOf(metamodel, member, "  "));
    } else groups.set(member.group, [...(groups.get(member.group) ?? []), member]);
  }
  const grouped = [...groups.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([model, inside]) => {
      const name = groupNameOf(model);
      top(name, `the operations of ${model}`);
      const claim = claimed();
      for (const member of inside) claim(member.name, `operation ${member.identity}`);
      return `  ${name}: {\n${inside.map((member) => entryOf(metamodel, member, "    ")).join("\n")}\n  },`;
    });
  return [...grouped, ...own].join("\n");
}

/**
 * The TypeScript of the client of `metamodel`, as the text of one file next to its `domain.ts`.
 *
 * 1. Every operation, by its local name, as typed data: identity, role, `query`, entities,
 *    targets, whether it answers bytes, the field an edit mints, whether it may be run dry, the
 *    Interaction it is a step of, the binding of each wire that publishes it, and — as types —
 *    its input and its answer.
 * 2. The API: a group per entity (`issue.cancel`), a group per Interaction
 *    (`buyTicketInteraction.validate`), the context's own operations at the top
 *    (`groupOf`, `interactionOf`, `membersOf`), each entry documented as the operation is.
 * 3. When the contract carries them, every domain event as data, by its type's name: its wire
 *    name, and whether the bounded context records it or handles it.
 * Final: `Api`, its type, and `clientOf(transport, overrides?)`, which `apiOf` implements over an
 *    `OperationTransport`, bound to each run that uses it.
 */
export function clientFileOf(metamodel: Metamodel, options: GenerateOptions = {}): string {
  const data = sorted(metamodel.operations).map(([identity, operation]) =>
    dataOf(metamodel, identity, operation, restOf(metamodel, identity, options)),
  );
  const description = apiDescriptionOf(metamodel, membersOf(metamodel));

  const events = sorted(metamodel.events ?? {}).map(
    ([name, event]) =>
      `  ${identifierOf(event.title)}: { name: ${JSON.stringify(name)}, recorded: ${event.recorded}, handled: ${event.handled} },`,
  );

  const imports = [
    `import { type ApiOf, apiOf, operation, type OperationTransport, type Overrides } from "${FRAMEWORK}";`,
    "",
    `import type * as dto from "${DOMAIN_MODULE}";`,
  ].join("\n");
  const client = [
    "/**",
    ` * «${aliasOf(metamodel)}» over any wire: \`api\` implemented by \`apiOf\`. The transport decides how`,
    " * it travels — `restOperations(restTransport(…))`, `jsonRpcOperations(…)`, a platform's —; used",
    " * by a Feature, each call carries the run's trace, context and signal. `overrides` replaces a",
    " * method with one that receives the original.",
    " */",
  ].join("\n");

  return `${[
    headerOf("The client", metamodel),
    imports,
    `/** Every operation of «${aliasOf(metamodel)}», as data: what it is, how each wire reaches it, what it takes and answers. */\nexport const operations = {\n${data.join("\n")}\n} as const;`,
    `/** The API of «${aliasOf(metamodel)}»: its operations by the entity they work on, and its own at the top. */\nexport const api = {\n${description}\n} as const;`,
    `/** What the API offers, method by method. */\nexport type Api = ApiOf<typeof api>;`,
    ...(events.length === 0
      ? []
      : [
          `/** Every domain event of «${aliasOf(metamodel)}» in the contract, as data: its wire name, and whether it records or handles it. */\nexport const events = {\n${events.join("\n")}\n} as const;`,
        ]),
    `${client}\nexport function clientOf(transport: OperationTransport, overrides?: Overrides<Api>): Api {\n  return apiOf(api, transport, overrides);\n}`,
  ].join("\n\n")}\n`;
}
