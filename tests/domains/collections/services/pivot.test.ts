import {
  defineCollection,
  defineMeta,
  field,
  type RecordOf,
} from "@sincpro/client-framework";
import {
  calculated,
  compared,
  type Crossing,
  detailOf,
  growthOf,
  NotGrouped,
  readCollection,
  readPivot,
  runningOf,
  shareOf,
} from "@sincpro/client-framework/collections";
import {
  type Bucket,
  type Criteria,
  criteria,
  fromRows,
  measure,
  type Page,
} from "@sincpro/criteria";
import { numberOf, rank } from "@sincpro/criteria/analysis";
import { expect, test } from "vitest";

const saleMeta = defineMeta({
  identity: "id",
  fields: {
    id: field.integer(),
    region: field.text({ label: "Region" }),
    product: field.text({ label: "Product" }),
    sold_on: field.date({ label: "Sold on" }),
    amount: field.number({ label: "Amount", total: "sum" }),
    cost: field.number({ label: "Cost" }),
  },
});
type Sale = RecordOf<typeof saleMeta>;
const sale = (
  id: number,
  region: string,
  product: string,
  sold_on: string,
  amount: number,
  cost: number,
): Sale => ({ id, region, product, sold_on, amount, cost });
const SALES: readonly Sale[] = [
  sale(1, "North", "Bread", "2026-01-05", 100, 60),
  sale(2, "North", "Bread", "2026-02-05", 150, 90),
  sale(3, "North", "Milk", "2026-02-11", 50, 45),
  sale(4, "South", "Bread", "2026-01-09", 300, 200),
  sale(5, "South", "Milk", "2026-04-02", 100, 40),
  sale(6, "East", "Milk", "2026-04-20", 30, 10),
];
const sales = defineCollection({ meta: saleMeta, rows: SALES });

/** The same, and each question it was asked. */
function asked(rows: readonly Sale[] = SALES) {
  const questions: Criteria<Sale>[] = [];
  const held = fromRows(rows, { meta: saleMeta });
  return {
    questions,
    sales: defineCollection({
      meta: saleMeta,
      search: async (question: Criteria<Sale>) => {
        questions.push(question);
        return (await held.group!(question)) as unknown as Page<Sale>;
      },
    }),
  };
}

const Sold = measure.sum<Sale>("amount");
const Cost = measure.sum<Sale>("cost");

/** A pivot as a table a person would copy: each row by the names it is inside of. */
function tableOf<T>({ rows, columns, cellOf }: Crossing<T>, figure: string) {
  return rows.map((row) => [
    row.path.map(({ value }) => value).join(" › "),
    ...columns.map((column) => cellOf(row, column)?.measures?.[figure] ?? null),
    row.total.measures?.[figure],
  ]);
}

test("two levels down and one across: each line knows the ones it is inside of", async () => {
  const pivot = await readPivot(sales, {
    rows: ["region", "product"],
    columns: [["sold_on", "quarter"]],
    measures: { Sold },
  });
  expect(pivot.columns.map(({ total }) => [total.value, total.measures?.["Sold"]])).toEqual([
    ["2026-Q1", 600],
    ["2026-Q2", 130],
  ]);
  expect(tableOf(pivot, "Sold")).toEqual([
    ["East › Milk", null, 30, 30],
    ["North › Bread", 250, null, 250],
    ["North › Milk", 50, null, 50],
    ["South › Bread", 300, null, 300],
    ["South › Milk", null, 100, 100],
  ]);
  // The row it is inside of has its own total, and the question that opens it.
  const [north] = pivot.rows[1]!.path;
  expect(north?.measures?.["Sold"]).toBe(300);
});

test("a row, a column and where they cross read their records, as they come", async () => {
  const { rows, columns, cellOf } = await readPivot(sales, {
    rows: ["region", "product"],
    columns: [["sold_on", "quarter"]],
    measures: { Sold },
  });
  const sold = async (group: Bucket<Sale> | undefined) => {
    const { rows } = await readCollection(sales, group!.criteria);
    return rows.map(({ id }) => id);
  };
  const [, bread] = rows;
  const [first, second] = columns;
  expect(await sold(bread!.total)).toEqual([1, 2]);
  expect(await sold(bread!.path[0]), "the region it is inside of").toEqual([1, 2, 3]);
  expect(await sold(first!.total)).toEqual([1, 2, 3, 4]);
  expect(await sold(cellOf(bread!, first!))).toEqual([1, 2]);
  expect(cellOf(bread!, second!), "nothing was sold there").toBeUndefined();
});

