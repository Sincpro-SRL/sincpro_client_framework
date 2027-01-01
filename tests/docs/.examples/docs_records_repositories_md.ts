import assert from "node:assert/strict";

import {
  AnsweredByRepository,
  BoundedContext,
  defineMeta,
  entity,
  field,
  MemoryRepository,
  type OperationTransport,
  readPage,
  readRecord,
  type RecordChange,
  type RecordRepository,
  records,
  type RemoteCommand,
} from "@sincpro/client-framework";
import { repositoryChecks } from "@sincpro/client-framework/testing";
import type { Criteria } from "@sincpro/criteria";
import { answer } from "@sincpro/criteria/engine";

type Due = { id: string; concept: string; amount: string; version: number };
const dueMeta = defineMeta({
  aggregate: "Due",
  identity: "id",
  display: "concept",
  fields: {
    id: field.text({ readonly: true }),
    concept: field.text({ required: true }),
    amount: field.text(),
    version: field.integer({ readonly: true }),
  },
});
const dueEntity = entity<Due>("payments:due", { model: "Due", meta: dueMeta });

type Movement = { reference: string; detail: string; total: string };
const dueOf = ({ reference, detail, total }: Movement): Due => ({
  id: reference,
  concept: detail,
  amount: total,
  version: 1,
});

class BankDues implements RecordRepository<Due> {
  constructor(private readonly movements: readonly Movement[]) {}

  /** The bank filters nothing: what it brings is filtered, ordered and paged here. */
  async search(criteria: Criteria<Due>) {
    return answer(this.movements.map(dueOf), criteria, dueMeta);
  }
  async get(id: string) {
    const movement = this.movements.find(({ reference }) => reference === id);
    return movement === undefined ? null : dueOf(movement);
  }
}

const movements: Movement[] = [
  { reference: "B-1", detail: "January", total: "60.00" },
  { reference: "B-2", detail: "February", total: "45.00" },
  { reference: "B-3", detail: "March", total: "60.00" },
];
const paidAtTheBank = records(dueEntity, new BankDues(movements));

// No server answers this screen, and none is asked.
const nobody: OperationTransport = {
  call: () => Promise.reject(new Error("a server was asked")),
};
const page = await readPage(nobody, paidAtTheBank, {
  selection: { field: "amount", operator: "=", value: "60.00" },
  order: [{ field: "concept" }],
});
assert.deepEqual(
  page.rows.map(({ concept }) => concept),
  ["January", "March"],
);
assert.equal((await readRecord(nobody, paidAtTheBank, "B-2")).record.concept, "February");
assert.deepEqual(Object.keys(paidAtTheBank.operations).sort(), ["commands", "get", "search"]);

const checks = await repositoryChecks({
  entity: dueEntity,
  holding: (rows) =>
    new BankDues(
      rows.map(({ id, concept, amount }) => ({
        reference: id,
        detail: concept,
        total: amount,
      })),
    ),
  rows: movements.map(dueOf),
  orderBy: "concept",
});
for (const { check } of checks) await check(); // test(name, check), in a test file
assert.equal(checks.length, 5);

class CashIsClosed extends Error {
  static readonly failureKind = "domain";
}
const cash = { isOpen: false };
const paymentsBoundedContext = new BoundedContext<{ cash: typeof cash }>("payments");
paymentsBoundedContext.addDependency("cash", cash);

const inHand = new MemoryRepository(dueEntity, movements.map(dueOf));
const dues = records(dueEntity, inHand, { boundedContext: paymentsBoundedContext });

class SaveDue extends AnsweredByRepository<RecordChange<Due>, Due> {
  declare readonly cash: { isOpen: boolean };

  override async execute(change: RemoteCommand<RecordChange<Due>, Due>): Promise<Due> {
    if (!this.cash.isOpen) throw new CashIsClosed("The cash register is closed");
    return super.execute(change);
  }
}
paymentsBoundedContext.feature(dues.operations.edit, SaveDue);

const original = inHand.rows[0]!;
const change = { id: "B-1", original, form: original, changed: ["amount"], draft: null };
const stored = () => dues.access(nobody).save({ ...change, values: { amount: "50.00" } });

await assert.rejects(stored, /cash register is closed/);
cash.isOpen = true;
await stored();
assert.equal(inHand.rows[0]?.amount, "50.00");
