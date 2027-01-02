import assert from "node:assert/strict";

import {
  useCollection,
  useGroups,
  usePivot,
  useRecord,
  useSelection,
  useStages,
  useTree,
} from "@sincpro/client-framework/react";
import {
  defineCollection,
  defineEntity,
  defineList,
  readFirstPage,
  recordKeyOf,
  recordNameOf,
  summaryOf,
  valueAt,
} from "@sincpro/client-framework/records";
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
