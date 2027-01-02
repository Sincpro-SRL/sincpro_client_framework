import {
  defineCollection,
  defineMeta,
  field,
  type RecordOf,
} from "@sincpro/client-framework";
import {
  type Collection,
  GlobalContext,
  useCollection,
  useCounts,
  useLookup,
  useNameOf,
} from "@sincpro/client-framework/react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";

import { installDocument } from "../../../support/screens/document";

/**
 * What a collection always asks is under everything a screen asks of it. A record somebody already
 * chose is another thing: it says its name, though nobody may choose it now.
 */
const customerMeta = defineMeta({
  identity: "id",
  display: "name",
  search: ["name"],
  fields: { id: field.text(), name: field.text(), state: field.choice(["active", "gone"]) },
});
type Customer = RecordOf<typeof customerMeta>;
const active = defineCollection<Customer>({
  meta: customerMeta,
  rows: [
    { id: "1", name: "Ana", state: "active" },
    { id: "2", name: "Luis", state: "gone" },
    { id: "3", name: "Luz", state: "active" },
  ],
  criteria: ["state", "=", "active"],
});

const moment = () => new Promise((done) => setTimeout(done, 5));

async function onScreen<Answer>(useWhat: () => Answer): Promise<() => Answer> {
  const { container } = installDocument();
  let now!: Answer;
  function Screen() {
    now = useWhat();
    return null;
  }
  const root = createRoot(container());
  await act(async () => {
    root.render(
      <GlobalContext>
        <Screen />
      </GlobalContext>,
    );
    await moment();
  });
  return () => now;
}

test("several counts asked together are of the ones it always asks for", async () => {
  const counts = await onScreen(() =>
    useCounts([
      { collection: active as Collection["definition"], where: ["name", "like", "lu"] },
      { collection: active as Collection["definition"], where: ["state", "=", "gone"] },
    ]),
  );
  expect(counts()).toEqual([1, 0]);
});

test("something else asked of the one on screen is under it too", async () => {
  const shown = await onScreen(() => useCollection(active));
  const { rows, count } = await shown().read(["id", "in", ["2", "3"]]);
  expect(rows.map(({ name }) => name)).toEqual(["Luz"]);
  expect(count?.value).toBe(1);
});

test("one chosen before says its name, and is not among those that may be chosen", async () => {
  const lookup = await onScreen(() => useLookup(active, { value: "2" }));
  expect(lookup().options.map(({ label }) => label)).toEqual(["Ana", "Luz"]);
  expect(lookup().chosen?.label).toBe("Luis");
  expect((await onScreen(() => useNameOf(active, "2")))()).toBe("Luis");
});
