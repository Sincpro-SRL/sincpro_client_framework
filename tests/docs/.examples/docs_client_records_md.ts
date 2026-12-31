import assert from "node:assert/strict";

import {
  BoundedContext,
  boundedContextOperations,
  defineMeta,
  entityFromService,
  field,
  readPage,
  readRecord,
  type RecordService,
} from "@sincpro/client-framework";
import { type Criteria, criteria, fromRows } from "@sincpro/criteria";

class Movement {
  constructor(
    readonly id: number,
    readonly account: string,
    readonly amount: number,
  ) {}
  get isCredit() {
    return this.amount > 0;
  }
}

/** What the application knows how to do with them: here in memory. */
class BankMovements implements RecordService<Movement, number> {
  private rows = [new Movement(1, "savings", 100), new Movement(2, "current", -40)];
  async search(asked: Criteria<Movement>) {
    return fromRows(this.rows, { identity: "id" }).read(asked);
  }
  read(id: number) {
    return this.rows.find((one) => one.id === id);
  }
}

const bankBoundedContext = new BoundedContext("bank");
const movements = entityFromService("bank:movement", new BankMovements(), {
  boundedContext: bankBoundedContext,
  meta: defineMeta({
    aggregate: "Movement",
    identity: "id",
    fields: {
      id: field.integer({ label: "Number", readonly: true }),
      account: field.text({ label: "Account" }),
      amount: field.number({ label: "Amount" }),
    },
  }),
});

// what a list and a record on screen ask
const operations = boundedContextOperations(bankBoundedContext);
const page = await readPage(operations, movements, criteria().order("-amount").limit(1));
assert.equal(page.rows[0]?.account, "savings");

const { record } = await readRecord(operations, movements, "2");
assert.equal(record.isCredit, false); // the very object the service gave
assert.equal(movements.operations.edit, undefined); // it does not write: nothing offers to
