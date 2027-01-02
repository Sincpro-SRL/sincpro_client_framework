import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  type ClientContract,
  memoryTransport,
  restOperations,
} from "@sincpro/client-framework";
import {
  clientFileOf,
  domainFilesOf,
  entitiesFileOf,
  generatedFilesOf,
  type Metamodel,
  metasFileOf,
  type Operation,
} from "@sincpro/client-framework/codegen";
import { metasOf } from "@sincpro/client-framework/contracts";
import { test } from "vitest";

import { clientOf } from "../../../support/forge-contract/project/adapters/generated/client";
import type {
  CommandSendIssue,
  Issue,
} from "../../../support/forge-contract/project/domain/generated";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
/** Every file of `domain/generated/` as one text: what a test reads a type in, wherever it went. */
const domainOf = (metamodel: Metamodel) => Object.values(domainFilesOf(metamodel)).join("\n");
const forge = (context: string) =>
  JSON.parse(read(`../../../support/forge-contract/${context}.contract.json`)) as Metamodel;

/** The same JSON with every object's keys in reverse order. */
/** Every map of `value` in reverse — but a model's properties, whose order is the model's own
 *  (how its record is drawn), not an accident of the file. */
function reversed(value: unknown, keepOrder = false): unknown {
  if (Array.isArray(value)) return value.map((one) => reversed(one));
  if (value === null || typeof value !== "object") return value;
  const entries = Object.entries(value);
  return Object.fromEntries(
    (keepOrder ? entries : entries.reverse()).map(([key, one]) => [
      key,
      reversed(one, key === "properties"),
    ]),
  );
}

function operation(over: Partial<Operation>): Operation {
  return {
    role: "command",
    query: false,
    entities: [],
    targets: {},
    dry_run: false,
    description: null,
    input: { type: "object", properties: {} },
    output: null,
    ...over,
  };
}

const order = { $ref: "#/models/Order" };

/** A small context with every case: a page, a record, an edit, a delete, a write on a record,
 *  one that creates, a GET no transport reads, a model with two searches, and a value a record
 *  holds. */
const shop: Metamodel = {
  format: "sincpro.client-contract/1",
  bounded_context: "shop",
  alias: "shop",
  version: "v1",
  models: {
    Order: {
      type: "object",
      required: [],
      "x-sincpro": { identity: "id" },
      properties: {
        id: { type: "string", "x-sincpro": { type: "text" } },
        state: { type: "string", enum: ["draft", "paid"], "x-sincpro": { type: "text" } },
        note: {
          anyOf: [{ type: "string" }, { type: "null" }],
          "x-sincpro": { type: "text" },
        },
        customer_id: {
          type: "string",
          description: "Who pays it.",
          "x-sincpro": { type: "text", relation: "crm.Customer" },
        },
        lines: {
          type: "object",
          properties: {
            items: { type: "array", items: { $ref: "#/$defs/Line" } },
            count: { type: "integer" },
            cursor: { anyOf: [{ type: "string" }, { type: "null" }] },
          },
          "x-sincpro": { type: "one2many", relation: "Line" },
        },
        delivery: { $ref: "#/models/Address", "x-sincpro": { type: "embedded" } },
      },
    },
    Line: {
      type: "object",
      "x-sincpro": { identity: "id" },
      properties: { qty: { type: "integer", "x-sincpro": { type: "integer" } } },
    },
    Address: {
      type: "object",
      required: [],
      properties: {
        street: { type: "string", "x-sincpro": { type: "text" } },
        city: { type: "string", "x-sincpro": { type: "text" } },
      },
    },
  },
  operations: {
    "shop.QueryListOrders": operation({
      role: "search",
      query: true,
      entities: ["Order"],
      description: "The orders.",
      input: {
        type: "object",
        properties: {
          criteria: { $ref: "#/$defs/Criteria" },
          customer_id: { type: "string" },
        },
      },
      output: {
        type: "object",
        required: ["orders"],
        properties: { orders: { type: "array", items: order } },
      },
    }),
    "shop.QueryGetOrder": operation({
      role: "get",
      query: true,
      entities: ["Order"],
      targets: { Order: "id" },
      input: { type: "object", required: ["id"], properties: { id: { type: "string" } } },
      output: { type: "object", properties: { order } },
    }),
    "shop.CommandEditOrder": operation({
      role: "edit",
      entities: ["Order"],
      targets: { Order: "id" },
      input: {
        type: "object",
        required: ["id", "values"],
        properties: { id: { type: "string" }, values: order },
      },
    }),
    // sincpro_framework's generic `Delete[Order]`: by its key, run dry or checked against the
    // version read, answering nothing.
    "shop.CommandDeleteOrder": operation({
      role: "delete",
      entities: ["Order"],
      targets: { Order: "id" },
      dry_run: true,
      input: {
        type: "object",
        required: ["id"],
        properties: {
          id: { type: "string" },
          origin_version: { anyOf: [{ type: "integer" }, { type: "null" }] },
          dry_run: { type: "boolean" },
        },
      },
      output: { type: "null" },
    }),
    "shop.CommandPayOrder": operation({
      entities: ["Order"],
      targets: { Order: "order_id" },
      dry_run: true,
      deprecated: true,
      sunset: "2027-01-01",
      replacement: "shop.CommandSettleOrder",
      input: {
        type: "object",
        required: ["order_id"],
        properties: { order_id: { type: "string" }, amount: { $ref: "#/$defs/Money" } },
      },
      output: { type: "null" },
    }),
    "shop.CommandPlaceOrder": operation({
      entities: ["Order"],
      input: {
        type: "object",
        required: ["customer_id"],
        properties: { customer_id: { type: "string" } },
      },
    }),
    "shop.QueryGetCaller": operation({ query: true }),
    "shop.QueryListLines": operation({ role: "search", query: true, entities: ["Line"] }),
    "shop.QueryLookupLines": operation({ role: "search", query: true, entities: ["Line"] }),
  },
  $defs: {
    Criteria: { type: "object" },
    Money: {
      type: "object",
      required: ["amount"],
      properties: { amount: { type: "number" }, currency: { type: "string" } },
    },
    Unused: { type: "object" },
  },
  bindings: {
    rest: {
      "shop.QueryListOrders": { method: "GET", path: "/v1/orders", path_fields: [] },
      "shop.QueryGetOrder": { method: "GET", path: "/v1/orders/{id}", path_fields: ["id"] },
      "shop.CommandEditOrder": {
        method: "PUT",
        path: "/v1/orders/{id}/edit",
        path_fields: ["id"],
      },
      "shop.CommandDeleteOrder": {
        method: "DELETE",
        path: "/v1/orders/{id}",
        path_fields: ["id"],
      },
      "shop.CommandPayOrder": {
        method: "POST",
        path: "/v1/orders/{order_id}/payments",
        path_fields: ["order_id"],
      },
      "shop.CommandPlaceOrder": { method: "POST", path: "/v1/orders", path_fields: [] },
      "shop.QueryGetCaller": { method: "GET", path: "/v1/me", path_fields: [] },
      "shop.QueryListLines": { method: "GET", path: "/v1/lines", path_fields: [] },
      "shop.QueryLookupLines": { method: "GET", path: "/v1/lines/lookup", path_fields: [] },
    },
    mcp: { "shop.CommandPayOrder": { tool: "pay_order" } },
  },
};

