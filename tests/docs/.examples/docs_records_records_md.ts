import assert from "node:assert/strict";

import {
  defineMeta,
  entity,
  records,
  field,
  metaStore,
  operation,
  type OperationTransport,
  retryKeys,
  TransportError,
} from "@sincpro/client-framework";
import { explain, RecordSession } from "@sincpro/client-framework/records";

type Due = { id: string; due_date: string };
const about = { entities: ["Due"], targets: { Due: "id" } };
const dueEntity = entity<Due>("payments:due", { model: "Due" });
const dues = records(dueEntity, {
  search: operation<{ criteria?: unknown }, { items: Due[] }>({
    ...about,
    targets: {},
    identity: "payments.QuerySearchDues",
    role: "search",
    query: true,
  }),
  get: operation<{ id: string }, { due: Due }>({
    ...about,
    identity: "payments.QueryDue",
    role: "get",
    query: true,
  }),
  edit: operation<{ id: string; values: Partial<Due> }, { due: Due }>({
    ...about,
    identity: "payments.CommandEditDue",
    role: "edit",
    query: false,
  }),
});

let stored: Due = { id: "due-1", due_date: "2026-12-31" };
const operations = {
  call: async ({ role }: { role: string }, input: { values?: Partial<Due> }) => {
    if (role === "edit") stored = { ...stored, ...input.values };
    return { due: stored };
  },
} as unknown as OperationTransport;
const metas = metaStore();
metas.set(
  dues.key,
  defineMeta({
    aggregate: "Due",
    identity: "id",
    fields: { id: field.text({ readonly: true }), due_date: field.date() },
  }),
);

const source = { entity: dues, operations, metas };
const session = new RecordSession({
  source,
  given: "due-1",
  start: undefined,
  retries: retryKeys(),
});
session.read(source);
await new Promise((done) => setTimeout(done));
assert.equal(session.snapshot().reading.status, "ready");

session.set("due_date", "2027-01-31");
assert.equal(session.snapshot().values["due_date"], "2027-01-31");
assert.equal(await session.save(), true);
assert.equal(stored.due_date, "2027-01-31");

// What a person is told of a refusal
const refused = new TransportError("/dues/due-1", 409, {
  kind: "conflict",
  next_step: "refresh_and_retry",
  title: "Conflict",
  status: 409,
  reason: "STALE",
} as never);
assert.equal(explain(refused).heading, "Someone changed it first");
