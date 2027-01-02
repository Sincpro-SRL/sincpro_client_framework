import assert from "node:assert/strict";

import {
  defineCollection,
  defineEntity,
  defineList,
  defineRecord,
} from "@sincpro/client-framework";
import { readFirstPage } from "@sincpro/client-framework/collections";
import { recordKeyOf, recordNameOf, valueAt } from "@sincpro/client-framework/fields";
import {
  useAggregates,
  useCollection,
  useGroups,
  usePivot,
  useRecord,
  useSelection,
  useStages,
  useTree,
} from "@sincpro/client-framework/react";
import { summaryOf } from "@sincpro/client-framework/records";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expectTypeOf, test } from "vitest";

import { installDocument } from "../../../support/screens/document";

/**
 * A structure is whatever a program writes one with: an interface, a class with its methods — what the
 * tables of a phone answer —, a type. None of them has to be a loose record of fields.
 */
interface Due {
  id: string;
  concept: string;
  state: string;
}

/** What an object-relational mapper answers: an instance, with what it knows how to do. */
class Visit {
  constructor(
    readonly id: string,
    public name: string,
    public parent: string | null = null,
  ) {}

  get label() {
    return `${this.id} · ${this.name}`;
  }
}

const DUES: readonly Due[] = [
  { id: "d-1", concept: "June", state: "paid" },
  { id: "d-2", concept: "July", state: "open" },
];
const VISITS = [new Visit("v-1", "Shop"), new Visit("v-2", "Depot", "v-1")];

test("every hook of many data and of one takes an interface and a class", async () => {
  const { container } = installDocument();
  const root = createRoot(container());
  function useScreen() {
    const dues = useCollection(DUES);
    const visits = useCollection(VISITS, { tree: "parent" });
    return {
      dues,
      selection: useSelection(dues),
      groups: useGroups(dues),
      stages: useStages(dues, "state"),
      pivot: usePivot(dues, { rows: { field: "state" }, columns: { field: "concept" } }),
      visits,
      tree: useTree(visits),
      byVisit: usePivot(visits, { rows: "name", measures: {} }),
      visit: useRecord(VISITS[1]!, { save: () => undefined }),
    };
  }
  let now!: ReturnType<typeof useScreen>;
  function Screen() {
    now = useScreen();
    return null;
  }
  await act(async () => root.render(<Screen />));
  await act(() => new Promise<void>((done) => setTimeout(done, 5)));

  expectTypeOf(now.dues.rows).toEqualTypeOf<Due[]>();
  expectTypeOf(now.visits.rows).toEqualTypeOf<Visit[]>();
  // The rows are the very instances: what they know how to do is at hand.
  assert.deepEqual(
    now.visits.rows.map((visit) => visit.label),
    ["v-1 · Shop"],
  );
  assert.equal(now.byVisit.total.count, 2);
  await act(async () => now.visits.pin?.(["name", "=", "Depot"]));
  assert.equal(now.byVisit.total.count, 1);
  assert.deepEqual(now.byVisit.rows[0]?.names, ["Depot"]);
  await act(async () => now.selection.toggle("d-2"));
  assert.equal(now.selection.size, 1);
  assert.equal(now.visit.record?.label, "v-2 · Depot");
  await act(async () => now.visit.edit.set("name", "Old depot"));
  assert.deepEqual(now.visit.edit.changed, { name: "Old depot" });
  await act(async () => root.unmount());
});

test("so does what is asked with nobody drawing, and what says how one reads", async () => {
  const dues = defineCollection<Due>({ rows: DUES, name: "Due" });
  const page = await readFirstPage(dues, { order: [{ field: "concept" }] });
  assert.deepEqual(
    page.rows.map(({ concept }) => concept),
    ["July", "June"],
  );
  const due = defineEntity<Due>({ boundedContext: "shop", name: "Due", collection: dues });
  const open = defineList(due, {
    id: "open",
    title: "Open",
    criteria: { selection: { field: "state", operator: "=", value: "open" } },
  });
  assert.equal((await readFirstPage(open)).rows.length, 1);
  const [shop] = VISITS;
  assert.equal(recordKeyOf(null, shop!), "v-1");
  assert.equal(recordNameOf(null, shop!), "Shop");
  assert.equal(valueAt(null, shop!, "label"), "v-1 · Shop");
  assert.equal(summaryOf(null, DUES[0]!).state, "paid");
});

test("several objects with their methods are typed in one screen and stored with one save", async () => {
  const { container } = installDocument();
  const root = createRoot(container());
  const visits = new Map([["v-1", new Visit("v-1", "Shop")]]);
  const dues = new Map<string, Due>([["d-2", DUES[1]!]]);
  const visit = defineRecord({
    get: (id) => visits.get(id),
    // Whoever stores an object answers it; whoever answers nothing is read again.
    save: ({ id, form }) => {
      const left = new Visit(id, String(form.name));
      visits.set(id, left);
      return left;
    },
    commands: {
      close: (one: Visit, { reason }: { reason: string }) => `${one.label} ${reason}`,
    },
  });
  const due = defineRecord({
    get: (id) => dues.get(id),
    save: ({ id, original, values }) => {
      dues.set(id, { ...(original as Due), ...values });
    },
  });
  function useScreen() {
    return useAggregates({
      visit: { record: visit, opened: "v-1" },
      due: { record: due, opened: ({ visit }) => visit.record && "d-2" },
    });
  }
  let now!: ReturnType<typeof useScreen>;
  function Screen() {
    now = useScreen();
    return null;
  }
  const settled = () => act(() => new Promise<void>((done) => setTimeout(done, 5)));
  await act(async () => root.render(<Screen />));
  await settled();
  const labelOf = () => now.records.visit.record?.label;
  assert.equal(labelOf(), "v-1 · Shop");

  await act(async () => {
    now.records.visit.edit.set("name", "Depot");
    now.records.due.edit.set("state", "paid");
  });
  // What is typed is beside the object, which stays what it was until it is stored.
  assert.equal(labelOf(), "v-1 · Shop");
  assert.deepEqual([now.unsaved, now.changes], [true, 2]);

  await act(async () => void now.save());
  await settled();
  assert.equal(now.answer?.isComplete, true);
  assert.equal(labelOf(), "v-1 · Depot");
  assert.equal(now.records.due.record?.state, "paid");

  const closed: unknown[] = [];
  await act(async () => {
    closed.push(await now.records.visit.commands.close.run({ reason: "late" }));
  });
  assert.deepEqual(closed, ["v-1 · Depot late"]);
  await act(async () => root.unmount());
});