const options = { base: "/v1" };

// Never called: the generated files are the compiler's to check (`make typecheck`). How a
// platform's hooks take a generated entity is that platform's to prove.
function useForgeAsGenerated(issue: Issue) {
  const status: "idle" | "running" | "stopped" | "finished" | "failed" = issue.status;
  // @ts-expect-error — an issue's status is one of the words the server publishes
  const wrong: Issue["status"] = "closed";
  const sent: CommandSendIssue = { issue_id: "i1", message: "y el reporte también" };
  // @ts-expect-error — sending an issue needs its message
  const missing: CommandSendIssue = { issue_id: "i1" };

  const client = clientOf(restOperations(memoryTransport({})));
  void client.issue.send({ issue_id: "i1", message: "y el reporte también" });
  // @ts-expect-error — the client takes the Command whole: its key goes in the body
  void client.issue.send({ message: "y el reporte también" });
  return [status, wrong, sent, missing];
}

test("forge's contexts are written as the committed files, byte for byte", () => {
  for (const context of ["project", "auth", "sandbox"]) {
    const written = generatedFilesOf(forge(context), { domain: context, base: "/v1" });
    for (const [path, source] of Object.entries(written))
      assert.equal(
        source,
        read(`../../../support/forge-contract/${context}/${path}`),
        `${context}/${path}: the generator changed; if on purpose, make codegen-fixtures`,
      );
  }
});

test("the same contract with its keys in another order is the same files", () => {
  const contract = forge("project");
  const shuffled = reversed(contract) as Metamodel;
  const at = { domain: "project", base: "/v1" };
  assert.deepEqual(generatedFilesOf(shuffled, at), generatedFilesOf(contract, at));
});

