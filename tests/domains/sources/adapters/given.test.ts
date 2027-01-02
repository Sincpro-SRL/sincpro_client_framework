import assert from "node:assert/strict";

import { defineCollection, defineMeta, field } from "@sincpro/client-framework";
import { readCollection, readFirstPage } from "@sincpro/client-framework/collections";
import type { MetaSpec } from "@sincpro/client-framework/contracts";
import { fromLoader } from "@sincpro/client-framework/sources";
import type { Criteria } from "@sincpro/criteria";
import { test } from "vitest";

/** Rows in hand are in the order they were given: the lines of an accounting entry, debit first. */
type Line = { id: number; account: string; debit: number };
const LINES: readonly Line[] = [
  { id: 7, account: "Cash", debit: 1160 },
  { id: 2, account: "Sales", debit: 0 },
  { id: 9, account: "Tax", debit: 0 },
  { id: 4, account: "Rounding", debit: 1 },
];
const idsOf = async (
  lines: ReturnType<typeof defineCollection<Line>>,
  asked: Criteria<Line>,
) => {
  const { rows, cursor, count } = await readCollection(lines, asked);
  return { ids: rows.map(({ id }) => id), cursor, count: count?.value };
};
const lines = defineCollection({ rows: LINES });

test("nobody said an order: the one they were given in, page after page", async () => {
  const first = await idsOf(lines, { pagination: { limit: 3 } });
  assert.deepEqual(first.ids, [7, 2, 9]);
  assert.equal(first.count, 4);
  const token = first.cursor;
  const next = await idsOf(lines, { pagination: { limit: 3, strategy: { token } } });
  assert.deepEqual(next, { ids: [4], cursor: null, count: 4 });
  // Walked by how many come before, and with nobody counting them.
  const third = await idsOf(lines, {
    pagination: { limit: 2, strategy: { rows: 2 } },
    count: "none",
  });
  assert.deepEqual(third, { ids: [9, 4], cursor: null, count: undefined });
  assert.deepEqual((await idsOf(lines, { pagination: { limit: 0 } })).ids, []);
});

test("narrowed, they keep it; asked in another, they are in that one", async () => {
  const noDebit: Criteria<Line> = { selection: { field: "debit", operator: "=", value: 0 } };
  assert.deepEqual((await idsOf(lines, noDebit)).ids, [2, 9]);
  const ordered = await idsOf(lines, {
    order: [{ field: "account" }],
    pagination: { limit: 3 },
  });
  assert.deepEqual(ordered.ids, [7, 4, 2]);
  const token = ordered.cursor;
  const next = await idsOf(lines, {
    order: [{ field: "account" }],
    pagination: { limit: 3, strategy: { token } },
  });
  assert.deepEqual(next.ids, [9]);
});

test("a place of one order means nothing in another, and is refused", async () => {
  const { cursor } = await idsOf(lines, { pagination: { limit: 1 } });
  await assert.rejects(
    idsOf(lines, {
      order: [{ field: "account" }],
      pagination: { limit: 1, strategy: { token: cursor } },
    }),
  );
  const ordered = await idsOf(lines, {
    order: [{ field: "account" }],
    pagination: { limit: 1 },
  });
  await assert.rejects(
    idsOf(lines, { pagination: { limit: 1, strategy: { token: ordered.cursor } } }),
  );
});

test("the collection and the structure may say one", async () => {
  const byAccount = defineCollection({ rows: LINES, order: [{ field: "account" }] });
  assert.equal((await readFirstPage(byAccount)).rows[0]?.account, "Cash");
  const fields = { id: field.integer(), account: field.text(), debit: field.number() };
  const described = (defaultOrder?: MetaSpec<Line>["defaultOrder"]) =>
    defineCollection<Line>({
      rows: LINES,
      meta: defineMeta<Line>({ identity: "id", fields, defaultOrder }),
    });
  assert.deepEqual((await idsOf(described(), {})).ids, [7, 2, 9, 4]);
  assert.deepEqual((await idsOf(described("-id"), {})).ids, [9, 7, 4, 2]);
  const byBoth = [...LINES].sort(
    (one, other) => one.account.localeCompare(other.account) || other.id - one.id,
  );
  assert.deepEqual(
    (await idsOf(described(["account", "-id"]), {})).ids,
    byBoth.map(({ id }) => id),
  );
});

test("the identity travels with what is asked of each, and a reference has its name", async () => {
  const some = await readCollection(lines, {
    specification: { debit: {} },
    pagination: { limit: 1 },
  });
  assert.deepEqual(some.rows, [{ id: 7, debit: 1160 }]);
  const named = await readCollection(lines, { specification: {}, pagination: { limit: 1 } });
  assert.deepEqual(named.rows, [{ id: 7, account: "Cash" }]);
});

test("what a function answers, and what is loaded once, are in theirs too", async () => {
  const answered = defineCollection<Line>({ search: () => LINES });
  assert.deepEqual((await idsOf(answered, {})).ids, [7, 2, 9, 4]);
  const loaded = defineCollection<Line>({ source: fromLoader(() => LINES) });
  assert.deepEqual((await idsOf(loaded, {})).ids, [7, 2, 9, 4]);
});