test("levels across too: a quarter is inside its year", async () => {
  const pivot = await readPivot(sales, {
    rows: "product",
    columns: [
      ["sold_on", "year"],
      ["sold_on", "quarter"],
    ],
    measures: ["amount"],
  });
  expect(pivot.columns.map(({ path }) => path.map(({ value }) => value))).toEqual([
    ["2026", "2026-Q1"],
    ["2026", "2026-Q2"],
  ]);
  expect(tableOf(pivot, "amount")).toEqual([
    ["Bread", 550, null, 550],
    ["Milk", 50, 130, 180],
  ]);
});

test("with subtotals, what each region sold in all and in each quarter, before its products", async () => {
  const { sales: listened, questions } = asked();
  const pivot = await readPivot(listened, {
    rows: ["region", "product"],
    columns: [
      ["sold_on", "year"],
      ["sold_on", "quarter"],
    ],
    measures: { Sold, Share: shareOf("Sold") },
    subtotals: true,
  });
  expect(
    pivot.columns.map(({ path, isSubtotal }) => [path.at(-1)?.value, isSubtotal]),
    "a year comes after its quarters",
  ).toEqual([
    ["2026-Q1", false],
    ["2026-Q2", false],
    ["2026", true],
  ]);
  expect(tableOf(pivot, "Sold")).toEqual([
    ["East", null, 30, 30, 30],
    ["East › Milk", null, 30, 30, 30],
    ["North", 300, null, 300, 300],
    ["North › Bread", 250, null, 250, 250],
    ["North › Milk", 50, null, 50, 50],
    ["South", 300, 100, 400, 400],
    ["South › Bread", 300, null, 300, 300],
    ["South › Milk", null, 100, 100, 100],
  ]);
  const holding = pivot.rows.filter(({ isSubtotal }) => isSubtotal);
  expect(holding.map(({ total }) => total.value)).toEqual(["East", "North", "South"]);
  // Each is told among the ones beside it: a region among regions, a product among those of its region.
  const shares = pivot.rows.map(({ total }) => Number(total.measures?.["Share"]).toFixed(2));
  expect(shares).toEqual(["0.04", "1.00", "0.41", "0.83", "0.17", "0.55", "0.75", "0.25"]);
  expect(questions, "the two sides, the columns alone, and the regions by them").toHaveLength(
    3,
  );
});

test("with no columns what each region sold is in the same answer", async () => {
  const { sales: listened, questions } = asked();
  const pivot = await readPivot(listened, {
    rows: ["region", "product"],
    measures: { Sold },
    order: "-Sold",
    subtotals: true,
  });
  expect(tableOf(pivot, "Sold")).toEqual([
    ["South", 400],
    ["South › Bread", 300],
    ["South › Milk", 100],
    ["North", 300],
    ["North › Bread", 250],
    ["North › Milk", 50],
    ["East", 30],
    ["East › Milk", 30],
  ]);
  expect(questions).toHaveLength(1);
});

test("everything, as one: what can be told from the groups, and nothing invented of the rest", async () => {
  const measures = {
    Sold,
    Sales: measure.count("id"),
    Least: measure.min("amount"),
    Most: measure.max("amount"),
    Average: measure.avg("amount"),
    Products: measure.countDistinct("product"),
    Ticket: calculated(["Sold", "Sales"], (sold: number, count: number) => sold / count),
    Share: shareOf("Sold"),
  };
  const pivot = await readPivot(sales, { rows: "region", columns: "product", measures });
  expect(pivot.total).toMatchObject({
    count: 6,
    measures: {
      Sold: 730,
      Sales: 6,
      Least: 30,
      Most: 300,
      Average: null,
      Products: null,
      Ticket: 730 / 6,
      Share: 1,
    },
  });
  // Cut, it is of the ones that came; of a single group, all of it is that group's.
  const best = await readPivot(sales, { rows: "region", measures, order: "-Sold", limit: 1 });
  expect(best.total.measures).toMatchObject({ Sold: 400, Average: 200, Products: 2 });
  const none = await readPivot(defineCollection({ meta: saleMeta, rows: [] }), {
    rows: "region",
    measures,
  });
  expect(none.total).toMatchObject({ count: 0, measures: { Sold: null } });
});

