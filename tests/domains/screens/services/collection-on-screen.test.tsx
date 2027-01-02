import {
  memoryTransport,
  type OperationTransport,
  restOperations,
} from "@sincpro/client-framework";
import { readFirstPage } from "@sincpro/client-framework/collections";
import {
  type Collection,
  GlobalContext,
  type Groups,
  useCollection,
  useGroups,
} from "@sincpro/client-framework/react";
import type { Criteria, Page } from "@sincpro/criteria";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { installDocument } from "../../../support/screens/document";
import { restEntity } from "../../../support/screens/entidad";
import { type Import, importMeta, imports } from "../../../support/screens/imports";

/**
 * A list and its groups on a screen, when the answers do not come in the order they were asked.
 *
 * Context: found by playing the same thousands of gestures over the hooks of before and over the
 * sessions that took their place. Each is one of those sequences told as a scene, and all but the
 * one that says what a pause keeps fail over the hooks of before: the first two showed the rows of
 * one question under another, the others asked what nobody needed.
 */
const ROWS: Import[] = [
  ["Andina", "alfa", "ordered"],
  ["Andina", "beta", "ordered"],
  ["Globex", "alfa", "ordered"],
  ["Globex", "beta", "invoiced"],
  ["Initech", "alfa", "ordered"],
  ["Initech", "gamma", "shipped"],
].map(([customer, name, state], index) => ({
  id: `I-${index + 1}`,
  customer: customer!,
  name: name!,
  state: state as Import["state"],
  amount: 0,
  above: null,
}));

/** The same records under another entity: what was typed over one means nothing in the other. */
const archived = restEntity<Import>("imports:archived", { list: "/imports" });

const of = (customer: string): Criteria<Import> => ({
  selection: { field: "customer", operator: "=", value: customer },
});

type Shown = {
  customer: string;
  /** Rows a group reads at a time. */
  pageSize?: number;
  entity?: typeof imports;
  page?: Page<Import>;
  isKnown?: boolean;
};

/** Answers at once, as a cache does, until `hold`; then each waits for its `letGo`. */
function serviceOfImports() {
  const real = restOperations(
    memoryTransport({ "/imports": { meta: importMeta, rows: ROWS } }),
  );
  const asked: string[] = [];
  const waiting: (() => void)[] = [];
  let isHeld = false;
  const operations = {
    async call(called: never, input: never) {
      asked.push(JSON.stringify((input as { criteria: Criteria }).criteria));
      const answer = await real.call(called, input);
      if (isHeld) await new Promise<void>((letGo) => waiting.push(letGo));
      return answer;
    },
  } as unknown as OperationTransport;
  return {
    operations,
    /** What was asked since the last time, without what pages it. */
    askedNow: () => asked.splice(0),
    hold: (on: boolean) => void (isHeld = on),
    letGo: (at: number) => waiting.splice(at, 1)[0]?.(),
  };
}

/** Answers land between one drawing and the next, as in a browser: `act` would draw first. */
async function opened(first: Shown) {
  const service = serviceOfImports();
  const { container } = installDocument();
  (globalThis as unknown as Record<string, unknown>)["IS_REACT_ACT_ENVIRONMENT"] = false;
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(container());
  const seen = {} as { collection: Collection<Import>; groups: Groups<Import> };
  function Screen({ customer, entity = imports, page, pageSize }: Shown) {
    seen.collection = useCollection(entity.collection, { criteria: of(customer), page });
    seen.groups = useGroups(seen.collection, { pageSize });
    return null;
  }
  const settled = async () => {
    for (let turn = 0; turn < 12; turn += 1)
      await new Promise((done) => void setImmediate(done));
  };
  const show = async (shown: Shown) => {
    const known = { [imports.key]: importMeta, [archived.key]: importMeta };
    const metas = shown.isKnown === false ? undefined : known;
    root.render(
      <GlobalContext operations={service.operations} metas={metas}>
        <Screen {...shown} />
      </GlobalContext>,
    );
    await settled();
  };
  const press = async (gesture: () => void) => {
    gesture();
    await settled();
  };
  await show(first);
  return { ...service, seen, show, press };
}

const idsOf = (rows: readonly Import[] | undefined) => rows?.map(({ id }) => id);

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => void vi.useRealTimers());

