import assert from "node:assert/strict";

import { configureProcess } from "@sincpro/client-framework";
import {
  type Collection,
  GlobalContext,
  type TreeBranches,
  useCollection,
  useTree,
} from "@sincpro/client-framework/react";
import { changeFeed } from "@sincpro/client-framework/server";
import { memoryLogger } from "@sincpro/client-framework/testing";
import { act } from "react";
import { afterEach, beforeEach, test, vi } from "vitest";

import { installDocument } from "../../../support/screens/document";
import {
  type Import,
  importMeta,
  imports,
  importsServiceOf,
  STATES,
  WORDS,
} from "../../../support/screens/imports";
import { numbersOf } from "../../../support/screens/random";

/**
 * Records that hang from one another, under hundreds of sequences: open one, close it, ask for
 * more of a branch, search, order, turn the page, read them flat, renew the session, somebody
 * else writes or hangs one elsewhere, the network goes — with the answers landing in any order.
 *
 * What must hold whatever the order:
 *
 *   1. Searched or read flat, the rows are of every level; otherwise, those that hang from none.
 *   2. At rest every open record shows what hangs from it — the first ones, in the list's order,
 *      with how many there are — and none waits for an answer nobody will give.
 *   3. What it says a record holds is what the server says, and it offers more only while there
 *      are more and the branch has room for them.
 *   4. What was open before a search is open after it, whatever was written meanwhile.
 *
 * What is expected is worked out here from the gestures, never read from the hook.
 */
const SIZE = 2;
/** The most records a branch grows to. */
const MOST = 5;