test("everything opens its records too: the ones it was asked of, or those of the rows that came", async () => {
  const readOf = async (limit?: number) => {
    const { total } = await readPivot(
      sales,
      { rows: "region", measures: { Sold }, order: "-Sold", limit },
      { criteria: criteria<Sale>().selection(["product", "=", "Milk"]) },
    );
    const { rows } = await readCollection(sales, total.criteria);
    return rows.map(({ id }) => id);
  };
  expect(await readOf()).toEqual([3, 5, 6]);
  expect(await readOf(1), "only of the region that sold most milk").toEqual([5]);
});

test("a report keeps the collection's scope when filtering and opening the total", async () => {
  const bread = defineCollection({
    meta: saleMeta,
    rows: SALES,
    criteria: ["product", "=", "Bread"],
  });
  const axes = { rows: "region", columns: "product", measures: { Sold } } as const;
  expect((await readPivot(bread, axes)).total.count).toBe(3);
  const pivot = await readPivot(bread, axes, {
    criteria: {
      selection: { field: "region", operator: "=", value: "North" },
      order: [{ field: "amount", descending: true }],
      pagination: { limit: 1 },
    },
  });
  expect(pivot.total).toMatchObject({ count: 2, measures: { Sold: 250 } });
  expect(pivot.columns.map(({ names }) => names)).toEqual([["Bread"]]);
  expect((await readCollection(sales, pivot.total.criteria)).rows).toEqual([
    SALES[1],
    SALES[0],
  ]);
});

test("an exact amount is added up digit by digit", async () => {
  const exactMeta = defineMeta({
    identity: "id",
    fields: {
      id: field.integer(),
      region: field.text(),
      amount: field.number({ exact: true, total: "sum" }),
    },
  });
  const dues = defineCollection({
    meta: exactMeta,
    rows: [
      { id: 1, region: "North", amount: "0.10" },
      { id: 2, region: "South", amount: "0.20" },
      { id: 3, region: "East", amount: "10000000000000000.30" },
    ],
  });
  const pivot = await readPivot(dues, { rows: "region" });
  expect(pivot.total.measures).toEqual({ amount: "10000000000000000.60" });
});

test("more rows than a pivot draws: the total is of them all, as the columns say", async () => {
  const { sales: many, questions } = asked(
    Array.from({ length: 130 }, (_, id) =>
      sale(id, `R${String(id)}`, id % 2 === 0 ? "Bread" : "Milk", "2026-01-05", 1, 0),
    ),
  );
  const pivot = await readPivot(many, {
    rows: "region",
    columns: "product",
    measures: { Sold },
  });
  expect(questions).toHaveLength(2);
  expect([pivot.rows.length, pivot.rowsCount]).toEqual([100, 130]);
  expect(pivot.columns.map(({ total }) => total.measures?.["Sold"])).toEqual([65, 65]);
  expect(pivot.total).toMatchObject({ count: 130, measures: { Sold: 130 } });
});

const MANY = Array.from({ length: 205 }, (_, id) =>
  sale(id, `R${String(id)}`, `P${String(id % 103)}`, "2026-01-05", id + 1, 0),
);