test("a record brings every field but a related one, which comes when the read expands it", () => {
  const source = domainOf(shop);
  assert.match(source, /export type Order = \{\n {2}\/\*\*\n {3}\* Who pays it\./);
  assert.ok(source.includes("  id: string;\n"));
  assert.ok(source.includes('  state: "draft" | "paid";\n'));
  assert.ok(source.includes("  note: string | null;\n"));
  // A to-many is a page of its records, as the read answers it.
  assert.ok(source.includes("  lines?: EntityCollection<Line>;\n"));
  assert.ok(
    source.includes(
      'import type { EntityCollection } from "@sincpro/client-framework/values";',
    ),
  );
  assert.ok(
    source.includes("   * The key of a `crm.Customer`.\n   */\n  customer_id: string;"),
  );
});

test("an operation's input requires what its DTO requires, and its answer is its own type", () => {
  const source = domainOf(shop);
  assert.ok(
    source.includes(
      "export type CommandPayOrder = {\n  amount?: Money;\n  order_id: string;\n};",
    ),
  );
  assert.ok(source.includes("export type CommandPayOrderAnswer = null;"));
  assert.ok(
    source.includes(
      "`command` of `Order` · may run dry · its record: `Order` in `order_id`.",
    ),
  );
  assert.ok(source.includes("The orders.\n *\n * `search` of `Order` · reads only."));
  assert.ok(
    source.includes(
      "@deprecated It stops being served on 2027-01-01. Use `CommandSettleOrder`.",
    ),
  );
});

test("a model a caller sends is its Input: what the contract requires, the server fills the rest", () => {
  const source = domainOf(forge("project"));
  // A read answers the specification whole; registering a project sends what it chooses.
  assert.ok(source.includes("  specification: ProjectSpecification;\n"));
  assert.ok(source.includes("  specification?: ProjectSpecificationInput;\n"));
  assert.ok(
    source.includes("export type ProjectSpecificationInput = {\n  agent_binary?: string;"),
  );
  // A model inside one is its Input too.
  assert.ok(source.includes("  preparation?: ProjectPreparationInput;\n"));
});

test("a record's events (DomainEvents) are its `history`, read by its key", () => {
  const project = entitiesFileOf(forge("project"), options);
  assert.ok(project.includes("    history: operations.CommandListIssueEvents,"), project);
  assert.ok(project.includes("    history: operations.CommandListProjectEvents,"));
  assert.ok(
    entitiesFileOf(forge("auth"), options).includes(
      "    history: operations.CommandListTenantEvents,",
    ),
  );
});

test("a bucket is the criteria package's Bucket, never a shape this package writes", () => {
  const grouped: Metamodel = {
    ...shop,
    operations: {
      ...shop.operations,
      "shop.QueryListOrders": {
        ...shop.operations["shop.QueryListOrders"]!,
        output: {
          type: "object",
          properties: {
            orders: { type: "array", items: order },
            groups: { type: "array", items: { $ref: "#/$defs/Bucket" } },
          },
        },
      },
    },
    $defs: {
      ...shop.$defs,
      Bucket: {
        type: "object",
        required: ["field", "value", "count", "criteria"],
        properties: {
          field: { type: "string" },
          value: {},
          display: { type: ["string", "null"] },
          count: { type: "integer" },
          criteria: { $ref: "#/$defs/Criteria" },
        },
      },
    },
  };
  const source = domainOf(grouped);
  assert.match(source, /import type \{ Bucket, Criteria \} from "@sincpro\/criteria";/);
  assert.equal(source.includes("export type Bucket"), false);
  assert.equal(source.includes("display?:"), false);
});

test("criteria is imported from its package, and only the definitions something reaches are written", () => {
  const source = domainOf(shop);
  assert.ok(source.includes('import type { Criteria } from "@sincpro/criteria";'));
  assert.ok(source.includes("  criteria?: Criteria;\n"));
  assert.ok(!source.includes("export type Criteria"));
  assert.ok(
    source.includes("export type Money = {\n  amount: number;\n  currency?: string;\n};"),
  );
  assert.ok(!source.includes("Unused"));
  assert.ok(source.includes("export type Line = {"));
});

test("every operation is a method called by who it is; how each wire reaches it is only data", () => {
  const source = clientFileOf(shop, options);
  assert.ok(
    source.includes(
      "export function clientOf(transport: OperationTransport, overrides?: Overrides<Api>): Api {\n  return apiOf(api, transport, overrides);\n}",
    ),
    source,
  );
  assert.ok(
    source.includes(
      'import { type ApiOf, apiOf, operation, type OperationTransport, type Overrides } from "@sincpro/client-framework";',
    ),
  );
  assert.ok(
    source.includes(
      "  CommandPayOrder: operation<dto.CommandPayOrder, dto.CommandPayOrderAnswer>({",
    ),
    source,
  );
  // The API groups it under the entity it works on, by its name without the entity's.
  assert.match(source, /\n {4}pay: operations\.CommandPayOrder,/);
  assert.match(
    source,
    /\n {2}QueryListOrders: operation<dto\.QueryListOrders \| undefined, dto\.\w+>\(\{/,
  );
  assert.ok(
    source.includes('rest: { method: "POST", path: "/orders/{order_id}/payments" },'),
  );
  assert.ok(source.includes('targets: { Order: "order_id" },'));
  assert.ok(source.includes('mcp: { tool: "pay_order" },'));
  assert.ok(source.includes("     * Published over REST, MCP."), source);
  // No wire is written into a method: no route, no verb, no REST helper.
  assert.doesNotMatch(
    source,
    /listRoute|pathFor|writeRoute|readRoute|transport\.(list|one|send)/,
  );
});

test("a Query is a method like any other: its input, its answer", () => {
  assert.ok(
    clientFileOf(shop, options).includes(
      "  QueryGetCaller: operation<dto.QueryGetCaller | undefined, dto.QueryGetCallerAnswer>({",
    ),
  );
});

test("a list under a record keeps its path as data; its collection is searched there", () => {
  const members: Metamodel = {
    ...shop,
    operations: {
      ...shop.operations,
      "shop.QueryListOrders": {
        ...shop.operations["shop.QueryListOrders"]!,
        input: {
          type: "object",
          properties: {
            criteria: { $ref: "#/$defs/Criteria" },
            customer_id: { type: "string" },
            state: { type: "string" },
          },
        },
      },
    },
    bindings: {
      rest: {
        ...shop.bindings!.rest,
        "shop.QueryListOrders": {
          method: "GET",
          path: "/v1/customers/{customer_id}/orders",
          path_fields: ["customer_id"],
        },
      },
    },
  };
  assert.ok(
    clientFileOf(members, options).includes(
      'rest: { method: "GET", path: "/customers/{customer_id}/orders" },',
    ),
  );
  // It is searched by the operation: its keys are the screen's parameters, its path REST's.
  assert.ok(
    entitiesFileOf(members, options).includes("    search: operations.QueryListOrders,"),
  );
});

test("an operation no wire publishes still has its method: the adapter says it is not there", () => {
  const unpublished: Metamodel = {
    ...shop,
    operations: { ...shop.operations, "shop.CommandRecount": operation({}) },
  };
  const source = clientFileOf(unpublished, options);
  assert.ok(
    source.includes(
      "  CommandRecount: operation<dto.CommandRecount | undefined, dto.CommandRecountAnswer>({",
    ),
    source,
  );
  // Of no entity: the context's own, at the top of the API.
  assert.match(source, /\n {2}recount: operations\.CommandRecount,/);
});

test("a path outside the base is refused, never sent half-right", () => {
  assert.throws(
    () => clientFileOf(shop, { base: "/v2" }),
    // The first operation by name is the one refused: the delete, now that `shop` has one.
    /shop\.CommandDeleteOrder is at \/v1\/orders\/\{id\}, outside the base \/v2/,
  );
});

test("an entity's operations come from what each one is for it: never a route", () => {
  const source = entitiesFileOf(shop, options);
  // What is asked of many is the collection's; of one, the record's. Neither holds the other's.
  const [head, rest] = source.split("  record: {");
  assert.match(head!, /export const orderEntity = defineEntity\(\{\n {2}name: "Order",/);
  assert.match(head!, /\n {2}collection: \{\n {4}search: operations\.QueryListOrders,/);
  assert.match(
    rest!,
    /^\n {4}get: operations\.QueryGetOrder,\n {4}save: operations\.CommandEditOrder,/,
  );
  // The edit stores the record, never one of its commands; a command goes by its name
  // without the entity's, and is of what its input names: an order, or none yet.
  assert.ok(!/commands: \{[^}]*CommandEditOrder/.test(source));
  assert.ok(rest!.includes("      pay: operations.CommandPayOrder,"), source);
  assert.ok(head!.includes("      place: operations.CommandPlaceOrder,"), source);
  assert.ok(source.includes('import { operations } from "./client";'));
  assert.doesNotMatch(source, /"(GET|POST|PUT|PATCH|DELETE) \/|dto\./);
  assert.ok(source.includes("export const entities = [orderEntity] as const;"));
});

test("a `Delete` removes the record, and is never one of its commands; it answers null", () => {
  const entities = entitiesFileOf(shop, options);
  assert.ok(
    entities.includes(
      "    save: operations.CommandEditOrder,\n    remove: operations.CommandDeleteOrder,",
    ),
    entities,
  );
  assert.ok(!/commands: \{[^}]*CommandDeleteOrder/.test(entities));
  // Its key under another name is the operation's `targets`' to say.
  const keyed: Metamodel = {
    ...shop,
    operations: {
      ...shop.operations,
      "shop.CommandDeleteOrder": {
        ...shop.operations["shop.CommandDeleteOrder"]!,
        targets: { Order: "order_id" },
      },
    },
    bindings: {
      rest: {
        ...shop.bindings!.rest,
        "shop.CommandDeleteOrder": {
          method: "DELETE",
          path: "/v1/orders/{order_id}",
          path_fields: ["order_id"],
        },
      },
    },
  };
  assert.ok(
    entitiesFileOf(keyed, options).includes("    remove: operations.CommandDeleteOrder,"),
  );
  // The client still calls it by who it is; how a DELETE travels is the REST adapter's.
  assert.ok(
    clientFileOf(shop, options).includes(
      "  CommandDeleteOrder: operation<dto.CommandDeleteOrder, dto.CommandDeleteOrderAnswer>({",
    ),
  );
  assert.ok(domainOf(shop).includes("export type CommandDeleteOrderAnswer = null;"));
});

test("a record stored through `Edit` is read with the caller's draft; one without, as it is", () => {
  const drafted = (over: Partial<Metamodel>): Metamodel => ({
    ...shop,
    ...over,
    operations: {
      ...shop.operations,
      "shop.QueryGetOrder": {
        ...shop.operations["shop.QueryGetOrder"]!,
        input: {
          type: "object",
          required: ["id"],
          properties: { id: { type: "string" }, draft: { type: "boolean" } },
        },
      },
      ...over.operations,
    },
  });
  assert.ok(entitiesFileOf(drafted({}), options).includes("    drafts: true,"));
  // No `Edit`: no draft is kept, so none is asked for.
  const { "shop.CommandEditOrder": _edit, ...withoutEdit } = drafted({}).operations;
  const source = entitiesFileOf({ ...drafted({}), operations: withoutEdit }, options);
  assert.ok(source.includes("    get: operations.QueryGetOrder,"));
  assert.ok(!source.includes("drafts"));
});

test("a value a record holds is a named type, never an entity nor a preloaded definition", () => {
  const domain = domainOf(shop);
  assert.ok(domain.includes("  delivery: Address;\n"));
  assert.ok(
    domain.includes("export type Address = {\n  city: string;\n  street: string;\n};"),
  );
  const metas = metasFileOf(shop, options);
  assert.ok(!metas.includes("addressMeta"), metas);
  assert.ok(!/address/i.test(entitiesFileOf(shop, options)));
  assert.deepEqual(Object.keys(metasOf(shop as unknown as ClientContract, "shop")).sort(), [
    "shop:line",
    "shop:order",
  ]);
});

test("a list of keys as a Command's target is the screen's to send: no `target`", () => {
  const archive: Metamodel = {
    ...shop,
    operations: {
      ...shop.operations,
      "shop.CommandArchiveOrders": operation({
        entities: ["Order"],
        targets: { Order: "order_ids" },
        input: {
          type: "object",
          required: ["order_ids"],
          properties: { order_ids: { type: "array", items: { type: "string" } } },
        },
      }),
    },
    bindings: {
      rest: {
        ...shop.bindings!.rest,
        "shop.CommandArchiveOrders": {
          method: "POST",
          path: "/v1/orders/archive",
          path_fields: [],
        },
      },
    },
  };
  // Its target holds many keys: it is done with several at once, so it is the collection's.
  const [many] = entitiesFileOf(archive, options).split("  record: {");
  assert.ok(many!.includes("      archive: operations.CommandArchiveOrders,"));
  assert.ok(clientFileOf(archive, options).includes('    many: ["Order"],'));
});

test("the context is named by its alias, else by its bounded context; a contract that names neither is refused", () => {
  const aliased: Metamodel = { ...shop, alias: "ventas" };
  assert.ok(
    domainFilesOf(aliased)["models.ts"]!.startsWith(
      "// The entities and value objects of «ventas» (shop), generated",
    ),
  );
  assert.ok(entitiesFileOf(aliased, options).includes('  boundedContext: "ventas",'));
  const { alias: _, ...own } = shop;
  assert.ok(
    domainFilesOf(own)["commands.ts"]!.startsWith(
      "// The Commands and Responses of «shop», generated",
    ),
  );
  const { bounded_context: __, ...nameless } = own;
  assert.throws(() => domainOf(nameless), /names no bounded context/);
});

test("model names keep Query and Command, and a model may be called as the factory", () => {
  const shape = shop.models["Order"]!;
  const named: Metamodel = {
    ...shop,
    models: { Order: shape, QueryOrder: shape, CommandOrder: shape, Define: shape },
    operations: { "shop.CommandPayDefine": operation({ entities: ["Define"] }) },
  };
  const metas = metasFileOf(named, options);
  assert.match(metas, /export const orderMeta: MetaOf<Models.Order> = \{/);
  assert.match(metas, /export const queryOrderMeta: MetaOf<Models.QueryOrder> = \{/);
  assert.match(metas, /export const commandOrderMeta: MetaOf<Models.CommandOrder> = \{/);
  const source = entitiesFileOf(named, options);
  assert.match(source, /import { defineEntity as describeEntity }/);
  assert.match(source, /export const defineEntity = describeEntity\(\{/);
  // Of one nobody answers there is a structure, and nothing else to write.
  assert.doesNotMatch(source, /orderEntity/);
  assert.match(source, /export const entities = \[\] as const/);
});

test("two ambiguous searches still generate the model without guessing its list", () => {
  assert.ok(
    entitiesFileOf(shop, options).includes(
      "Line · Not declared: 2 of role `search` (`QueryListLines`, `QueryLookupLines`) and none `own`.",
    ),
  );
  const owned: Metamodel = {
    ...shop,
    operations: {
      ...shop.operations,
      "shop.QueryListLines": { ...shop.operations["shop.QueryListLines"]!, own: true },
    },
  };
  assert.match(
    entitiesFileOf(owned, options),
    /name: "Line",\n.*\n.*\n {2}collection: \{\n {4}search: operations\.QueryListLines,/,
  );
});

test("two things with one TypeScript name are refused, naming both", () => {
  const types: Metamodel = {
    ...shop,
    models: { ...shop.models, QueryListOrders: { type: "object", properties: {} } },
  };
  assert.throws(
    () => domainOf(types),
    /operation shop\.QueryListOrders and model QueryListOrders are both "QueryListOrders"/,
  );
  const methods: Metamodel = {
    ...shop,
    operations: {
      ...shop.operations,
      "shop.QueryPayOrder": operation({ entities: ["Order"] }),
    },
    bindings: {
      rest: {
        ...shop.bindings!.rest,
        "shop.QueryPayOrder": { method: "POST", path: "/v1/pay", path_fields: [] },
      },
    },
  };
  assert.throws(
    () => clientFileOf(methods, options),
    /operation shop\.QueryPayOrder and operation shop\.CommandPayOrder are both "payOrder"/,
  );
  // An operation of the context's own named as an entity's group.
  const grouped: Metamodel = {
    ...shop,
    operations: { ...shop.operations, "shop.CommandOrder": operation({}) },
  };
  assert.throws(
    () => clientFileOf(grouped, options),
    /the operations of Order and operation shop\.CommandOrder are both "order"/,
  );
});

test("an interaction is its own group, and its methods keep the class's names", () => {
  const session: Metamodel = {
    ...shop,
    operations: {
      ...shop.operations,
      "shop.ValidatePurchase": operation({
        entities: ["Order"],
        targets: { Order: "id" },
        interaction: "BuyTicket",
        member: "validate",
      }),
      "shop.StartBuyTicket": operation({
        interaction: "BuyTicket",
        member: "start",
      }),
    },
  };
  const source = clientFileOf(session, options);
  assert.match(
    source,
    /buyTicketInteraction: \{\n(?:.*\n)*? {4}validate: operations\.ValidatePurchase,/,
  );
  assert.match(source, /\n {4}start: operations\.StartBuyTicket,/);
  assert.match(source, /\n {4}pay: operations\.CommandPayOrder,/);
  assert.equal(source.includes("validatePurchase"), false);
  assert.equal(source.includes("startBuyTicket"), false);
  assert.throws(
    () =>
      clientFileOf(
        {
          ...shop,
          operations: {
            ...shop.operations,
            "shop.ValidatePurchase": operation({ interaction: "BuyTicket" }),
          },
        },
        options,
      ),
    /operation shop\.ValidatePurchase of interaction "BuyTicket" names no member/,
  );
});

test("an operation goes where the contract says it does, whatever entity it answers", () => {
  const testing: Metamodel = {
    ...shop,
    operations: {
      ...shop.operations,
      "shop.SeedsAnOrderWaiting": operation({ group: "seeds", member: "an_order_waiting" }),
      "shop.RecordsOrder": operation({
        entities: ["Order"],
        group: "records",
        member: "order",
      }),
      "shop.Reset": operation({ group: "", member: "reset" }),
    },
  };
  const source = clientFileOf(testing, options);
  assert.match(
    source,
    /\n {2}seeds: \{\n(?:.*\n)*? {4}anOrderWaiting: operations\.SeedsAnOrderWaiting,/,
  );
  assert.match(source, /\n {2}records: \{\n(?:.*\n)*? {4}order: operations\.RecordsOrder,/);
  assert.match(source, /\n {2}reset: operations\.Reset,/);
  assert.match(source, /\n {4}pay: operations\.CommandPayOrder,/);
  assert.throws(
    () =>
      clientFileOf(
        {
          ...shop,
          operations: { ...shop.operations, "shop.Seeded": operation({ group: "seeds" }) },
        },
        options,
      ),
    /operation shop\.Seeded of group "seeds" names no member/,
  );
});

test("what the contract places keeps its name: two of one name, or one no client can call, are refused", () => {
  const placing = (operations: Metamodel["operations"]) => () =>
    clientFileOf({ ...shop, operations: { ...shop.operations, ...operations } }, options);

  assert.match(
    placing({ "shop.Slow": operation({ group: "slow_seeds", member: "one" }) })(),
    /\n {2}slowSeeds: \{\n(?:.*\n)*? {4}one: operations\.Slow,/,
  );
  assert.throws(
    placing({
      "shop.SeedsMakeOne": operation({ group: "seeds", member: "make_one" }),
      "shop.SeedsMakeone": operation({ group: "seeds", member: "makeOne" }),
    }),
    /shop\.SeedsMakeone and .*shop\.SeedsMakeOne are both "makeOne"/,
  );
  assert.throws(
    placing({ "shop.Odd": operation({ group: "slow-seeds", member: "one" }) }),
    /operation shop\.Odd of group "slow-seeds" names no member/,
  );
});

test("two operations a group would call alike keep their whole names: a new one renames none", () => {
  const alike: Metamodel = {
    ...shop,
    operations: {
      ...shop.operations,
      "shop.CommandPay": operation({ entities: ["Order"], targets: { Order: "order_id" } }),
    },
  };
  const source = clientFileOf(alike, options);
  assert.match(source, /\n {4}pay: operations\.CommandPay,/);
  assert.match(source, /\n {4}payOrder: operations\.CommandPayOrder,/);
});

test("a reference outside the metamodel is refused, never guessed", () => {
  const broken: Metamodel = {
    ...shop,
    operations: {
      "shop.CommandPayOrder": operation({ input: { $ref: "#/$defs/Nowhere" } }),
    },
  };
  assert.throws(() => domainOf(broken), /"#\/\$defs\/Nowhere" names no definition of shop/);
});

test("the generated files are checked by the compiler: this file only has to compile", () => {
  assert.equal(typeof useForgeAsGenerated, "function");
});

/** `shop` where the backend named some answers, as pydantic titles a Response DTO. */
function titled(titles: Readonly<Record<string, string>>): Metamodel {
  return {
    ...shop,
    operations: Object.fromEntries(
      Object.entries(shop.operations).map(([identity, one]) => [
        identity,
        titles[identity] === undefined
          ? one
          : {
              ...one,
              output: {
                title: titles[identity],
                type: "object",
                properties: { order_id: { type: "string" } },
              },
            },
      ]),
    ),
  };
}

test("an answer goes by the backend's own name, never under a second one", () => {
  const named = titled({ "shop.CommandPlaceOrder": "ResponsePlaceOrder" });
  const domain = domainOf(named);
  assert.ok(domain.includes("export type ResponsePlaceOrder = {\n  order_id?: string;\n};"));
  assert.ok(!domain.includes("CommandPlaceOrderAnswer"));
  assert.ok(clientFileOf(named, options).includes(", dto.ResponsePlaceOrder>({"));
  // Without a name of its own, as before.
  assert.ok(domain.includes("export type CommandPayOrderAnswer = null;"));
});

test("a Response two Commands answer with is one type, written once; a name two shapes share is nobody's", () => {
  const shared = titled({
    "shop.CommandPlaceOrder": "ResponseOrder",
    "shop.CommandPayOrder": "ResponseOrder",
  });
  const domain = domainOf(shared);
  assert.equal(domain.split("export type ResponseOrder = {").length - 1, 1);
  assert.ok(!domain.includes("CommandPlaceOrderAnswer"));
  assert.ok(!domain.includes("CommandPayOrderAnswer"));
  // Two different shapes under one title are two types: neither takes the name.
  const differ: Metamodel = {
    ...shared,
    operations: {
      ...shared.operations,
      "shop.CommandPayOrder": {
        ...shared.operations["shop.CommandPayOrder"]!,
        output: {
          title: "ResponseOrder",
          type: "object",
          properties: { paid: { type: "boolean" } },
        },
      },
    },
  };
  const two = domainOf(differ);
  assert.ok(!two.includes("export type ResponseOrder"));
  assert.ok(two.includes("export type CommandPlaceOrderAnswer = {"));
  // A name another type has is not taken either.
  const clash = domainOf(titled({ "shop.CommandPlaceOrder": "Order" }));
  assert.ok(clash.includes("export type CommandPlaceOrderAnswer = {"));
});

/** A context whose relation is published as the collection a read answers, and whose orders
 *  are exported: what sincpro_framework 3.33 writes. */
const ledger: Metamodel = {
  format: "sincpro.client-contract/1",
  bounded_context: "ledger",
  alias: "ledger",
  version: "v1",
  models: {
    Account: {
      type: "object",
      "x-sincpro": { identity: "id" },
      properties: {
        id: { type: "string", "x-sincpro": { type: "text" } },
        entries: {
          type: "object",
          properties: {
            items: { type: "array", items: { $ref: "#/$defs/Entry" } },
            count: { anyOf: [{ $ref: "#/$defs/Count" }, { type: "null" }] },
            cursor: { anyOf: [{ type: "string" }, { type: "null" }] },
          },
          required: ["items"],
          "x-sincpro": { type: "one2many", relation: "Entry", reference: true },
        },
      },
    },
    Entry: {
      type: "object",
      "x-sincpro": { identity: "id" },
      properties: { amount: { type: "string", "x-sincpro": { type: "number" } } },
    },
  },
  operations: {
    "ledger.QueryListEntries": operation({
      role: "search",
      query: true,
      entities: ["Entry"],
    }),
    "ledger.QueryExportEntries": operation({
      role: "export",
      query: true,
      entities: ["Entry"],
      input: {
        type: "object",
        properties: {
          criteria: { $ref: "#/$defs/Criteria" },
          cursor: { anyOf: [{ type: "string" }, { type: "null" }] },
          format: { type: "string", enum: ["parquet", "arrow", "jsonl"] },
        },
      },
      output: {
        type: "object",
        properties: { media_type: { type: "string" }, filename: { type: "string" } },
        "x-sincpro-streamed": ["application/vnd.apache.parquet"],
      },
    }),
  },
  $defs: {
    Criteria: { type: "object" },
    Count: {
      type: "object",
      properties: { value: { type: "integer" }, exact: { type: "boolean" } },
    },
  },
  bindings: {
    rest: {
      "ledger.QueryListEntries": { method: "GET", path: "/v1/entries", path_fields: [] },
      "ledger.QueryExportEntries": {
        method: "GET",
        path: "/v1/entries/export",
        path_fields: [],
      },
    },
  },
};

test("a relation published as a collection is an EntityCollection of its records", () => {
  const source = domainOf(ledger);

  assert.ok(source.includes("  entries?: EntityCollection<Entry>;\n"));
  assert.ok(!source.includes("export type Count"));
});

test("an export answers a Download, says it streams, and is the collection's", () => {
  const domain = domainOf(ledger);
  const client = clientFileOf(ledger, options);
  const entities = entitiesFileOf(ledger, options);

  assert.ok(domain.includes("export type QueryExportEntriesAnswer = Download;"));
  // Each file imports what it names: the answer's bytes, the record's collection.
  const files = domainFilesOf(ledger);
  assert.ok(
    files["commands.ts"]!.includes(
      'import type { Download } from "@sincpro/client-framework/server";',
    ),
  );
  assert.ok(
    files["models.ts"]!.includes(
      'import type { EntityCollection } from "@sincpro/client-framework/values";',
    ),
  );
  // The client calls it as any other; the adapter downloads what answers bytes.
  assert.ok(client.includes("    streamed: true,"), client);
  assert.ok(
    client.includes(
      "  QueryExportEntries: operation<dto.QueryExportEntries | undefined, dto.QueryExportEntriesAnswer>({",
    ),
    client,
  );
  assert.ok(entities.includes("    export: operations.QueryExportEntries,"), entities);
});

test("an export under a record's keys keeps its path as data", () => {
  const keyed: Metamodel = {
    ...ledger,
    bindings: {
      rest: {
        ...ledger.bindings!.rest,
        "ledger.QueryExportEntries": {
          method: "GET",
          path: "/v1/tenants/{tenant_id}/entries/export",
          path_fields: ["tenant_id"],
        },
      },
    },
  };
  assert.ok(
    clientFileOf(keyed, options).includes(
      'rest: { method: "GET", path: "/tenants/{tenant_id}/entries/export" },',
    ),
  );
});

/** sincpro_framework's `EntityRef`, as its JSON Schema publishes it (3.37). */
const entityRefSchema = {
  type: "string",
  format: "entity-ref",
  pattern: "^[^:]+\\.[A-Za-z_][A-Za-z0-9_]*:.+$",
  examples: ["billing.Invoice:01a1e6f2c0b37a4e9b1d2c3e4f5a6b7c"],
};

/** `shop` with a payment that names any record by its ref, and the backend's `Resolve`. */
const referring: Metamodel = {
  ...shop,
  models: {
    ...shop.models,
    Payment: {
      type: "object",
      "x-sincpro": { identity: "id" },
      properties: {
        id: { type: "string", "x-sincpro": { type: "text" } },
        subject: { ...entityRefSchema, "x-sincpro": { type: "text" } },
        paid_on: { type: "string", format: "date", "x-sincpro": { type: "date" } },
      },
    },
  },
  operations: {
    ...shop.operations,
    "shop.CommandConfirmPayment": operation({
      input: {
        type: "object",
        required: ["subject"],
        properties: {
          subject: entityRefSchema,
          origin: { anyOf: [entityRefSchema, { type: "null" }] },
        },
      },
      output: { $ref: "#/models/Payment" },
    }),
    // sincpro_framework's `Resolve`: an operation like any other of whoever publishes it.
    "shop.QueryResolve": operation({
      query: true,
      input: {
        type: "object",
        required: ["refs"],
        properties: { refs: { type: "array", items: entityRefSchema } },
      },
      output: {
        type: "object",
        properties: {
          records: {
            type: "array",
            items: {
              type: "object",
              required: ["ref"],
              properties: {
                ref: entityRefSchema,
                display: { type: "string" },
                record: { anyOf: [{ type: "object" }, { type: "null" }] },
              },
            },
          },
        },
      },
    }),
  },
  bindings: {
    rest: {
      ...shop.bindings!.rest,
      "shop.CommandConfirmPayment": {
        method: "POST",
        path: "/v1/payments/confirm",
        path_fields: [],
      },
      "shop.QueryResolve": { method: "GET", path: "/v1/refs", path_fields: [] },
    },
  },
};

test("a ref to a record of any bounded context is an EntityRef, imported; another text stays a string", () => {
  const files = domainFilesOf(referring);
  const domain = Object.values(files).join("\n");
  assert.ok(domain.includes("  subject: EntityRef;\n"), domain);
  assert.ok(domain.includes("  origin?: EntityRef | null;\n"));
  assert.ok(domain.includes("  refs: EntityRef[];\n"));
  assert.ok(domain.includes("    ref: EntityRef;\n  }>;"));
  // A record's field of that format too; a day is still the text the wire carries.
  assert.ok(files["models.ts"]!.includes("  paid_on: string;\n  subject: EntityRef;"));
  assert.ok(
    files["models.ts"]!.includes(
      'import type { EntityCollection, EntityRef } from "@sincpro/client-framework/values";',
    ),
  );
  assert.ok(
    files["commands.ts"]!.includes(
      'import type { EntityRef } from "@sincpro/client-framework/values";',
    ),
  );
  // A contract with no ref imports none.
  assert.ok(!domainOf(shop).includes("EntityRef"));
  // Resolving is the operation of whoever publishes it: a method like any other.
  assert.ok(
    clientFileOf(referring, options).includes(
      "  QueryResolve: operation<dto.QueryResolve, dto.QueryResolveAnswer>({",
    ),
  );
});

/** What sincpro_framework's trash DTOs are sent with (3.37): a record by its key, run dry or
 *  checked against the version read. */
const byKey: Operation["input"] = {
  type: "object",
  required: ["id"],
  properties: {
    id: { type: "string" },
    origin_version: { anyOf: [{ type: "integer" }, { type: "null" }] },
    dry_run: { type: "boolean" },
  },
};

/** `shop` with a trash: `Archive[Order]`, `Restore[Order]` and `Purge[Order]`. */
const trashed: Metamodel = {
  ...shop,
  operations: {
    ...shop.operations,
    "shop.CommandArchiveOrder": operation({
      role: "archive",
      entities: ["Order"],
      targets: { Order: "id" },
      dry_run: true,
      input: byKey,
      output: { type: "null" },
    }),
    "shop.CommandRestoreOrder": operation({
      role: "restore",
      entities: ["Order"],
      targets: { Order: "order_id" },
      dry_run: true,
      input: byKey,
      output: { type: "null" },
    }),
    "shop.CommandPurgeOrders": operation({
      role: "purge",
      entities: ["Order"],
      dry_run: true,
      input: {
        type: "object",
        required: ["older_than"],
        properties: {
          older_than: { type: "string", format: "duration" },
          dry_run: { type: "boolean" },
        },
      },
      output: { type: "null" },
    }),
  },
  bindings: {
    rest: {
      ...shop.bindings!.rest,
      "shop.CommandArchiveOrder": {
        method: "POST",
        path: "/v1/orders/{id}/archive",
        path_fields: ["id"],
      },
      "shop.CommandRestoreOrder": {
        method: "POST",
        path: "/v1/orders/{order_id}/restore",
        path_fields: ["order_id"],
      },
      "shop.CommandPurgeOrders": {
        method: "POST",
        path: "/v1/orders/purge",
        path_fields: [],
      },
    },
  },
};

test("a trash's Archive and Restore are the record's own, and its Purge the collection's; they answer null", () => {
  const entities = entitiesFileOf(trashed, options);
  assert.ok(
    entities.includes(
      [
        "    remove: operations.CommandDeleteOrder,",
        "    archive: operations.CommandArchiveOrder,",
        "    restore: operations.CommandRestoreOrder,",
      ].join("\n"),
    ),
    entities,
  );
  // Emptying the trash is done with all of them at once: it is the collection's.
  const [many] = entities.split("  record: {");
  assert.ok(many!.includes("      purge: operations.CommandPurgeOrders,"));
  for (const name of ["CommandArchiveOrder", "CommandRestoreOrder"])
    assert.ok(!new RegExp(`commands: \\{[^}]*${name}`).test(entities), name);
  // The client calls each by who it is, as any other operation.
  const client = clientFileOf(trashed, options);
  for (const name of ["CommandArchiveOrder", "CommandRestoreOrder", "CommandPurgeOrders"])
    assert.ok(
      client.includes(`  ${name}: operation<dto.${name}, dto.${name}Answer>({`),
      name,
    );
  const domain = domainOf(trashed);
  assert.ok(domain.includes("export type CommandPurgeOrdersAnswer = null;"));
  assert.ok(domain.includes("  older_than: string;\n"));
});

const discussed: Metamodel = {
  ...shop,
  operations: {
    ...shop.operations,
    "shop.QueryOrderTimeline": operation({
      role: "timeline",
      query: true,
      entities: ["Order"],
      targets: { Order: "id" },
      input: byKey,
    }),
    "shop.CommandPostOrderMessage": operation({
      role: "post_message",
      entities: ["Order"],
      targets: { Order: "id" },
      input: byKey,
    }),
    "shop.CommandEditOrderMessage": operation({
      role: "edit_message",
      entities: ["Order"],
      targets: { Order: "id" },
      input: byKey,
    }),
    "shop.CommandChangeOrderMessage": operation({
      role: "change_message",
      entities: ["Order"],
      targets: { Order: "id" },
      input: byKey,
    }),
    "shop.CommandReactToOrderMessage": operation({
      role: "react_to_message",
      entities: ["Order"],
      targets: { Order: "id" },
      input: byKey,
    }),
    "shop.QueryOrderMessageRevisions": operation({
      role: "message_revisions",
      query: true,
      entities: ["Order"],
      targets: { Order: "id" },
      input: byKey,
    }),
    "shop.CommandFollowOrder": operation({
      role: "follow",
      entities: ["Order"],
      targets: { Order: "id" },
      input: byKey,
    }),
    "shop.CommandReadOrder": operation({
      role: "mark_read",
      entities: ["Order"],
      targets: { Order: "id" },
      input: byKey,
    }),
  },
};

test("what is said about a record is its conversation, never its commands", () => {
  const entities = entitiesFileOf(discussed, options);
  assert.ok(
    entities.includes(
      [
        "  conversation: {",
        "    timeline: operations.QueryOrderTimeline,",
        "    post_message: operations.CommandPostOrderMessage,",
        "    edit_message: operations.CommandEditOrderMessage,",
        "    change_message: operations.CommandChangeOrderMessage,",
        "    react_to_message: operations.CommandReactToOrderMessage,",
        "    message_revisions: operations.QueryOrderMessageRevisions,",
        "    follow: operations.CommandFollowOrder,",
        "    mark_read: operations.CommandReadOrder,",
      ].join("\n"),
    ),
    entities,
  );
  for (const name of [
    "CommandPostOrderMessage",
    "CommandEditOrderMessage",
    "CommandChangeOrderMessage",
    "CommandReactToOrderMessage",
    "CommandFollowOrder",
    "CommandReadOrder",
  ])
    assert.ok(!new RegExp(`commands: \\{[^}]*${name}`).test(entities), name);
});

const chatted: Metamodel = {
  ...discussed,
  models: {
    ...discussed.models,
    Chat: {
      type: "object",
      required: [],
      "x-sincpro": { identity: "id" },
      properties: {
        id: { type: "string", "x-sincpro": { type: "text" } },
        kind: {
          type: "string",
          enum: ["direct", "group", "channel"],
          "x-sincpro": { type: "text" },
        },
        name: { type: "string", "x-sincpro": { type: "text" } },
      },
    },
  },
  operations: {
    ...discussed.operations,
    "shop.CommandReceiveOrderMessage": operation({
      role: "receive_message",
      entities: ["Order"],
      targets: { Order: "id" },
      input: byKey,
    }),
    "shop.QuerySearchChats": operation({ role: "search", query: true, entities: ["Chat"] }),
    "shop.CommandOpenChat": operation({ role: "open_chat", entities: ["Chat"] }),
    "shop.CommandOpenDirectChat": operation({ role: "open_direct_chat", entities: ["Chat"] }),
    "shop.CommandChangeChatMembers": operation({
      role: "change_chat_members",
      entities: ["Chat"],
      targets: { Chat: "id" },
      input: byKey,
    }),
    "shop.CommandEditChat": operation({
      role: "edit_chat",
      entities: ["Chat"],
      targets: { Chat: "id" },
      input: byKey,
    }),
    "shop.QueryMyChats": operation({ role: "chat_list", query: true, entities: ["Chat"] }),
  },
};

test("chats are a conversation of their own, and a message a channel brought one of its record's", () => {
  const entities = entitiesFileOf(chatted, options);
  assert.ok(
    entities.includes("    receive_message: operations.CommandReceiveOrderMessage,"),
    entities,
  );
  assert.ok(
    entities.includes(
      [
        "    open_chat: operations.CommandOpenChat,",
        "    open_direct_chat: operations.CommandOpenDirectChat,",
        "    change_chat_members: operations.CommandChangeChatMembers,",
        "    edit_chat: operations.CommandEditChat,",
        "    chat_list: operations.QueryMyChats,",
      ].join("\n"),
    ),
    entities,
  );
  for (const name of [
    "CommandOpenChat",
    "CommandChangeChatMembers",
    "CommandReceiveOrderMessage",
  ])
    assert.ok(!new RegExp(`commands: \\{[^}]*${name}`).test(entities), name);
});

test("two archives of one entity and none `own`: no archive, and the file says which", () => {
  const twice: Metamodel = {
    ...trashed,
    operations: {
      ...trashed.operations,
      "shop.CommandShelveOrder": { ...trashed.operations["shop.CommandArchiveOrder"]! },
    },
    bindings: {
      rest: {
        ...trashed.bindings!.rest,
        "shop.CommandShelveOrder": {
          method: "POST",
          path: "/v1/orders/{id}/shelve",
          path_fields: ["id"],
        },
      },
    },
  };
  const entities = entitiesFileOf(twice, options);
  assert.ok(!entities.includes("    archive:"));
  assert.ok(
    entities.includes(
      "archive: 2 of role `archive` (`CommandArchiveOrder`, `CommandShelveOrder`) and none `own`.",
    ),
    entities,
  );
});

test("the contract comes typed: metasOf reads it as generated, without a cast", async () => {
  const { contract } =
    await import("../../../support/forge-contract/project/adapters/generated/contract");
  assert.ok(Object.keys(metasOf(contract, "project")).length > 0);
});
