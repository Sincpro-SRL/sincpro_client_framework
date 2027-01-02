import { type Reorder, useCollection, useReorder } from "@sincpro/client-framework/react";
import {
  defineCollection,
  defineMeta,
  defineRecord,
  field,
  type RecordOf,
} from "@sincpro/client-framework/records";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";

import { installDocument } from "../../../support/screens/document";

const stepMeta = defineMeta({
  identity: "id",
  defaultOrder: "position",
  fields: { id: field.text(), position: field.integer({ widget: "handle" }) },
});
type Step = RecordOf<typeof stepMeta>;

/** A list of steps whose order is stored by whoever keeps them, and what it is asked to store. */
async function stepsOnScreen(store: (step: Step) => Promise<void>) {
  let held: readonly Step[] = [
    { id: "sand", position: 1000 },
    { id: "prime", position: 2000 },
    { id: "paint", position: 3000 },
  ];
  const written: Partial<Step>[] = [];
  const steps = defineCollection({
    meta: stepMeta,
    search: () =>
      Promise.resolve([...held].sort((one, other) => one.position - other.position)),
  });
  const step = defineRecord({
    meta: stepMeta,
    get: (id) => Promise.resolve(held.find((one) => one.id === id)!),
    save: async ({ original, values }) => {
      const next = { ...original, ...values } as Step;
      written.push({ id: next.id, position: next.position });
      await store(next);
      held = held.map((one) => (one.id === next.id ? next : one));
      return next;
    },
  });
  const { container } = installDocument();
  const root = createRoot(container());
  let now!: Reorder<Step>;
  function Screen() {
    now = useReorder(useCollection(steps), step, ({ id }) => id);
    return null;
  }
  const settled = () => act(() => new Promise<void>((done) => setTimeout(done, 5)));
  await act(async () => root.render(<Screen />));
  await settled();
  return {
    now: () => now,
    shown: () => now.rows.map(({ id }) => id),
    written,
    settled,
    leave: () => act(async () => root.unmount()),
  };
}

test("a row moved by hand is there at once, and one record is written", async () => {
  let arrive!: () => void;
  const travelling = new Promise<void>((done) => (arrive = done));
  const list = await stepsOnScreen(() => travelling);
  expect(list.shown()).toEqual(["sand", "prime", "paint"]);

  await act(async () => list.now().move?.("paint", "prime"));
  expect(list.shown(), "before anybody answered").toEqual(["sand", "paint", "prime"]);

  arrive();
  await list.settled();
  expect(list.shown()).toEqual(["sand", "paint", "prime"]);
  expect(list.written).toEqual([{ id: "paint", position: 1500 }]);
  expect(list.now().error).toBeNull();
  await list.leave();
});

test("a move that is refused goes back to what is stored, and says why until it is dismissed", async () => {
  const refused = new Error("Somebody else moved it");
  const list = await stepsOnScreen(() => Promise.reject(refused));
  await act(async () => list.now().move?.("paint", "sand"));
  await list.settled();
  expect(list.shown()).toEqual(["sand", "prime", "paint"]);
  expect(list.now().error).toBe(refused);

  await act(async () => list.now().dismiss());
  expect(list.now().error).toBeNull();
  await list.leave();
});

test("with nobody to store it, no row is moved", async () => {
  const steps = defineCollection({
    meta: stepMeta,
    rows: [{ id: "sand", position: 1000 }],
  });
  const { container } = installDocument();
  const root = createRoot(container());
  let now!: Reorder<Step>;
  function Screen() {
    now = useReorder(useCollection(steps), undefined, ({ id }) => id);
    return null;
  }
  await act(async () => root.render(<Screen />));
  expect(now.move).toBeUndefined();
  expect(now.reordering).toBeUndefined();
  await act(async () => root.unmount());
});