test("the display limit leaves the total whole, an explicit limit cuts it", async () => {
  const { sales: many, questions } = asked(MANY);
  const axes = {
    rows: "region",
    measures: { Sold, Least: measure.min("amount"), Average: measure.avg("amount") },
    order: "-Sold",
  } as const;
  const pivot = await readPivot(many, axes);
  expect([pivot.rows.length, pivot.rowsCount]).toEqual([100, 205]);
  expect(pivot.total).toMatchObject({
    count: 205,
    measures: { Sold: 21115, Least: 1, Average: null },
  });
  expect(questions.map(({ grouping }) => grouping?.pagination)).toEqual([
    { limit: 100 },
    { limit: 10_000 },
  ]);
  const top = await readPivot(many, { ...axes, limit: 2 });
  expect(top.total).toMatchObject({ count: 2, measures: { Sold: 409 } });
  expect(questions).toHaveLength(3);
});

test("when neither side fits, the shorter one is asked once, with no cells nor records", async () => {
  const { sales: many, questions } = asked(MANY);
  const pivot = await readPivot(many, {
    rows: "region",
    columns: "product",
    measures: { Sold },
    order: "-Sold",
  });
  expect([pivot.rows.length, pivot.columns.length]).toEqual([100, 100]);
  expect(pivot.total).toMatchObject({ count: 205, measures: { Sold: 21115 } });
  expect(questions).toHaveLength(3);
  expect(questions[2]).toMatchObject({
    grouping: {
      group_by: [{ field: "product" }],
      pagination: { limit: 10_000 },
    },
    pagination: { limit: 0 },
  });
  expect(questions[2]?.grouping?.order).toBeUndefined();
});

/** Whoever has the rows of `rows`, when it answers groups its own way. */
function answeredBy(
  rows: readonly Sale[],
  own: (page: Page<Bucket<Sale>>, question: Criteria<Sale>) => Page<Bucket<Sale>>,
) {
  const held = fromRows(rows, { meta: saleMeta });
  return defineCollection({
    meta: saleMeta,
    search: async (question: Criteria<Sale>) => held.read(question),
    group: async (question: Criteria<Sale>) => own(await held.group!(question), question),
  });
}

test("one that does not say how many groups there are is asked for the rest of them too", async () => {
  const uncounted = answeredBy(MANY, ({ rows }) => ({ rows }) as Page<Bucket<Sale>>);
  const pivot = await readPivot(uncounted, { rows: "region", measures: { Sold } });
  expect([pivot.rows.length, pivot.rowsCount]).toEqual([100, null]);
  expect(pivot.total).toMatchObject({ count: 205, measures: { Sold: 21115 } });
});

test("a product born while it is read is no failure: the total is of all of them by then", async () => {
  let times = 0;
  const born = fromRows([...MANY, sale(205, "R205", "P205", "2026-01-05", 1000, 0)], {
    meta: saleMeta,
  });
  const growing = defineCollection({
    meta: saleMeta,
    search: () => [],
    group: async (question: Criteria<Sale>) =>
      times++ === 0
        ? fromRows(MANY, { meta: saleMeta }).group!(question)
        : born.group!(question),
  });
  const pivot = await readPivot(growing, { rows: "region", measures: { Sold } });
  expect(pivot.total).toMatchObject({ count: 206, measures: { Sold: 22115 } });
});

test("a part of the groups tells no figure of everything, and how many rows there are", async () => {
  // It answers a hundred at most, however many it is asked for.
  const capped = answeredBy(MANY, ({ rows, ...page }) => ({
    ...page,
    rows: rows.slice(0, 100),
  }));
  const pivot = await readPivot(capped, { rows: "region", measures: { Sold } });
  expect([pivot.rows.length, pivot.rowsCount]).toEqual([100, 205]);
  expect(pivot.total).toMatchObject({ count: 205, measures: { Sold: null }, criteria: {} });
});

test("past ten thousand groups on both sides, none of them is brought to be added up", async () => {
  const limits: unknown[] = [];
  const countless = answeredBy(MANY, (page, { grouping }) => {
    limits.push(grouping?.pagination?.limit);
    return { ...page, groupsCount: 20_000 };
  });
  const pivot = await readPivot(countless, {
    rows: "region",
    columns: "product",
    measures: { Sold },
  });
  expect(limits).toEqual([100, 100]);
  expect(pivot.total).toMatchObject({ count: 205, measures: { Sold: null } });
});

