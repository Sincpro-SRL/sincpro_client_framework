import assert from "node:assert/strict";

import {
  answeredByStore,
  BoundedContext,
  boundedContextOperations,
  defineMeta,
  Feature,
  field,
  memoryStore,
  ownEntity,
  readPage,
  type RemoteCommand,
} from "@sincpro/client-framework";

type Ticket = { uuid: string; number: string; total: string; version: number };
const ticketMeta = defineMeta({
  aggregate: "Ticket",
  identity: "uuid",
  display: "number",
  fields: {
    uuid: field.text({ readonly: true }),
    number: field.text({ label: "Number" }),
    total: field.number({ label: "Total", exact: true }),
    version: field.integer({ readonly: true }),
  },
});

// domain/ — no contract brings it
const tickets = ownEntity<Ticket>("register:ticket", { meta: ticketMeta });

// infrastructure/ — who keeps them
const store = memoryStore<Ticket>(ticketMeta, [
  { uuid: "t-1", number: "A-1", total: "60.00", version: 1 },
  { uuid: "t-2", number: "A-2", total: "15.00", version: 1 },
]);
const registerBoundedContext = new BoundedContext("register").extend(
  answeredByStore(tickets, store),
);

// What a screen has: useListing(tickets), useRecord(tickets, "t-1")
const operations = boundedContextOperations(registerBoundedContext);
const page = await readPage(operations, tickets, {
  selection: { field: "total", operator: ">", value: 20 },
});
assert.deepEqual(
  page.rows.map((one) => one.number),
  ["A-1"],
);

// A rule of the area: a use case of its operation, whoever keeps the records
class TotalIsNegative extends Error {
  static readonly failureKind = "domain";
}
type Edit = { uuid: string; values: Partial<Ticket> };
registerBoundedContext.feature(
  tickets.operations.edit!,
  class StoreTicket extends Feature<RemoteCommand<Edit>, unknown> {
    async execute({ uuid, values }: RemoteCommand<Edit>) {
      if (Number(values.total ?? 0) < 0) throw new TotalIsNegative("A ticket owes nothing");
      return { record: await store.save!({ key: uuid, values }) };
    }
  },
  { name: "StoreTicket" },
);
await assert.rejects(
  operations.call(tickets.operations.edit!, { uuid: "t-1", values: { total: "-1" } }),
  TotalIsNegative,
);