async function broken(seed: number): Promise<string | null> {
  const random = numbersOf(seed);
  const oneOf = <T,>(options: readonly T[]) =>
    options[Math.floor(random() * options.length)] as T;
  const service = importsServiceOf(random);
  const { broken: rules } = service;
  const changes = changeFeed();
  const { container } = installDocument();
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(container());

  let collection!: Collection<Import>;
  let tree!: TreeBranches<Import>;
  function Screen() {
    collection = useCollection(imports.collection, { pageSize: SIZE, tree: "above" });
    tree = useTree(collection, { maxRows: MOST });
    return null;
  }

  let operations = service.operations();
  const draw = () =>
    root.render(
      <GlobalContext
        operations={operations}
        changes={changes}
        metas={{ [imports.key]: importMeta }}
      >
        <Screen />
      </GlobalContext>,
    );
  const settled = () => new Promise((done) => setImmediate(done));
  const after = async (gesture: () => void) => {
    await act(async () => {
      gesture();
      await settled();
    });
    await act(settled);
  };

  let asked = { text: "", isFlat: false, isDescending: false };
  let isDown = false;
  const told: string[] = [];
  const isTree = () => asked.text === "" && !asked.isFlat;
  const inOrder = (rows: readonly Import[]) =>
    [...rows].sort(
      (one, other) => (asked.isDescending ? -1 : 1) * one.id.localeCompare(other.id),
    );
  const under = (above: string) => inOrder(service.rows.filter((one) => one.above === above));
  const ids = (rows: readonly Import[]) => rows.map((one) => one.id).join(" ") || "none";
  /** The records on screen that may be opened: the page's, and what is open under them. */
  const seen = () =>
    collection.tree?.isShown === true ? [...collection.rows, ...tree.rows] : [];
  const announce = () =>
    changes.announce({ operation: "imports.CommandWrite", entities: ["Import"], keys: {} });

  const gestures: Record<string, () => void> = {
    toggle: () => {
      const row = oneOf(seen());
      if (row === undefined) return;
      told.push(`${tree.open.has(row.id) ? "close" : "open"} ${row.id}`);
      tree.toggle(row);
    },
    more: () => {
      const row = seen().find((one) => tree.open.has(one.id) && tree.hasMore(one));
      if (row === undefined) return;
      told.push(`more of ${row.id}`);
      tree.more(row);
    },
    search: () => {
      const text = oneOf(["", "", ...WORDS]);
      told.push(`search «${text}»`);
      asked = { ...asked, text };
      collection.search(text, { now: true });
    },
    flat: () => {
      asked = { ...asked, isFlat: !asked.isFlat };
      told.push(asked.isFlat ? "read flat" : "read as a tree");
      collection.tree?.show(!asked.isFlat);
    },
    order: () => {
      asked = { ...asked, isDescending: !asked.isDescending };
      told.push(asked.isDescending ? "from the last" : "from the first");
      collection.orderBy({ field: "id", descending: asked.isDescending });
    },
    turn: () => {
      if (!collection.page.hasNext && !collection.page.hasPrevious) return;
      told.push(collection.page.hasNext ? "next page" : "previous page");
      if (collection.page.hasNext) collection.next();
      else collection.previous();
    },
    session: () => {
      told.push("the session is renewed");
      operations = service.operations();
      draw();
    },
    somebody: () => {
      told.push(`somebody ${service.somebodyWrites()} one`);
      announce();
    },
    hang: () => {
      // Under one born before it: never under itself.
      const at = Math.floor(random() * service.rows.length);
      const one = service.rows[at]!;
      const before = service.rows.filter((other) => other.id < one.id);
      const above = oneOf([null, ...before.map((other) => other.id)]) ?? null;
      service.rows[at] = { ...one, above, state: oneOf(STATES) };
      told.push(`${one.id} hangs from ${above ?? "none"}`);
      announce();
    },
    network: () => {
      isDown = !isDown;
      told.push(isDown ? "network down" : "network up");
      service.setDown(isDown);
    },
    answer: () => {
      told.push("an answer");
      service.letGo(false);
    },
    answers: () => {
      told.push("every answer");
      service.letGo(true);
    },
  };
  const possible = [
    ...["toggle", "toggle", "toggle", "toggle", "more", "more", "search", "flat", "order"],
    ...["turn", "session", "somebody", "hang", "network"],
    ...["answer", "answer", "answers", "answers"],
  ];

  /** At any moment, whatever is on its way: the rows drawn as a tree are its first level. */
  const glance = () => {
    if (collection.tree?.isShown !== true) return;
    if (!isTree()) rules.push("it is read as a tree");
    if (collection.rows.some((row) => row.above !== null))
      rules.push("rows of every level are drawn as the first one");
  };
  const look = () => {
    glance();
    if (collection.status !== "ready") return;
    if (collection.tree?.isShown !== isTree())
      rules.push(`it ${isTree() ? "is not" : "is"} read as a tree`);
    const all = inOrder(
      service.rows.filter(
        (one) => one.name.includes(asked.text) && (!isTree() || one.above === null),
      ),
    );
    const at = all.findIndex((one) => one.id === collection.rows[0]?.id);
    if (ids(collection.rows) !== ids(all.slice(Math.max(0, at), Math.max(0, at) + SIZE)))
      rules.push(`it shows ${ids(collection.rows)} out of ${ids(all)}`);
  };
  /** Every answer lands, and what they bring about; the branches are then all there. */
  const atRest = async () => {
    for (let round = 0; round < 6; round += 1) await after(() => service.letGo(true));
    look();
    for (const row of seen()) {
      const own = under(row.id);
      const shown = tree.childrenOf(row);
      if (!tree.open.has(row.id)) continue;
      if (shown === undefined) rules.push(`${row.id} is open and waits for nobody's answer`);
      else if (
        ids(shown) !== ids(own.slice(0, shown.length)) ||
        (own.length > 0 && !shown.length)
      )
        rules.push(`${row.id} shows ${ids(shown)} out of ${ids(own)}`);
      else if (tree.countOf(row) !== own.length)
        rules.push(`${row.id} says ${String(tree.countOf(row))} and holds ${own.length}`);
      else if (tree.hasChildren(row) !== own.length > 0)
        rules.push(
          `${row.id} says ${own.length > 0 ? "it holds nothing" : "it holds others"}`,
        );
      else if (tree.hasMore(row) !== shown.length < Math.min(MOST, own.length))
        rules.push(`${row.id} shows ${shown.length} of ${own.length}: more is ${"wrong"}`);
    }
    const full = seen().filter(
      (row) => tree.open.has(row.id) && under(row.id).length > MOST && !tree.hasMore(row),
    );
    if (tree.capped !== full.length > 0) rules.push("it says to search when it should not");
  };

  await after(draw);
  await atRest();
  for (let step = 0; step < 45 && rules.length === 0; step += 1) {
    await after(gestures[oneOf(possible)]!);
    glance();
    if (step % 9 === 8) await atRest();
  }
  service.setDown(false);
  // Whatever failed is asked again with the next write, as a list is.
  if (rules.length === 0) {
    await after(gestures["somebody"]!);
    if (collection.status === "failed") await after(collection.reload);
    await atRest();
  }
  await act(() => root.unmount());
  return rules.length === 0 ? null : `#${seed} ${rules[0]}\n  ${told.slice(-14).join(" · ")}`;
}

beforeEach(() => {
  configureProcess({ logger: { engine: memoryLogger() } });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => void vi.useRealTimers());

test("whatever the order, an open record shows what hangs from it", async () => {
  const from = Number(process.env["COLLECTION_SEED"] ?? 1);
  const sequences = Number(process.env["COLLECTION_SEQUENCES"] ?? 200);
  const found: string[] = [];
  for (let seed = from; seed < from + sequences; seed += 1) {
    const one = await broken(seed);
    if (one !== null) found.push(one);
  }
  assert.deepEqual(found, [], `${found.length}\n${found.slice(0, 6).join("\n")}`);
}, 120_000);
