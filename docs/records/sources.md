# Who has the rows

A report of a closed year is a file. A margin is a sale joined with what its product cost. A million rows are
crossed in a thread of their own, so the page goes on moving. Each of them is a **source**: it answers a question, and
a [collection](collections.md) does not know which one it asked.

## The problem

- **Analysis lives on the server, or dies on the page.** A panel that crosses sales by region and month asks an
  endpoint written for it. The next question is another endpoint. Brought whole to the browser, the same rows freeze
  the tab: a second of work is a second with no typing, no scroll and no «Cancel».
- **The structure changes.** What is drawn is not what was stored: a margin, a month in each column, two files put
  together. A table bound to a model has nowhere to put it.

## The engineering concept

- **[Ports and adapters](https://alistair.cockburn.us/hexagonal-architecture/)**: one port — a page, its groups, a
  pivot of them — and an adapter for each place rows may be.
- **[Specification](https://martinfowler.com/apsupp/spec.pdf)**: the question is a value (a criteria), so it is sent to
  another thread, compared with the one before, and remembered.
- **[Columnar files](https://parquet.apache.org/docs/overview/motivation/)**: a million rows in 12 MB, and each column
  says what it holds.
- **[Actor](https://en.wikipedia.org/wiki/Actor_model)**: what takes long is done by somebody else, who is sent
  messages and answers them one at a time.

## How the industry solves it, and the alternatives

| Approach                                                                      | How                                                 | Trade-off                                                                       |
| ----------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------- |
| A BI tool embedded                                                            | Its own model, its own screens                      | Complete; another login, another look, and nothing of it is a list of yours     |
| [Arquero](https://idl.uw.edu/arquero/), [Danfo](https://danfo.jsdata.org)     | A data frame, and a language to transform it        | Powerful; a second language beside the one the lists already speak              |
| [DuckDB in the browser](https://duckdb.org/docs/stable/clients/wasm/overview) | SQL over files                                      | Tens of millions of rows; 36 MB to download, and its tables are not your lists  |
| [Comlink](https://github.com/GoogleChromeLabs/comlink)                        | Any object, called across threads                   | General; what is asked, abandoned or repeated is yours to manage                |
| Sincpro: sources                                                              | The same question, answered by whoever has the rows | Transforming is ordinary code; past a few million rows, a source over an engine |

## How Sincpro does it, and why

- **One port.** `read`, `group` and `pivot` (`Source`, of `@sincpro/criteria`). A list, its groups, its totals and its
  pivot ask it, whoever it is, and what changes is one line: where the rows are.
- **Transforming is code, not a language.** `fromLoader` takes a function that answers rows: reading them from
  somewhere, joining two collections, folding one into another. What comes out is a source like any other, with its own
  structure — said, or a function of the rows when they decide it.
- **Brought when somebody asks, and once.** Defining a source brings nothing. Two that ask at the same time wait for
  one load; what failed is brought again the next time.
- **A question is worth remembering.** Over a million rows, `cachedSource` answers the one already asked at once. «Today»
  is another question tomorrow.
- **Only the question and its answer cross threads**, never the rows. One that nobody waits for any more is taken out of
  the line before it is worked out.
- **A part is never passed for the whole.** `readEveryRow` answers every row or says there are too many.

```mermaid
flowchart LR
  F["fromParquet · a file"] --> C
  L["fromLoader · brought,<br/>or made of others"] --> C
  W["fromWorker · another thread"] --> C
  R["fromRows · in hand<br/>(@sincpro/criteria)"] --> C
  S["a server's operation"] --> C
  K["cachedSource"] -. "remembers the answers of any" .-> C
  C["a collection"] --> P["a page · its groups · a pivot · an export"]
  C -- "readEveryRow" --> L
```

## Executable example

Two collections from two places, joined into a third with another structure, and crossed:

```ts runnable
import assert from "node:assert/strict";

import {
  defineCollection,
  defineMeta,
  field,
  type RecordOf,
} from "@sincpro/client-framework";
import {
  readCollection,
  readEveryRow,
  readGroups,
} from "@sincpro/client-framework/collections";
import { cachedSource, fromLoader } from "@sincpro/client-framework/sources";
import { criteria, measure } from "@sincpro/criteria";

type Sale = { id: string; sku: string; units: number; amount: number; sold_on: string };
const sales = defineCollection<Sale>({
  // A file, another company's answer, a table of the device
  source: fromLoader(async () => [
    { id: "1", sku: "bread", units: 10, amount: 50, sold_on: "2026-01-09" },
    { id: "2", sku: "milk", units: 4, amount: 40, sold_on: "2026-01-20" },
    { id: "3", sku: "bread", units: 2, amount: 12, sold_on: "2026-02-03" },
  ]),
});
const products = defineCollection({
  identity: "sku",
  rows: [
    { sku: "bread", cost: 3 },
    { sku: "milk", cost: 7 },
  ],
});

// Another structure: what each sale left
const marginMeta = defineMeta({
  identity: "id",
  fields: {
    id: field.text({ readonly: true }),
    sku: field.text({ label: "Product" }),
    sold_on: field.date({ label: "Sold on" }),
    margin: field.number({ label: "Margin", total: "sum" }),
  },
});
type Margin = RecordOf<typeof marginMeta>;
let worked = 0;
const margins = defineCollection({
  meta: marginMeta,
  source: cachedSource(
    fromLoader<Margin>(
      async () => {
        worked += 1;
        const costs = new Map(
          (await readEveryRow(products)).map(({ sku, cost }) => [sku, cost]),
        );
        return (await readEveryRow(sales)).map(({ id, sku, sold_on, units, amount }) => ({
          id,
          sku,
          sold_on,
          margin: amount - units * (costs.get(sku) ?? 0),
        }));
      },
      { meta: marginMeta },
    ),
  ),
});
assert.equal(worked, 0, "nobody asked yet");

// It is a collection: filtered, ordered, grouped, crossed
const best = await readCollection(margins, criteria<Margin>().order("-margin").limit(1));
assert.deepEqual(best.rows, [{ id: "1", sku: "bread", sold_on: "2026-01-09", margin: 20 }]);
const byMonth = await readGroups(
  margins,
  criteria<Margin>()
    .groupBy(["sold_on", "month"])
    .measures({ margin: measure.sum("margin") }),
);
assert.deepEqual(
  byMonth.rows.map(({ measures }) => measures?.["margin"]),
  [32, 6],
);
assert.equal(worked, 1, "the join was made once");
```

A file, in a thread of its own:

```ts
// sales.worker.ts
import { answerInWorker, cachedSource } from "@sincpro/client-framework/sources";
import { fromParquet } from "@sincpro/client-framework/parquet";

answerInWorker(
  self,
  cachedSource(fromParquet("/reports/sales-2026.parquet", { meta: saleMeta })),
);
```

```tsx
// the page: the same collection, the same list, the same pivot
const sales = defineCollection({
  meta: saleMeta,
  source: fromWorker<Sale>(
    new Worker(new URL("./sales.worker.ts", import.meta.url), { type: "module" }),
  ),
});
const collection = useCollection(sales, { order: "-amount" });
```

## How many rows

Measured with Node 26 on a laptop, over a Parquet of 12 MB with a million sales:

| Question                                                  | Takes                                         |
| --------------------------------------------------------- | --------------------------------------------- |
| The first page: the file read, its structure, twenty rows | 1.0 s                                         |
| Ordered by amount                                         | 0.6 s                                         |
| Grouped by region, added up                               | 0.2 s                                         |
| Region by month, added up                                 | 0.75 s                                        |
| The same again, over `cachedSource`                       | nothing                                       |
| Every row made into another structure, and its first page | 0.5 s                                         |
| Region by month, in another thread                        | 0.75 s, and the page is never held over 20 ms |

Up to a hundred thousand, in the page. Up to a couple of millions, in a worker. Past that they are an engine's work:
five million take 3.75 s to cross and more than a gigabyte, and DuckDB crosses them in a tenth of a second. A `Source`
over it is three functions, and no screen changes.

## Reference

From `@sincpro/client-framework/sources`.

| Piece                                    | What it is                                                                                            |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `fromLoader(load, { meta, identity })`   | Rows brought once, or made of others. `meta` may be a function of the rows. `rows()`, `forget()`      |
| `fromParquet(file, { meta, identity })`  | `/parquet`, with `hyparquet`: an address, bytes, a file somebody chose. Its structure, by its columns |
| `cachedSource(source, { answers })`      | The last answers of any source, fifty unless told. `forget()` lets them go, and the source's rows     |
| `fromWorker(worker)`                     | Rows in another thread: a `Worker`, or any port messages travel by (`MessageSide`)                    |
| `answerInWorker(self, source)`           | The other side: one question at a time, on the page's clock                                           |
| `readEveryRow(collection, { limit, … })` | `/collections`: every row of any collection, a server's too, or `TooManyRows`                         |
| `fromRows(rows, { meta })`, `Source`     | `@sincpro/criteria`: rows in hand, and the port itself                                                |

## What it does not do

- It is not told that a row changed: it is for what stays as it is while somebody looks. `forget()` and a `reload()`
  read it again.
- It writes nothing. What a person changes goes through [a record](records.md), or through a use case.
- It is no engine: past a few million rows, give it one.
