import assert from "node:assert/strict";

import {
  defineMeta,
  entity,
  records,
  field,
  memoryTransport,
  metaStore,
  operation,
  restOperations,
} from "@sincpro/client-framework";
import { defineList, ListingSession } from "@sincpro/client-framework/records";

type Due = { id: string; amount: number; state: string };
const dueMeta = defineMeta({
  aggregate: "Due",
  identity: "id",
  fields: { id: field.text(), amount: field.integer(), state: field.text() },
});
const dueEntity = entity<Due>("payments:due", { model: "Due" });
const dues = records(dueEntity, {
  search: operation<{ criteria?: unknown }, { items: Due[] }>({
    identity: "payments.QuerySearchDues",
    role: "search",
    query: true,
    entities: ["Due"],
    targets: {},
    rest: { method: "GET", path: "/dues" },
  }),
});
const rows: Due[] = Array.from({ length: 7 }, (_, index) => ({
  id: `due-${index + 1}`,
  amount: (index + 1) * 10,
  state: index % 2 === 0 ? "open" : "paid",
}));
const operations = restOperations(memoryTransport({ "/dues": { meta: dueMeta, rows } }));
const metas = metaStore();
metas.set(dues.key, dueMeta);

const session = new ListingSession<Due>({
  scope: {
    entity: dues,
    input: {},
    base: { pagination: { limit: 2 } },
    tree: undefined,
  },
  means: { operations, paging: "pages", maxRows: 100, page: undefined },
  metas,
  isFlat: false,
});
const leave = session.attend();
const answered = () => new Promise((done) => setTimeout(done, 5));
const shown = () => session.snapshot().rows.map(({ id }) => id);

session.filter({ field: "state", operator: "=", value: "open" });
session.orderBy({ field: "amount", descending: true });
await answered();
assert.deepEqual(shown(), ["due-7", "due-5"], "the greatest of all, not of the page");
session.next();
await answered();
assert.deepEqual(shown(), ["due-3", "due-1"]);
leave();

// A way of looking at them, with its name
const toCollect = defineList(dues, {
  id: "to-collect",
  title: "To collect",
  scope: { selection: { field: "state", operator: "=", value: "open" } },
});
assert.equal(toCollect.entity, dues);
