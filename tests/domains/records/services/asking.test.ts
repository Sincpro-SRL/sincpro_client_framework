import assert from "node:assert/strict";

import { defineRecord, operation, type OperationTransport } from "@sincpro/client-framework";
import type { Operation } from "@sincpro/client-framework/contracts";
import { runOnRecord } from "@sincpro/client-framework/records";
import { test } from "vitest";

/** What a command does to one record, whoever answers it. */
type Due = { id: string; member_id: string; concept: string };
const JUNE: Due = { id: "c-7", member_id: "m-1", concept: "June" };

const commandOn = (identity: string, targets: Record<string, string>): Operation =>
  operation({ identity, role: "command", query: false, entities: [], targets });
const charge = commandOn("payments.CommandChargeDue", { Due: "due_id" });
const block = commandOn("members.CommandBlockMember", { Member: "member" });
const due = defineRecord<Due>({ name: "Due", get: (id) => ({ ...JUNE, id }) });

function asking() {
  const sent: unknown[] = [];
  const operations: OperationTransport = {
    call: async (one, input) => {
      sent.push([one.identity, input]);
      return null as never;
    },
  };
  return { sent, operations };
}

test("an operation is sent the key of the record where it takes it", async () => {
  const { sent, operations } = asking();
  await runOnRecord(due, charge, { id: "c-7" }, { amount: 60 }, { operations });
  assert.deepEqual(sent, [["payments.CommandChargeDue", { due_id: "c-7", amount: 60 }]]);
});

test("one that acts on something else says on which, or never leaves", async () => {
  const { sent, operations } = asking();
  await assert.rejects(
    runOnRecord(due, block, { id: "c-7", record: JUNE }, {}, { operations }),
    /members\.CommandBlockMember acts on Member: neither Due nor what it was asked with/,
  );
  assert.deepEqual(sent, []);
  await runOnRecord(due, block, { id: "c-7" }, { member: "m-1" }, { operations });
  assert.deepEqual(sent, [["members.CommandBlockMember", { member: "m-1" }]]);
  // What the record itself says is enough: it holds the key of who owes it.
  const release = commandOn("members.CommandReleaseMember", { Member: "member_id" });
  await runOnRecord(due, release, { id: "c-7", record: JUNE }, {}, { operations });
  assert.deepEqual(sent.at(-1), ["members.CommandReleaseMember", { member_id: "m-1" }]);
});

test("a record nobody named is the only thing its operation acts on", async () => {
  const { sent, operations } = asking();
  const nameless = defineRecord<Due>({});
  await runOnRecord(nameless, charge, { id: "c-7" }, {}, { operations });
  assert.deepEqual(sent, [["payments.CommandChargeDue", { due_id: "c-7" }]]);
});

test("a use case of the application is handed the record, read first when it is not in hand", async () => {
  const seen: unknown[] = [];
  const settle = async (one: Due, { method }: { method: string }) => {
    seen.push([one.concept, method]);
    return one.id;
  };
  const answer = await runOnRecord<string>(
    due,
    settle as never,
    { id: "c-9" },
    { method: "cash" },
  );
  assert.equal(answer, "c-9");
  assert.deepEqual(seen, [["June", "cash"]]);
});