test("a report that is cancelled asks nothing more, though who answers it ignores the signal", async () => {
  const aborter = new AbortController();
  const source = fromRows(MANY, { meta: saleMeta });
  let calls = 0;
  const interrupted = defineCollection({
    meta: saleMeta,
    search: () => [],
    group: (question: Criteria<Sale>) => {
      calls++;
      aborter.abort();
      return source.group!(question);
    },
  });
  await expect(
    readPivot(interrupted, { rows: "region" }, { signal: aborter.signal }),
  ).rejects.toBe(aborter.signal.reason);
  expect(calls).toBe(1);
});

test("the order of what is inside says nothing of which regions come", async () => {
  const pivot = await readPivot(sales, {
    rows: ["region", "product"],
    measures: { Sold },
    order: ["-product", "-Sold"],
    limit: 2,
  });
  expect(pivot.rows.map(({ path }) => path.map(({ value }) => value).join(" › "))).toEqual([
    "South › Milk",
    "South › Bread",
    "North › Milk",
    "North › Bread",
  ]);
});

test("with no columns each row has its figures, in one question", async () => {
  const { sales: listened, questions } = asked();
  const pivot = await readPivot(listened, { rows: "region", measures: { Sold } });
  expect(pivot.columns).toEqual([]);
  expect(pivot.rows.map(({ total }) => [total.value, total.measures?.["Sold"]])).toEqual([
    ["East", 30],
    ["North", 300],
    ["South", 400],
  ]);
  expect(questions).toHaveLength(1);
});

test("the two that sold most, and what a column says is of them", async () => {
  const axes = { rows: "region", measures: { Sold }, order: "-Sold", limit: 2 } as const;
  const alone = await readPivot(sales, axes);
  expect(alone.rows.map(({ total }) => total.value)).toEqual(["South", "North"]);
  expect(alone.rowsCount, "of three").toBe(3);

  const { sales: listened, questions } = asked();
  const crossed = await readPivot(listened, {
    ...axes,
    rows: ["region", "product"],
    columns: [["sold_on", "quarter"]],
  });
  expect(tableOf(crossed, "Sold")).toEqual([
    ["South › Bread", 300, null, 300],
    ["South › Milk", null, 100, 100],
    ["North › Bread", 250, null, 250],
    ["North › Milk", 50, null, 50],
  ]);
  expect(crossed.columns.map(({ total }) => total.measures?.["Sold"])).toEqual([600, 100]);
  expect(questions).toHaveLength(3);
});

test("only the rows whose figures hold it, with every one of their crossings", async () => {
  const pivot = await readPivot(sales, {
    rows: "region",
    columns: "product",
    measures: { Sold },
    whereMeasures: ["Sold", ">=", 300],
  });
  // North sold 50 of milk, which does not hold it: it is the row that is asked, not the crossing.
  expect(tableOf(pivot, "Sold")).toEqual([
    ["North", 250, 50, 300],
    ["South", 300, 100, 400],
  ]);
  expect(pivot.columns.map(({ total }) => total.measures?.["Sold"])).toEqual([550, 150]);
  const nothing = await readPivot(sales, {
    rows: "region",
    columns: "product",
    measures: { Sold },
    whereMeasures: ["Sold", ">", 1000],
  });
  expect([nothing.rows, nothing.columns]).toEqual([[], []]);
  expect((await readCollection(sales, nothing.total.criteria)).rows).toEqual([]);
});

test("an empty cut opens no records even with a custom identity", async () => {
  const vouchers = defineCollection({
    identity: "code",
    rows: [{ code: "P-0001", state: "paid" }],
  });
  const empty = await readPivot(vouchers, {
    rows: "state",
    measures: {},
    whereMeasures: ["count", ">", 1],
  });
  expect(empty.total.count).toBe(0);
  expect((await readCollection(vouchers, empty.total.criteria)).rows).toEqual([]);
});