test("a page read on the server is of the scope it was read for, and of no later one", async () => {
  const page = await readFirstPage(
    imports.collection,
    { criteria: of("Andina") },
    { operations: serviceOfImports().operations },
  );
  const { seen, show, askedNow } = await opened({ customer: "Andina", page });
  expect(idsOf(seen.collection.rows)).toEqual(["I-1", "I-2"]);
  expect(askedNow(), "the server read it").toHaveLength(0);

  // The screen still hands the page it was rendered with.
  await show({ customer: "Globex", page });
  expect(idsOf(seen.collection.rows)).toEqual(["I-3", "I-4"]);
  await show({ customer: "Initech", page });
  expect(idsOf(seen.collection.rows)).toEqual(["I-5", "I-6"]);
  expect(askedNow()).toHaveLength(2);
});

test("a group closed before its rows came does not keep them for another question", async () => {
  const { seen, press, hold, letGo } = await opened({ customer: "Andina" });
  await press(() => seen.groups.group([{ field: "state" }]));
  hold(true);
  await press(() =>
    seen.collection.filter({ field: "name", operator: "=", value: "beta" } as never),
  );
  // The group on screen is still the one of before the filter: its rows are asked with it.
  const ordered = () => seen.groups.buckets.find(({ value }) => value === "ordered")!;
  await press(() => seen.groups.toggle(ordered()));
  await press(() => seen.groups.toggle(ordered()));
  await press(() => letGo(0));
  expect(ordered().count, "the filtered groups are on screen").toBe(1);
  await press(() => letGo(0));

  hold(false);
  await press(() => seen.groups.toggle(ordered()));
  expect(idsOf(seen.groups.rowsOf(ordered()))).toEqual(["I-2"]);
});

test("a group says what it holds is being read: the first of it, the next, and again", async () => {
  const { seen, press, hold, letGo } = await opened({ customer: "Andina", pageSize: 1 });
  const states = () => seen.groups.isReading(null);
  hold(true);
  await press(() => seen.groups.group([{ field: "state" }]));
  expect(states()).toBe(true);
  await press(() => letGo(0));
  expect(states()).toBe(false);

  const ordered = () => seen.groups.buckets[0]!;
  const isRead = () => seen.groups.isReading(ordered());
  expect(isRead(), "closed, nobody asks for it").toBe(false);
  await press(() => seen.groups.open(ordered()));
  expect(isRead()).toBe(true);
  await press(() => letGo(0));
  expect([isRead(), seen.groups.rowsOf(ordered())?.length]).toEqual([false, 1]);

  await press(() => seen.groups.more(ordered()));
  expect([isRead(), seen.groups.rowsOf(ordered())?.length]).toEqual([true, 1]);
  await press(() => letGo(0));
  expect([isRead(), seen.groups.rowsOf(ordered())?.length]).toEqual([false, 2]);

  // Asked again, what was on screen stays while it arrives.
  await press(() => seen.groups.reload());
  expect([states(), seen.groups.rowsOf(ordered())?.length]).toEqual([true, 2]);
  await press(() => letGo(0));
  expect([states(), isRead()]).toEqual([false, true]);
  await press(() => letGo(0));
  expect(isRead()).toBe(false);
});

test("split another way, nothing is asked for what was open", async () => {
  const { seen, press, askedNow } = await opened({ customer: "Andina" });
  await press(() => seen.groups.group([{ field: "state" }, { field: "name" }]));
  await press(() => seen.groups.toggle(seen.groups.buckets[0]!));
  askedNow();
  await press(() =>
    seen.groups.group([{ field: "state" }, { field: "name" }, { field: "amount" }]),
  );
  expect(askedNow()).toHaveLength(1);
  expect(seen.groups.isOpen(seen.groups.buckets[0]!)).toBe(false);
});

test("what was being typed over another entity asks nothing of this one", async () => {
  const { seen, show, press, askedNow } = await opened({ customer: "Andina" });
  await press(() => seen.collection.search("al"));
  askedNow();
  await show({ customer: "Andina", entity: archived });
  expect(seen.collection.text).toBe("");
  expect(askedNow()).toHaveLength(1);
  await press(() => vi.advanceTimersByTime(1000));
  expect(askedNow()).toHaveLength(0);
});

test("typed under one scope and paused under another, it is asked of the second", async () => {
  const { seen, show, press } = await opened({ customer: "Andina" });
  await press(() => seen.collection.search("al"));
  await show({ customer: "Globex" });
  expect(seen.collection.text).toBe("al");
  await press(() => vi.advanceTimersByTime(1000));
  expect(idsOf(seen.collection.rows)).toEqual(["I-3"]);
});

test("a box emptied before the model came leaves nothing to ask again", async () => {
  const { seen, show, press, askedNow } = await opened({
    customer: "Andina",
    isKnown: false,
  });
  await press(() => seen.collection.search("al", { now: true }));
  await press(() => seen.collection.search("", { now: true }));
  askedNow();
  await show({ customer: "Andina" });
  expect(askedNow()).toHaveLength(0);
});
