import assert from "node:assert/strict";

import { defineRecord } from "@sincpro/client-framework";
import { type RecordReading, useRecord } from "@sincpro/client-framework/react";
import { useStored } from "@sincpro/client-framework/screens";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { test } from "vitest";

import { installDocument } from "../../../support/screens/document";

/** What a screen goes on with once a record is stored: as it was left, never as it was typed. */
type Payment = { id: string; number: string | null; amount: number };

/** Who has them: it gives each one its number when it stores it. */
function till() {
  const stored = new Map<string, Payment>([["P-7", { id: "P-7", number: null, amount: 60 }]]);
  const store = (id: string, values: Partial<Payment>) => {
    const one = { id, amount: 0, ...stored.get(id), ...values, number: `R-${id}` };
    stored.set(id, one);
    return one;
  };
  return { stored, store };
}

async function mounted(useScreen: () => RecordReading<Payment>, told: Payment[]) {
  const { container } = installDocument();
  const root = createRoot(container());
  let now!: { payment: RecordReading<Payment>; store: () => Promise<boolean> };
  function Screen() {
    const payment = useScreen();
    now = { payment, store: useStored(payment, (stored) => told.push(stored)) };
    return null;
  }
  const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 5)));
  await act(async () => root.render(<Screen />));
  await settle();
  return {
    now: () => now,
    after: async (gesture: () => unknown) => {
      await act(async () => void (await gesture()));
      await settle();
    },
    close: () => act(async () => root.unmount()),
  };
}

test("what is told is what it became: the number whoever stored it gave it", async () => {
  const told: Payment[] = [];
  const { stored, store } = till();
  const payment = defineRecord<Payment>({
    get: (id) => stored.get(id),
    save: ({ id, values }) => store(id, values),
  });
  const screen = await mounted(() => useRecord(payment, "P-7"), told);
  await screen.after(() => screen.now().payment.edit.set("amount", 80));
  assert.deepEqual(told, []);
  await screen.after(() => screen.now().store());
  assert.deepEqual(told, [{ id: "P-7", number: "R-P-7", amount: 80 }]);
  await screen.close();
});

test("it is told once it is read back, however long whoever has it takes", async () => {
  const told: Payment[] = [];
  const { stored, store } = till();
  const reads: (() => void)[] = [];
  const payment = defineRecord<Payment>({
    get: (id) =>
      new Promise((answer) => {
        reads.push(() => answer(stored.get(id)));
      }),
    save: ({ id, values }) => store(id, values),
  });
  const screen = await mounted(() => useRecord(payment, "P-7"), told);
  await screen.after(() => reads.shift()?.());
  await screen.after(() => screen.now().payment.edit.set("amount", 80));
  await screen.after(() => screen.now().store());
  // Stored, and on screen it still is the one of before: nobody is told yet.
  assert.equal(screen.now().payment.record?.number, null);
  assert.deepEqual(told, []);
  await screen.after(() => reads.shift()?.());
  assert.deepEqual(told, [{ id: "P-7", number: "R-P-7", amount: 80 }]);
  await screen.close();
});

test("one that was refused is told to nobody, and a new one says its key", async () => {
  const told: Payment[] = [];
  let isClosed = true;
  const { stored, store } = till();
  const payment = defineRecord<Payment>({
    get: (id) => stored.get(id),
    create: (values) => {
      if (isClosed) throw new Error("the cash register is closed");
      return store("P-8", values);
    },
  });
  const screen = await mounted(() => useRecord(payment, { new: { amount: 50 } }), told);
  await screen.after(() => screen.now().payment.edit.set("amount", 55));
  await screen.after(() => screen.now().store());
  assert.deepEqual(told, []);
  isClosed = false;
  await screen.after(() => screen.now().store());
  assert.deepEqual(told, [{ id: "P-8", number: "R-P-8", amount: 55 }]);
  await screen.close();
});
