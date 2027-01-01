import assert from "node:assert/strict";

import {
  BoundedContext,
  defineMeta,
  entity,
  records,
  field,
  memoryTransport,
  operation,
  Query,
  readPage,
  restOperations,
  servicesWith,
} from "@sincpro/client-framework";
import { cachedOperations, queryKeyOf } from "@sincpro/client-framework/records";

const dueMeta = defineMeta({
  aggregate: "Due",
  identity: "id",
  fields: { id: field.text({ label: "Id" }) },
});
const dueEntity = entity<{ id: string }>("payments:due", { model: "Due" });
const dues = records(dueEntity, {
  search: operation({
    identity: "payments.QuerySearchDues",
    role: "search",
    query: true,
    entities: ["Due"],
    targets: {},
    rest: { method: "GET", path: "/dues" },
  }),
});

let requests = 0;
const operations = cachedOperations(
  restOperations(
    memoryTransport(
      { "/dues": { meta: dueMeta, rows: [{ id: "due-1" }] } },
      { observe: () => void (requests += 1) },
    ),
  ),
);
await readPage(operations, dues, {});
await readPage(operations, dues, {});
assert.equal(requests, 1, "the same question: from memory");

operations.changed({
  operation: "payments.CommandChargeDue",
  entities: ["Due"],
  keys: { Due: ["due-1"] },
});
await readPage(operations, dues, {});
assert.equal(requests, 2, "a write named the dues: asked again");

// A question of the application's own: its bounded context, its name and its values
class QueryPending extends Query<number> {
  constructor(readonly member_id: string) {
    super();
  }
}
const { Feature } = servicesWith<object>();
const paymentsBoundedContext = new BoundedContext("payments");
class ReadPending extends Feature<QueryPending, number> {
  async execute() {
    return 60;
  }
}
paymentsBoundedContext.feature(QueryPending, ReadPending);
assert.equal(
  queryKeyOf(paymentsBoundedContext, new QueryPending("m-1")),
  'payments|payments.QueryPending|{"member_id":"m-1"}',
);
