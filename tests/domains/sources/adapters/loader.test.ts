import assert from "node:assert/strict";

import {
  defineCollection,
  defineMeta,
  field,
  type RecordOf,
} from "@sincpro/client-framework";
import { readCollection, readEveryRow } from "@sincpro/client-framework/collections";
import { fromLoader } from "@sincpro/client-framework/sources";
import { installTimeZone } from "@sincpro/client-framework/values";
import { dynamic } from "@sincpro/criteria";
import { afterEach, beforeEach, test, vi } from "vitest";

/** Rows that are somewhere else until somebody asks, and another structure made of them. */
const saleMeta = defineMeta({
  identity: "id",
  fields: {
    id: field.text(),
    sku: field.text(),
    units: field.integer(),
    amount: field.number(),
    sold_on: field.date(),
  },
});
type Sale = RecordOf<typeof saleMeta>;
const SALES: readonly Sale[] = [
  { id: "1", sku: "bread", units: 10, amount: 50, sold_on: "2026-03-09" },
  { id: "2", sku: "milk", units: 4, amount: 40, sold_on: "2026-03-10" },
  { id: "3", sku: "bread", units: 2, amount: 12, sold_on: "2026-03-10" },
];

test("rows are brought when somebody asks, once for everybody, and answered here", async () => {
  let loads = 0;
  const sales = defineCollection({
    meta: saleMeta,
    source: fromLoader<Sale>(
      async () => {
        loads += 1;
        return SALES;
      },
      { meta: saleMeta },
    ),
  });
  assert.equal(loads, 0, "defining it brings nothing");
  const [ordered, grouped] = await Promise.all([
    readCollection(sales, { order: [{ field: "amount", descending: true }] }),
    readCollection(sales, { grouping: { group_by: [{ field: "sku" }] } }),
  ]);
  assert.deepEqual(
    ordered.rows.map(({ id }) => id),
    ["1", "2", "3"],
  );
  assert.deepEqual(
    (grouped.rows as unknown as { value: string; count: number }[]).map(
      ({ value, count }) => [value, count],
    ),
    [
      ["bread", 2],
      ["milk", 1],
    ],
  );
  assert.equal(loads, 1);
});

test("one that failed is brought again the next time, and forgetting brings what changed", async () => {
  let isDown = true;
  let rows = SALES.slice(0, 1);
  const source = fromLoader<Sale>(() => {
    if (isDown) throw new Error("no network");
    return rows;
  });
  await assert.rejects(async () => source.read({}), /no network/);
  isDown = false;
  assert.equal((await source.read({})).rows.length, 1);
  rows = SALES.slice();
  assert.equal((await source.read({})).rows.length, 1, "nobody told it");
  source.forget();
  assert.equal((await source.read({})).rows.length, 3);
});

test("a question nobody waits for any more is not worked out", async () => {
  const source = fromLoader<Sale>(async () => SALES);
  const gone = new AbortController();
  const asked = source.read({}, gone.signal) as Promise<unknown>;
  gone.abort(new Error("another question"));
  await assert.rejects(asked, /another question/);
});

test("rows made of others are a collection of their own, with another structure", async () => {
  const products = defineCollection<{ sku: string; cost: number }>({
    identity: "sku",
    rows: [
      { sku: "bread", cost: 3 },
      { sku: "milk", cost: 7 },
    ],
  });
  const sales = defineCollection({ meta: saleMeta, search: async () => SALES });
  const marginMeta = defineMeta({
    identity: "id",
    fields: {
      id: field.text(),
      sku: field.text({ label: "Product" }),
      margin: field.number({ label: "Margin", total: "sum" }),
    },
  });
  const margins = defineCollection({
    meta: marginMeta,
    source: fromLoader(
      async () => {
        const costs = new Map(
          (await readEveryRow(products)).map(({ sku, cost }) => [sku, cost]),
        );
        return (await readEveryRow(sales)).map(({ id, sku, units, amount }) => ({
          id,
          sku,
          margin: amount - units * (costs.get(sku) ?? 0),
        }));
      },
      { meta: marginMeta },
    ),
  });
  const { rows } = await readCollection(margins, {
    selection: { field: "margin", operator: ">", value: 10 },
    order: [{ field: "margin", descending: true }],
  });
  assert.deepEqual(rows, [
    { id: "1", sku: "bread", margin: 20 },
    { id: "2", sku: "milk", margin: 12 },
  ]);
});

test("a structure the rows decide is read off them: a month in each column", async () => {
  const months = fromLoader(
    async () => {
      const bySku = new Map<string, Record<string, unknown>>();
      for (const { sku, sold_on, amount } of SALES) {
        const row = bySku.get(sku) ?? { sku };
        row[sold_on] = Number(row[sold_on] ?? 0) + amount;
        bySku.set(sku, row);
      }
      return [...bySku.values()];
    },
    {
      meta: (rows) =>
        defineMeta<Record<string, unknown>>({
          identity: "sku",
          fields: Object.fromEntries(
            [...new Set(rows.flatMap((row) => Object.keys(row)))].map((name) => [
              name,
              name === "sku" ? field.text() : field.number({ label: name, nullable: true }),
            ]),
          ),
        }),
    },
  );
  const { rows, meta } = await readCollection(defineCollection({ source: months }), {});
  assert.deepEqual(Object.keys(meta?.fields ?? {}), ["sku", "2026-03-09", "2026-03-10"]);
  assert.equal(meta?.fields["2026-03-10"]?.type, "number");
  assert.equal(rows.length, 2);
});

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-03-10T02:00:00Z") }));
afterEach(() => {
  vi.useRealTimers();
  installTimeZone(undefined);
});

test("«today» is the day on the clock in use, when it is asked", async () => {
  const source = fromLoader<Sale>(() => SALES, { meta: saleMeta });
  const today = {
    selection: { field: "sold_on", operator: "=", value: dynamic.today() },
  } as const;
  const idsOf = async () => (await source.read(today)).rows.map(({ id }) => id);
  installTimeZone("UTC");
  assert.deepEqual(await idsOf(), ["2", "3"]);
  // Ten at night of the ninth in La Paz
  installTimeZone("America/La_Paz");
  assert.deepEqual(await idsOf(), ["1"]);
});
