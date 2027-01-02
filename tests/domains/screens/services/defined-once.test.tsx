import { defineCollection, defineMeta, defineRecord, field } from "@sincpro/client-framework";
import { useAggregates, useCollection, useRecord } from "@sincpro/client-framework/react";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";

import { installDocument } from "../../../support/screens/document";

/**
 * A definition is known by being the one it is, so one written inside the component that draws it is
 * another on every draw. What a person has to do about it is said, where React only says that it gave up.
 */
const orderMeta = defineMeta({
  aggregate: "Order",
  identity: "id",
  fields: { id: field.text({ readonly: true }), customer: field.text() },
});
const ana = { id: "o-1", customer: "Ana" };

/** Draws it, and then again, as anything that happens on a screen does. */
async function drawTwice(useScreen: () => unknown) {
  const { container } = installDocument();
  const root = createRoot(container());
  let again!: () => void;
  let now: unknown;
  function Screen() {
    const [, setRound] = useState(0);
    again = () => setRound((round) => round + 1);
    now = useScreen();
    return null;
  }
  try {
    await act(async () => root.render(<Screen />));
    await act(async () => again());
    return now;
  } finally {
    await act(async () => root.unmount());
  }
}

test("defined while it is drawn, it says what to do about it", async () => {
  const search = async () => [ana];
  await expect(
    drawTwice(() =>
      useCollection(defineCollection({ name: "Order", meta: orderMeta, search })),
    ),
  ).rejects.toThrow(
    '"Order" is defined again on every draw, and each one is another: write its ' +
      "`defineCollection` outside of the component",
  );
  const record = () => defineRecord({ name: "Order", meta: orderMeta, get: async () => ana });
  await expect(drawTwice(() => useRecord(record(), "o-1"))).rejects.toThrow(
    "write its `defineRecord` outside of the component",
  );
  await expect(
    drawTwice(() => useAggregates({ order: { record: record(), opened: "o-1" } })),
  ).rejects.toThrow("write its `defineRecord` outside of the component");
});

test("what is in hand may be written there, and another definition may take its place", async () => {
  const rows = await drawTwice(() => useCollection([{ ...ana }], { meta: orderMeta }).rows);
  expect(rows).toEqual([ana]);
  const value = await drawTwice(() => useRecord({ ...ana }, { meta: orderMeta }).record);
  expect(value).toEqual(ana);

  const [open, paid] = ["open", "paid"].map((name) =>
    defineCollection({ name, meta: orderMeta, rows: [{ ...ana, customer: name }] }),
  );
  let draws = 0;
  const shown = await drawTwice(() => {
    draws += 1;
    return useCollection(draws === 1 ? open! : paid!).rows;
  });
  expect(shown).toEqual([{ id: "o-1", customer: "paid" }]);
});
