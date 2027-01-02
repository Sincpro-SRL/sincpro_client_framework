import {
  calculated,
  type Crossing,
  defineCollection,
  defineMeta,
  detailOf,
  field,
  growthOf,
  readPivot,
  type RecordOf,
  runningOf,
  shareOf,
} from "@sincpro/client-framework/records";
import { type Criteria, fromRows, measure, type Page } from "@sincpro/criteria";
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
function asked() {
  const questions: Criteria<Sale>[] = [];
  const held = fromRows(SALES, { meta: saleMeta });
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
    });
    const sold = (of: (row: Sale) => boolean) =>
      rows.filter(of).reduce((total, { amount }) => total + amount, 0);
    const isIn = (path: readonly { value: unknown }[], row: Sale) =>
      path.every(({ value }, at) => row[down[at]!] === value);
    const isShown = (row: Sale) => pivot.rows.some(({ path }) => isIn(path, row));
    for (const row of pivot.rows) {
      expect(row.total.measures?.["Sold"]).toBe(sold((one) => isIn(row.path, one)));
      for (const column of pivot.columns) {
        const month = String(column.total.value);
        const falls = (one: Sale) => isIn(row.path, one) && one.sold_on.startsWith(month);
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