test("a figure is made of the others: of what each group is in all, never of an average", async () => {
  const pivot = await readPivot(
    sales,
    {
      rows: "region",
      columns: "product",
      measures: {
        Sold,
        Cost,
        Profit: calculated(["Sold", "Cost"], (sold, cost) => sold - cost),
        Margin: calculated(["Profit", "Sold"], (profit, sold) => profit / sold, "percent"),
        Ticket: calculated(["Sold", "count"], (sold, count) => sold / count),
      },
    },
    { locale: "en" },
  );
  const [east, north] = pivot.rows;
  const [bread] = pivot.columns;
  expect(detailOf(pivot.figures, north?.total.measures)).toBe(
    "Sold 300 · Cost 195 · Profit 105 · Margin 35% · Ticket 100",
  );
  expect(pivot.cellOf(north!, bread!)?.measures?.["Margin"]).toBeCloseTo(0.4);
  expect(bread?.total.measures?.["Profit"]).toBe(200);
  expect(pivot.cellOf(east!, bread!), "a hole is not a zero").toBeUndefined();
  expect(pivot.figures.map(({ isAdditive }) => isAdditive)).toEqual([
    true,
    true,
    false,
    false,
    false,
  ]);
});

test("what part each one is, what there is up to it, how much more than the one before", async () => {
  const pivot = await readPivot(
    sales,
    {
      rows: "region",
      columns: [["sold_on", "month"]],
      measures: {
        Sold,
        Share: shareOf("Sold"),
        "So far": runningOf("Sold"),
        Change: growthOf("Sold"),
      },
      // The rows by what they sold; the months, in their order.
      order: "-Sold",
    },
    { locale: "en" },
  );
  const read = (figure: string) => tableOf(pivot, figure);
  expect(pivot.columns.map(({ total }) => total.value)).toEqual([
    "2026-01",
    "2026-02",
    "2026-04",
  ]);
  expect(read("Sold")).toEqual([
    ["South", 300, null, 100, 400],
    ["North", 100, 200, null, 300],
    ["East", null, null, 30, 30],
  ]);
  expect(read("So far")).toEqual([
    ["South", 300, null, 400, 400],
    ["North", 100, 300, null, 700],
    ["East", null, null, 30, 730],
  ]);
  // A month with nothing is a month: April is not compared with January.
  expect(read("Change").map(([, , ...rest]) => rest)).toEqual([
    [null, null, null],
    [1, null, -0.25],
    [null, null, -0.9],
  ]);
  const share = pivot.figures.find(({ name }) => name === "Share");
  expect(pivot.rows.map(({ total }) => share?.textOf(total.measures?.["Share"]))).toEqual([
    "54.8%",
    "41.1%",
    "4.1%",
  ]);
  const change = pivot.figures.find(({ name }) => name === "Change");
  expect(change?.textOf(1)).toBe("+100%");
});

test("a figure of one's own, among the ones beside it", async () => {
  const pivot = await readPivot(
    sales,
    {
      rows: "region",
      columns: [["sold_on", "month"]],
      measures: {
        Sold,
        Place: compared(["Sold"], rank(), "number"),
        "Of the best": compared(
          ["Sold"],
          (one, level) =>
            numberOf(one, "Sold") /
            Math.max(...level.map((other) => numberOf(other, "Sold"))),
          "percent",
        ),
        "Last two": compared(["Sold"], (_one, level, at) => {
          const last = level.slice(Math.max(0, at - 1), at + 1);
          return (
            last.reduce((total, other) => total + numberOf(other, "Sold"), 0) / last.length
          );
        }),
        // Made of one that compares: how many places it is from the last.
        "From the last": calculated(["Place"], (place) => 3 - place, "number"),
      },
      order: "-Sold",
    },
    { locale: "en" },
  );
  expect(
    pivot.rows.map(({ total }) => [total.value, detailOf(pivot.figures, total.measures)]),
  ).toEqual([
    ["South", "Sold 400 · Place 1 · Of the best 100% · Last two 400 · From the last 2"],
    ["North", "Sold 300 · Place 2 · Of the best 75% · Last two 350 · From the last 1"],
    ["East", "Sold 30 · Place 3 · Of the best 7.5% · Last two 165 · From the last 0"],
  ]);
  // Each crossing among those of its row: January 100, February 200, April none.
  expect(tableOf(pivot, "Last two")[1]).toEqual(["North", 100, 150, null, 350]);
});

