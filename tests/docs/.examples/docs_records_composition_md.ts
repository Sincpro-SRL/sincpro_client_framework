import assert from "node:assert/strict";

import {
  apiOf,
  defineMeta,
  entity,
  records,
  field,
  operation,
  type OperationTransport,
} from "@sincpro/client-framework";
import {
  addedTo,
  type ApplicationModule,
  defineAction,
  extensionPoint,
  joinedModules,
} from "@sincpro/client-framework/records";

// payments — it owns the due, and opens a place beside it
type Due = { id: string; state: string };
const dueEntity = entity<Due>("payments:due", { model: "Due" });
const dues = records(dueEntity, {
  search: operation<{ criteria?: unknown }, { items: Due[] }>({
    identity: "payments.QuerySearchDues",
    role: "search",
    query: true,
    entities: ["Due"],
    targets: {},
  }),
});
const dueMeta = defineMeta({
  aggregate: "Due",
  identity: "id",
  fields: { id: field.text(), state: field.text() },
});
const besideDue = extensionPoint<{ text: string }>("payments.due.beside");
const sent: unknown[] = [];
const server: OperationTransport = {
  call: async (_operation, input) => {
    sent.push(input);
    return { paid: true } as never;
  },
};
const paymentsClient = apiOf(
  {
    charge: operation<{ due_id: string }, { paid: boolean }>({
      identity: "payments.CommandChargeDue",
      role: "command",
      query: false,
      entities: ["Due"],
      targets: { Due: "due_id" },
    }),
  },
  server,
);
const charge = defineAction(dues, {
  id: "payments.charge",
  label: "Charge",
  command: paymentsClient.charge,
  when: { field: "state", operator: "=", value: "open" },
});
const payments: ApplicationModule = {
  name: "payments",
  entities: [dues],
  actions: [charge],
};

// accounting — it knows payments; payments does not know it
const accounting: ApplicationModule = {
  name: "accounting",
  additions: [besideDue.add({ id: "accounting.entry", text: "Its journal entry" })],
};

const application = joinedModules([payments, accounting]);
assert.deepEqual(
  addedTo(besideDue, application.additions).map(({ text }) => text),
  ["Its journal entry"],
);

// Whoever draws the due offers what holds on it, and executes the same operation
const due = { id: "due-1", state: "open" };
const offered = application.actions.filter((one) => one.isOfferedOn(due, dueMeta));
assert.deepEqual(
  offered.map((one) => one.labelOn(due)),
  ["Charge"],
);
await charge.run(charge.inputFor(due, dueMeta), { operations: server });
assert.deepEqual(sent, [{ due_id: "due-1" }]);
assert.equal(charge.isOfferedOn({ ...due, state: "paid" }, dueMeta), false);
