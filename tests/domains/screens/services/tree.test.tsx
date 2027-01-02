import assert from "node:assert/strict";

import {
  configureProcess,
  memoryTransport,
  type OperationTransport,
  restOperations,
} from "@sincpro/client-framework";
import {
  type Collection,
  GlobalContext,
  type ListSelection,
  type TreeBranches,
  useCollection,
  useSelection,
  useTree,
} from "@sincpro/client-framework/react";
import { memoryLogger } from "@sincpro/client-framework/testing";
import { act } from "react";
import { beforeEach, test } from "vitest";

import { installDocument } from "../../../support/screens/document";
import { type Import, importMeta, imports } from "../../../support/screens/imports";

/** The two rules of a branch that chance rarely meets (`treeAtRandom` walks the others). */

const one = (id: string, above: string | null): Import => ({
  id,
  name: id,
  customer: "Andina",
  state: "ordered",
  amount: 0,
  above,
});

/** «A» with seven under it, read of two in two and at most four; `held` keeps the answers. */
async function opened() {
  const rows = [
    one("A", null),
    ...["1", "2", "3", "4", "5", "6", "7"].map((n) => one(n, "A")),
  ];
  const real = restOperations(memoryTransport({ "/imports": { meta: importMeta, rows } }));
  const service = { isHeld: false, waiting: [] as (() => void)[] };
  const operations = {
    async call(called: never, input: never) {
      const answer = await real.call(called, input);
      if (service.isHeld) await new Promise<void>((letGo) => service.waiting.push(letGo));
      return answer;
    },
  } as unknown as OperationTransport;
  const { container } = installDocument();
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(container());
  const seen = {} as {
    collection: Collection<Import>;
    tree: TreeBranches<Import>;
    chosen: ListSelection<Import>;
  };
  function Screen() {
    seen.collection = useCollection(imports.collection, { pageSize: 2, tree: "above" });
    seen.tree = useTree(seen.collection, { maxRows: 4 });
    seen.chosen = useSelection(seen.collection);
    return null;
  }
  const after = async (gesture: () => void) => {
    await act(async () => gesture());
    await act(() => new Promise((done) => setTimeout(done, 5)));
  };
  await after(() =>
    root.render(
      <GlobalContext operations={operations} metas={{ [imports.key]: importMeta }}>
        <Screen />
      </GlobalContext>,
    ),
  );
  const top = () => seen.collection.rows[0]!;
  const under = () => (seen.tree.childrenOf(top()) ?? []).map((row) => row.id).join(" ");
  return { seen, service, after, top, under, close: () => act(() => root.unmount()) };
}

beforeEach(() => void configureProcess({ logger: { engine: memoryLogger() } }));

test("a branch grows to its ceiling, and there it says to search instead of offering more", async () => {
  const { seen, after, top, under, close } = await opened();
  await after(() => seen.tree.toggle(top()));
  assert.equal(under(), "1 2");
  assert.equal(seen.tree.hasMore(top()), true);
  assert.equal(seen.tree.capped, false);
  await after(() => seen.tree.more(top()));
  assert.equal(under(), "1 2 3 4");
  assert.equal(seen.tree.countOf(top()), 7);
  assert.equal(seen.tree.hasMore(top()), false);
  assert.equal(seen.tree.capped, true);
  await close();
});

test("an answer to the question of before fills no branch: opened later, it is read", async () => {
  const { seen, service, after, top, under, close } = await opened();
  service.isHeld = true;
  await after(() => seen.tree.toggle(top()));
  await after(() => seen.tree.toggle(top()));
  service.isHeld = false;
  await after(() => seen.collection.orderBy({ field: "id", descending: true }));
  await after(() => service.waiting.forEach((letGo) => letGo()));
  await after(() => seen.tree.toggle(top()));
  assert.equal(under(), "7 6");
  await close();
});

test("every record chosen flat is still every record over the tree, which counts its first level", async () => {
  const { seen, after, close } = await opened();
  await after(() => seen.collection.tree!.show(false));
  await after(() => seen.chosen.chooseAllMatching());
  assert.equal(seen.chosen.size, 8);
  await after(() => seen.collection.tree!.show(true));
  assert.equal(seen.collection.count?.value, 1);
  assert.equal(seen.chosen.size, 8);
  await close();
});
