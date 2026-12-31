import assert from "node:assert/strict";

import { defineAction, holdsOn } from "@sincpro/client-framework/records";
import { test } from "vitest";

import { clientOfDues, type Due, DUE_META, dues, operations } from "../../../support/dues";

const OPEN: Due = { id: "due-1", state: "open", amount: "60.00", member_id: "m-1" };
const PAID: Due = { ...OPEN, id: "due-2", state: "paid" };

test("an action is one, whoever draws it: its words, when it is offered and what it sends", () => {
  const charge = defineAction(dues, {
    id: "payments.charge",
    label: ({ amount }) => `Charge ${amount}`,
    command: clientOfDues.charge,
    body: ({ amount }) => ({ amount }),
    when: { field: "state", operator: "=", value: "open" },
    disabled: ({ amount }) => amount === "0.00",
    primary: true,
    look: { icon: "receipt" },
  });
  assert.equal(charge.entity.key, dues.key);
  assert.equal(charge.labelOn(OPEN), "Charge 60.00");
  assert.equal(charge.isOfferedOn(OPEN, DUE_META), true);
  assert.equal(charge.isOfferedOn(PAID, DUE_META), false);
  assert.equal(charge.isDisabledOn({ ...OPEN, amount: "0.00" }), true);
  assert.deepEqual(charge.look, { icon: "receipt" });
  assert.equal(charge.operation, operations.charge);
  assert.deepEqual(charge.inputFor(OPEN, DUE_META, { method: "cash" }), {
    due_id: "due-1",
    amount: "60.00",
    method: "cash",
  });
});

test("one that says nothing is offered on every record, and is neither the first nor a danger", () => {
  const remind = defineAction(dues, {
    id: "payments.remind",
    label: "Remind",
    command: operations.charge,
  });
  assert.equal(remind.isOfferedOn(PAID, DUE_META), true);
  assert.equal(remind.isDisabledOn(PAID), false);
  assert.equal(remind.primary, false);
  assert.equal(remind.destructive, false);
});

test("a function of one's own calls no operation: it is refused where it is written", () => {
  assert.throws(
    () =>
      defineAction(dues, {
        id: "payments.nothing",
        label: "Nothing",
        command: async () => undefined,
      }),
    /"payments.nothing" sends nothing/,
  );
});

test("an operation on another entity's record has to be told which one", () => {
  const block = defineAction(dues, {
    id: "members.block",
    label: "Block the member",
    command: operations.blockMember,
  });
  assert.deepEqual(
    block.inputFor(OPEN, DUE_META),
    { member_id: "m-1" },
    "the record names it",
  );
  assert.throws(
    () => block.inputFor({ id: "due-3", state: "open" }, DUE_META),
    /acts on Member: neither the record nor its `body` says which/,
  );
});

test("an expression is read with the model; without one in hand, it is left to the server", () => {
  const isOpen = { field: "state", operator: "=", value: "open" } as const;
  assert.equal(holdsOn<Due>(isOpen, PAID, DUE_META), false);
  assert.equal(holdsOn<Due>(isOpen, PAID, null), true);
  assert.equal(
    holdsOn<Due>(({ amount }) => amount !== "0.00", PAID, null),
    true,
  );
  assert.equal(holdsOn(undefined, PAID, DUE_META), true);
});
