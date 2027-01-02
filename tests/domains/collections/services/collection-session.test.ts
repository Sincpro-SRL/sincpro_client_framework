import {
  memoryTransport,
  type OperationTransport,
  restOperations,
} from "@sincpro/client-framework";
import {
  type CollectionMeans,
  type CollectionScope,
  CollectionSession,
  type Paging,
} from "@sincpro/client-framework/collections";
import { type MetaStore, metaStore } from "@sincpro/client-framework/contracts";
import type { AnyRecord, Criteria } from "@sincpro/criteria";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { restEntity } from "../../../support/screens/entidad";
import { type Import, importMeta, imports, STATES } from "../../../support/screens/imports";

/**
 * A list's session with nobody drawing it: what a screen does — open, type, filter, turn the page
 * — is called by hand.
 *
 * Context: `collection-at-random.test.tsx` plays the same machine through `useCollection`; what is here is
 * what a session promises whoever draws it.
 */
const PAGE = 2;

/** Seven imports, two to a page, and what the service is asked. */
function openImports({ paging = "pages" as Paging } = {}) {
  const rows: Import[] = Array.from({ length: 7 }, (_, index) => ({
    id: `I-${index + 1}`,
    name: index % 2 === 0 ? "alfa" : "beta",
    customer: "Andina",
    state: STATES[index % 3]!,
    amount: index * 10,
    above: null,
  }));
  const real = restOperations(memoryTransport({ "/imports": { meta: importMeta, rows } }));
  const asked: Criteria[] = [];
  const operations = {
    call: (called: never, input: AnyRecord) => {
      asked.push(input["criteria"] as Criteria);
      return real.call(called, input as never);
    },
  } as unknown as OperationTransport;
  const metas: MetaStore = metaStore();
  metas.set(imports.key, importMeta);
  const scope: CollectionScope<Import> = {
    definition: imports.collection,
    params: {},
    base: { pagination: { limit: PAGE } },
    tree: undefined,
  };
  const means: CollectionMeans<Import> = {
    operations,
    commandLimit: 200,
    paging,
    maxRows: 5,
    page: undefined,
  };
  const session = new CollectionSession<Import>({ scope, means, metas, isFlat: false });
  const leave = session.attend();
  return { session, leave, rows, scope, means, metas, askedNow: () => asked.splice(0) };
}

const settled = async () => {
  for (let turn = 0; turn < 5; turn += 1)
    await new Promise((done) => void setImmediate(done));
};
const idsOf = ({ snapshot }: CollectionSession<Import>) =>
  snapshot().rows.map(({ id }) => id);

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => void vi.useRealTimers());

test("the snapshot is the same object until something changes, and so is its question", async () => {
  const { session } = openImports();
  await settled();
  const { question } = session.snapshot();
  expect(session.snapshot()).toBe(session.snapshot());
  session.next();
  await settled();
  expect(session.snapshot().question, "a page is not another question").toBe(question);
});

test("two gestures of one press both stand", async () => {
  const { session, askedNow } = openImports();
  await settled();
  askedNow();
  session.filter({ field: "name", operator: "=", value: "beta" });
  session.orderBy({ field: "amount", descending: true });
  await settled();
  expect(idsOf(session)).toEqual(["I-6", "I-4"]);
  expect(session.snapshot().narrowing.order).toEqual([{ field: "amount", descending: true }]);
});

test("a letter asks nothing; its pause does, once, with all that was typed", async () => {
  const { session, askedNow } = openImports();
  await settled();
  askedNow();
  session.search("b");
  session.search("be");
  expect(session.snapshot().text).toBe("be");
  expect(session.snapshot().narrowing.text, "nothing was asked with it yet").toBe("");
  vi.advanceTimersByTime(1000);
  await settled();
  expect(askedNow()).toHaveLength(1);
  expect(idsOf(session)).toEqual(["I-2", "I-4"]);
});

test("a page that emptied steps back to the one before it", async () => {
  const { session, rows } = openImports();
  await settled();
  for (let page = 0; page < 3; page += 1) {
    session.next();
    await settled();
  }
  expect(idsOf(session)).toEqual(["I-7"]);
  rows.pop();
  session.reload();
  await settled();
  expect(session.snapshot().page.index).toBe(2);
  expect(idsOf(session)).toEqual(["I-5", "I-6"]);
});

test("«load more» read again keeps as many rows as there were, up to the ceiling", async () => {
  const { session } = openImports({ paging: "more" });
  await settled();
  session.more();
  await settled();
  session.reload();
  await settled();
  expect(idsOf(session)).toHaveLength(4);
  session.more();
  await settled();
  expect(session.snapshot().capped).toBe(true);
});

test("held, it asks nothing whatever changes; let go, it asks once", async () => {
  const { session, askedNow } = openImports();
  await settled();
  askedNow();
  session.hold(true, { value: 40, exact: true });
  session.filter({ field: "name", operator: "=", value: "beta" });
  session.orderBy({ field: "amount" });
  session.reload();
  await settled();
  expect(askedNow()).toHaveLength(0);
  expect(session.snapshot().count, "who holds it counts it").toEqual({
    value: 40,
    exact: true,
  });
  session.hold(false);
  await settled();
  expect(askedNow()).toHaveLength(1);
  expect(idsOf(session)).toEqual(["I-2", "I-4"]);
});

test("what was written is read once, whoever asks for it first", async () => {
  const { session, askedNow } = openImports();
  session.attend();
  await settled();
  askedNow();
  session.catchUp();
  await settled();
  expect(askedNow(), "nothing was written").toHaveLength(0);
  session.outdate();
  session.catchUp();
  session.catchUp();
  await settled();
  expect(askedNow()).toHaveLength(1);
  // Whoever wrote it asked for it in the same breath: the news that comes after asks nothing.
  session.outdate();
  session.reload();
  await settled();
  session.catchUp();
  await settled();
  expect(askedNow()).toHaveLength(1);
});

test("another scope keeps what the person narrows by; another collection does not", async () => {
  const { session, scope, means, metas } = openImports();
  session.search("alfa", { now: true });
  const base: Criteria<Import> = {
    ...scope.base,
    selection: { field: "customer", operator: "=", value: "Globex" },
  };
  const opens = (another: CollectionScope<Import>) =>
    new CollectionSession<Import>({
      scope: another,
      means,
      metas,
      isFlat: false,
      after: session,
    });
  expect(session.isOf({ ...scope, base: { ...scope.base } }), "written again inline").toBe(
    true,
  );
  expect(session.isOf({ ...scope, base })).toBe(false);
  expect(opens({ ...scope, base }).snapshot().text).toBe("alfa");
  const others = restEntity<Import>("imports:session", { list: "/imports" });
  expect(opens({ ...scope, definition: others.collection }).snapshot().text).toBe("");
});

test("left, it asks nothing more", async () => {
  const { session, leave, askedNow } = openImports();
  await settled();
  session.search("be");
  leave();
  askedNow();
  vi.advanceTimersByTime(1000);
  await settled();
  expect(askedNow()).toHaveLength(0);
});