test("what cannot be asked nor made says so", async () => {
  await expect(
    readPivot(sales, {
      rows: { field: "sold_on", part: "day_of_week" },
      measures: { Sold },
      limit: 2,
    }),
  ).rejects.toThrow(/a part of a date is no condition on it/);
  await expect(
    readPivot(sales, {
      rows: "region",
      measures: { Ticket: calculated(["Solt" as never], (sold) => sold), Sold },
    }),
  ).rejects.toThrow('"Ticket" is made of "Solt", which nothing written before it works out');
  const flat = defineCollection<Sale>({ search: async () => ({ rows: [...SALES] }) });
  await expect(readPivot(flat, { rows: "region", measures: { Sold } })).rejects.toThrow(
    NotGrouped,
  );
});

// ── Against the plainest way of working it out ───────────────────────────────────────────────

const FIELDS = ["region", "product"] as const;
const MONTHS = ["2026-01-10", "2026-02-10", "2026-05-10", "2027-01-10"];

/** A small random source, the same one each time. */
function diceOf(seed: number) {
  let now = seed;
  return (faces: number) => {
    now = (now * 1103515245 + 12345) % 2147483648;
    return Math.floor((now / 2147483648) * faces);
  };
}

test("whatever it is crossed by, each number is the sum of the rows that fall there", async () => {
  for (let seed = 1; seed <= 25; seed += 1) {
    const roll = diceOf(seed);
    const rows = Array.from({ length: 30 }, (_, id) =>
      sale(
        id,
        `R${String(roll(4))}`,
        `P${String(roll(3))}`,
        MONTHS[roll(MONTHS.length)]!,
        roll(50),
        roll(40),
      ),
    );
    const held = defineCollection({ meta: saleMeta, rows });
    const down = roll(2) === 0 ? [...FIELDS] : [FIELDS[roll(2)]!];
    const limit = roll(3) === 0 ? 1 + roll(3) : undefined;
    const pivot = await readPivot(held, {
      rows: down,
      columns: [
        ["sold_on", "year"],
        ["sold_on", "month"],
      ],
      measures: { Sold },
      order: "-Sold",
      limit,
      subtotals: roll(2) === 0,
    });
    const sold = (of: (row: Sale) => boolean) =>
      rows.filter(of).reduce((total, { amount }) => total + amount, 0);
    const isIn = (path: readonly { value: unknown }[], row: Sale) =>
      path.every(({ value }, at) => row[down[at]!] === value);
    const isShown = (row: Sale) => pivot.rows.some(({ path }) => isIn(path, row));
    expect(pivot.total).toMatchObject({
      count: rows.filter(isShown).length,
      measures: { Sold: sold(isShown) },
    });
    for (const row of pivot.rows) {
      expect(row.isSubtotal).toBe(row.path.length < down.length);
      expect(row.total.measures?.["Sold"]).toBe(sold((one) => isIn(row.path, one)));
      for (const column of pivot.columns) {
        // A year, or one of its months: how the day it was sold on starts.
        const period = String(column.total.value);
        const falls = (one: Sale) => isIn(row.path, one) && one.sold_on.startsWith(period);
        const cell = pivot.cellOf(row, column);
        if (rows.some(falls)) expect(cell?.measures?.["Sold"]).toBe(sold(falls));
        else expect(cell).toBeUndefined();
      }
    }
    for (const { total } of pivot.columns)
      expect(total.measures?.["Sold"]).toBe(
        sold((one) => isShown(one) && one.sold_on.startsWith(String(total.value))),
      );
    const outermost = new Set(rows.map((row) => row[down[0]!]));
    expect(pivot.rowsCount).toBe(outermost.size);
    const shown = new Set(pivot.rows.map(({ path }) => path[0]?.value));
    expect(shown.size).toBe(Math.min(limit ?? outermost.size, outermost.size));
    // None that did not come sold more than one that did.
    const least = Math.min(...[...shown].map((one) => sold((row) => row[down[0]!] === one)));
    for (const one of outermost)
      if (!shown.has(one))
        expect(sold((row) => row[down[0]!] === one)).toBeLessThanOrEqual(least);
  }
});
