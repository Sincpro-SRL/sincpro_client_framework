import assert from "node:assert/strict";

import { type OperationTransport, retryKeys } from "@sincpro/client-framework";
import { BoundedContext, Command, Feature } from "@sincpro/client-framework/core";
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

/** Who answers the screen an action is drawn in, and what it was asked. */
function answeringScreen(answer: unknown) {
  const asked: unknown[] = [];
  const screen: OperationTransport = {
    call: async (operation, input, options) => {
      asked.push([operation.identity, input, options]);
      return answer as never;
    },
  };
  return { screen, asked };
}

test("whoever draws an action runs it, and asks first what it would do", async () => {
  const charge = defineAction(dues, {
    id: "payments.charge",
    label: "Charge",
    command: clientOfDues.charge,
    body: ({ amount }) => ({ amount }),
  });
  const { screen, asked } = answeringScreen({ paid: true });
  const call = { operations: screen, meta: DUE_META, asked: { method: "cash" } };

  assert.equal(charge.isRehearsable, true);
  await charge.rehearse(OPEN, call);
  const answer = await charge.run(OPEN, { ...call, keys: retryKeys(() => "k-1") });

  assert.deepEqual(answer, { paid: true });
  const sent = { due_id: "due-1", amount: "60.00", method: "cash" };
  const signal = undefined;
  assert.deepEqual(asked, [
    ["payments.CommandChargeDue", { ...sent, dry_run: true }, { signal }],
    ["payments.CommandChargeDue", sent, { signal, idempotencyKey: "k-1" }],
  ]);
});

test("pressed again after no answer came, it is the same gesture; once answered, another one", async () => {
  const charge = defineAction(dues, {
    id: "payments.charge",
    label: "Charge",
    command: operations.charge,
  });
  const keys: unknown[] = [];
  let isAnswering = false;
  const screen: OperationTransport = {
    call: async (_operation, _input, options) => {
      keys.push(options?.idempotencyKey);
      if (!isAnswering) throw new Error("nobody answered");
      return null as never;
    },
  };
  const call = { operations: screen, keys: retryKeys() };

  await assert.rejects(charge.run(OPEN, call), /nobody answered/);
  isAnswering = true;
  await charge.run(OPEN, call);
  await charge.run(OPEN, call);

  assert.equal(keys[0], keys[1], "nobody knows whether the first was done");
  assert.notEqual(keys[1], keys[2], "another charge");
});

test("an operation that cannot say what it would do is never sent to ask it", async () => {
  const refund = defineAction(dues, {
    id: "payments.refund",
    label: "Refund",
    command: { ...operations.charge, dryRunnable: false },
  });
  const { screen, asked } = answeringScreen(null);

  assert.equal(refund.isRehearsable, false);
  await assert.rejects(
    refund.rehearse(OPEN, { operations: screen }),
    /does not declare dry-run support/,
  );
  assert.deepEqual(asked, [], "a server that does not know it would do the whole thing");
});

test("an action executes a use case of the application's own, and who draws it knows no difference", async () => {
  class CommandSettleDue extends Command<{ settled: string; reason: string }> {
    static readonly commandName = "CommandSettleDue";
    constructor(
      readonly dueId: string,
      readonly reason: string,
    ) {
      super();
    }
  }
  const keys: unknown[] = [];
  const paymentsBoundedContext = new BoundedContext("payments");
  paymentsBoundedContext.feature(
    CommandSettleDue,
    class SettleDue extends Feature<CommandSettleDue, { settled: string; reason: string }> {
      async execute({ dueId, reason }: CommandSettleDue) {
        keys.push(this.execution.idempotencyKey);
        return { settled: dueId, reason };
      }
    },
  );
  const settle = defineAction(dues, {
    id: "payments.settle",
    label: "Settle",
    boundedContext: paymentsBoundedContext,
    command: (due, { reason }) => new CommandSettleDue(due.id, String(reason)),
  });
  const { screen, asked } = answeringScreen(null);

  const answer = await settle.run(OPEN, {
    operations: screen,
    asked: { reason: "paid in cash" },
  });
  assert.deepEqual(answer, { settled: "due-1", reason: "paid in cash" });
  assert.deepEqual(asked, [], "nobody else is asked");
  assert.equal(keys.length, 1);
  assert.equal(settle.operation, undefined);
  assert.ok(settle.inputFor(OPEN, DUE_META) instanceof CommandSettleDue);
  assert.equal(settle.isRehearsable, false);
  await assert.rejects(
    settle.rehearse(OPEN, { operations: screen }),
    /"payments.settle" does not say what it would do/,
  );
});

test("one of the application's own that destroys says first what it would do", async () => {
  class CommandForget extends Command<null> {}
  const boundedContext = new BoundedContext("payments");
  const command = () => new CommandForget();
  const words = { id: "payments.forget", label: "Forget", destructive: true };
  assert.throws(
    () => defineAction(dues, { ...words, boundedContext, command }),
    /give it `rehearsal`/,
  );

  const forget = defineAction(dues, {
    ...words,
    boundedContext,
    command,
    rehearsal: (due) => ({ text: `${due.amount} is no longer owed`, data: {} }),
  });
  const { screen } = answeringScreen(null);
  assert.equal(forget.isRehearsable, true);
  assert.deepEqual(await forget.rehearse(OPEN, { operations: screen }), {
    text: "60.00 is no longer owed",
    data: {},
  });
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
