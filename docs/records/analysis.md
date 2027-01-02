# A set, crossed

What a region sold of each product and each quarter, at what margin, and which ten sold most: a collection split by two
sides, and what is worked out where they meet. Of a file, of a server or of rows in hand.

## The problem

Somebody asks how the year went. The screen has twenty rows, and a hundred thousand sales behind it. Three ways of
answering go wrong:

- **Adding up what is on screen.** «12 paid» of a set of 187.
- **An average of averages.** The margin of each sale, averaged, is not the margin of the region: a hundred small sales at
  60% and one of a million at 5% are not a region at 59%.
- **A question per number.** A board of six figures asks six times, and each one is of another moment.

And a report is never one field by another: a product is inside its region, a quarter inside its year, and the columns
are often none.

## The engineering concept

- **[Cross tabulation](https://en.wikipedia.org/wiki/Contingency_table)**, what a spreadsheet calls a pivot table: a set
  grouped by two sides at once.
- **[Measures are additive, semi-additive or not](https://www.kimballgroup.com/data-warehouse-business-intelligence-resources/kimball-techniques/dimensional-modeling-techniques/additive-semi-additive-non-additive-fact/)**:
  a sum may be added up again; an average, a median and a count of different ones may not, so a total is worked out of
  the rows, never of the cells.
- **Calculated measures**: a ratio is made of totals, after they are added up.

## How the industry solves it, and the alternatives

| Approach                                                                                                                       | How                                          | Trade-off                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- | ------------------------------------------------------------------------------------------ |
| A pivot library in the browser ([PivotTable.js](https://pivottable.js.org), [WebDataRocks](https://www.webdatarocks.com/doc/)) | It is handed every row, and folds them       | Any shape, for what fits in the page; a set on a server is downloaded whole                |
| A semantic layer ([Cube](https://cube.dev/docs), [Malloy](https://www.malloydata.dev))                                         | The figures are declared on a server         | One truth for every report; another service, and nothing for the rows a screen has in hand |
| `GROUP BY` written for each report                                                                                             | An endpoint each                             | Exact and fast; a new question is a change of the server                                   |
| Excel, [Power BI](https://learn.microsoft.com/en-us/dax/dax-overview)                                                          | Fields dragged to rows, columns and values   | Everything; outside the application                                                        |
| Sincpro: `usePivot` over a collection                                                                                          | The same question, asked of whoever has them | What is not a group nor a figure is worked out in the source                               |

## How Sincpro does it, and why

- **It is a question of the collection.** Its search and its filter are in it, so the list and the pivot never disagree,
  and it does not know whether a file, a server or the page answers.
- **Nothing is added up from the cells.** Each row and each column says what it is in all, worked out of every row of the
  set by whoever has them.
- **What holds others is a line too, when it is asked for** (`subtotals`): each region before its products, each year
  after its quarters, with what it is in every column.
- **The total of everything says what it can.** A sum, a count, the least and the most are told from those of the groups,
  an exact amount digit by digit. An average or how many different ones is not, and is `null`. Written as made of others
  it is told too: `calculated(["Sold", "Sales"], (sold, sales) => sold / sales)`.
- **A side is a list of levels**, written as a grouping is: `["region", "product"]`, `[["sold_on", "quarter"]]`. One field
  alone is its name. With no columns each row has its own figures.
- **A figure has the name a person reads**, and is measured or made of others. One made of others (`calculated`) is handed
  what was already added up: a margin is profit over sales of the whole region.
- **What compares a group with the ones beside it** — its share, what there is up to it, how much it grew — is worked out
  where its whole level is in hand, in the order it is drawn. A month with nothing is a month: April is not compared with
  January because nobody bought in between. It is the arithmetic of
  [criteria's analysis](https://github.com/Sincpro-SRL/sincpro_criteria/blob/main/docs/analysis.md), and one of your own
  goes in by the same door: `compared(["Sold"], rank(), "number")`.
- **A line says what it is called.** `row.names` is `["North", "Bread"]`, in the words of the structure: «Paid» for
  `paid`, «November 2026» for a month, «November» inside its year, and a record that came with its key alone by its
  name. Whoever draws it keeps no table of months.
- **Cut, it speaks of what it shows.** With `limit` or `whereMeasures` the rows that come are asked first, and what a
  column and the total say is of them.
- **What is misspelt does not compile**: a field, a figure it is put in order by, one that another is made of.

### Which records a total opens

`readPivot` combines the collection's permanent criteria with the report filter. The order of records
survives in `total.criteria` for drill-down. Row pagination is dropped. On screen, `usePivot` includes
descendants even when a tree only shows its roots. A pinned filter still narrows the pivot.

A side shows up to a hundred of its outermost groups, and the total is of every one all the same. When
a side came whole — twelve months across, however many products down —, it says the total. When none
did, the shorter one is asked for once more, in one question and with nothing inside its groups. An
explicit `limit` or `whereMeasures` picks the rows first, and the total is of them; when none is left,
opening it returns no records.

Past ten thousand groups on both sides they are not brought: every figure of the total is `null`, for
one of a part of them would be another number, and its `count` is still how many rows there are.
Whoever answers groups says how many they are (`groupsCount`, `groups_count` on the wire): a hundred
with nothing said may be all of them or not, and cost one question more.

## Executable example

The sales of a shop, with nobody drawing:

```ts runnable
import assert from "node:assert/strict";

import { defineCollection, defineMeta, field } from "@sincpro/client-framework";
import {
  calculated,
  detailOf,
  readPivot,
  shareOf,
} from "@sincpro/client-framework/collections";
import { measure } from "@sincpro/criteria";

const saleMeta = defineMeta({
  identity: "id",
  fields: {
    id: field.integer(),
    region: field.text(),
    product: field.text(),
    sold_on: field.date(),
    amount: field.number(),
    cost: field.number(),
  },
});
const sales = defineCollection({
  meta: saleMeta,
  rows: [
    {
      id: 1,
      region: "North",
      product: "Bread",
      sold_on: "2026-01-05",
      amount: 100,
      cost: 60,
    },
    { id: 2, region: "North", product: "Milk", sold_on: "2026-05-05", amount: 100, cost: 90 },
    {
      id: 3,
      region: "South",
      product: "Bread",
      sold_on: "2026-01-09",
      amount: 300,
      cost: 150,
    },
    { id: 4, region: "East", product: "Milk", sold_on: "2026-06-20", amount: 30, cost: 10 },
  ],
});

// The two regions that sold most, with their products, by quarter
const pivot = await readPivot(
  sales,
  {
    rows: ["region", "product"],
    columns: [["sold_on", "quarter"]],
    measures: {
      Sold: measure.sum("amount"),
      Cost: measure.sum("cost"),
      Margin: calculated(["Sold", "Cost"], (sold, cost) => (sold - cost) / sold, "percent"),
    },
    order: "-Sold",
    limit: 2,
  },
  { locale: "en" },
);
assert.deepEqual(
  pivot.rows.map(({ names }) => names.join(" › ")),
  ["South › Bread", "North › Bread", "North › Milk"],
);
assert.deepEqual(
  pivot.columns.map(({ names }) => names),
  [["Q1 2026"], ["Q2 2026"]],
);
assert.equal(pivot.rowsCount, 3, "two of the three regions came");
assert.equal(pivot.total.measures?.["Sold"], 500, "what the two sold");

const [bread] = pivot.rows;
const [firstQuarter, secondQuarter] = pivot.columns;
assert.equal(
  detailOf(pivot.figures, bread?.total.measures),
  "Sold 300 · Cost 150 · Margin 50%",
);
assert.equal(pivot.cellOf(bread!, firstQuarter!)?.measures?.["Sold"], 300);
assert.equal(
  pivot.cellOf(bread!, secondQuarter!),
  undefined,
  "nothing fell there: it is no zero",
);

// With no columns, each row and what it came to, in one question; and each region before its products
const byRegion = await readPivot(sales, {
  rows: ["region", "product"],
  measures: { Sold: measure.sum("amount"), Share: shareOf("Sold") },
  order: "-Sold",
  limit: 2,
  subtotals: true,
});
assert.deepEqual(
  byRegion.rows.map(({ total, isSubtotal }) => [
    isSubtotal,
    total.value,
    total.measures?.["Sold"],
  ]),
  [
    [true, "South", 300],
    [false, "Bread", 300],
    [true, "North", 200],
    [false, "Bread", 100],
    [false, "Milk", 100],
  ],
);
```

On a screen it is asked again when the list is searched, when it is filtered and when somebody writes:

```tsx runnable
import type { RecordOf } from "@sincpro/client-framework";
import { type Collection, useCollection, usePivot } from "@sincpro/client-framework/react";
import { renderToString } from "react-dom/server";

type Sale = RecordOf<typeof saleMeta>;

/** What each region sold each month, of whatever the list is asked for. */
function SoldByMonth({ sold }: { sold: Collection<Sale> }) {
  const pivot = usePivot(sold, {
    rows: "region",
    columns: [["sold_on", "month"]],
    measures: { Sold: measure.sum("amount") },
  });
  if (pivot.status === "failed") return <button onClick={pivot.reload}>Read again</button>;
  return (
    <table>
      <tbody>
        {pivot.rows.map((region) => (
          <tr key={region.key}>
            <th>{region.names.join(" · ")}</th>
            {pivot.columns.map((month) => (
              <td key={month.key}>{pivot.cellOf(region, month)?.measures?.Sold as number}</td>
            ))}
            <td>{region.total.measures?.Sold as number}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const Report = () => <SoldByMonth sold={useCollection(sales)} />;
assert.match(renderToString(<Report />), /<table>/);
```

`region.total.criteria` is the question that reads the sales of a region, and that of a crossing the ones of that month:
handed to `useCollection`, they are the list a person opens by pressing a figure.

## Reference

From `@sincpro/client-framework/collections`; the hooks, from `/react`.

| Written         | What it says                                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `rows`          | One field by its name, a level (`{ field, grain }`, `{ field, part: "day_of_week" }`), or a list of them, outermost first |
| `columns`       | The same. None: each row has its figures                                                                                  |
| `measures`      | Fields, each by what its structure says (`total`), or figures by their names                                              |
| `order`         | How the rows come: `"-Sold"`, `"count"`, `["region", "-Sold"]`. Without it, by their values                               |
| `limit`         | The most outermost rows, with everything inside them                                                                      |
| `whereMeasures` | Only the outermost rows whose figures hold it: `["Sold", ">", 1000]`                                                      |
| `subtotals`     | Also a line for each group that holds others: a row before what is inside it, a column after                              |

| A figure                                          | What it is                                                                                            |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `measure.sum("amount")`                           | Measured by whoever has the rows: `sum`, `avg`, `min`, `max`, `count`, `countDistinct`, `median`…     |
| `calculated(["Sold", "Cost"], (sold, cost) => …)` | Made of others of its group, or of `"count"`. It reads as the first one; `"percent"` says another way |
| `shareOf("Sold")`                                 | What part of its level it is: «35%»                                                                   |
| `runningOf("Sold")`                               | With every one before it                                                                              |
| `growthOf("Sold")`                                | How much more than the one before: «+12%»                                                             |
| `compared(["Sold"], (group, level, at) => …)`     | Any other comparison with the ones beside it: its place, how far from the best, an average that moves |

| Piece                                    | What it is                                                                                                              |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `usePivot`                               | It on a screen                                                                                                          |
| `readPivot`                              | Asked with nobody drawing: a report, a script, a test                                                                   |
| `PivotLine` (`names`, `path`, `total`)   | A row or a column: what it is called, the groups it is inside of, and its own                                           |
| `cellOf(row, column)`                    | Where they meet; `undefined` where nothing fell                                                                         |
| `isSubtotal` of a line                   | It holds others that are lines too                                                                                      |
| `total`                                  | Everything that was crossed, as one more group: how many rows, what each figure came to, and the question that opens it |
| `levels`, `figures`, `rowsCount`         | What each side is split by, how each figure reads, and how many rows there are in all                                   |
| `useGroups`, `useStages` with `measures` | The same figures in a list read group by group, without the ones that need a whole level                                |

A list read page by page takes `calculated` and not `shareOf`: what part a group is of eighty that were read of eight
hundred says nothing.

## What it does not do

- It changes no row before counting it: what is worked out of each sale — its margin, its week — is a field of a
  [source made of others](sources.md).
- It cuts no side that starts with a part of a date: «the three weekdays that sell most» is not a condition on a date.
- For browsing individual groups past the default display limit, use a grouped list.
