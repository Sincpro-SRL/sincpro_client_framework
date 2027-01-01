# Many records

A list as a person works with it: its question, its page, its groups and what they add up to. The server
answers all of it, so a list of ten rows and one of ten million are the same code.

## The problem: a page that lies about the whole

A list of dues sorts the twenty rows in hand and says that the oldest is from March; page two holds one from
January. The total under the table adds the page, and the manager reads it as the month's. Page four hundred takes a
minute, because the database counts its way there.

## The engineering concept

- **[Specification](https://martinfowler.com/apsupp/spec.pdf)**: the question is a value (a criteria), built by
  a search, a filter and an order, and answered by whoever has the rows.
- **Keyset pagination** ([Winand](https://use-the-index-luke.com/no-offset)): the next page starts after the last
  row, so page four hundred costs what page one does.
- **[Presentation Model](https://martinfowler.com/eaaDev/PresentationModel.html)**: a list's state and its gestures,
  apart from the table that draws it.

## How the industry solves it, and the alternatives

| Approach                      | How                                     | Trade-off                                                        |
| ----------------------------- | --------------------------------------- | ---------------------------------------------------------------- |
| A grid that holds every row   | Sorts and filters in memory             | Instant with hundreds; impossible with millions                  |
| `page=400`                    | The database skips                      | Simple; slow far away, and rows move between pages               |
| Sincpro: the question travels | A criteria, a cursor, groups and totals | Every gesture is a request; the answer is always about the whole |

## How Sincpro does it, and why

- **Nothing is sorted, added up or counted in hand.** What is asked of the page would be a lie about the rest.
- **What narrows adds up.** A list's own cut, a search, a filter and an order are asked together; none replaces
  another.
- **A letter asks nothing; its pause does.** And an answer that comes late, for a question nobody asks any more,
  lands nowhere.
- **A group is a question.** Opening it asks for its rows; what it adds up to is the server's.
- **A way of looking has a name.** «To collect» is the dues under a fixed cut, declared once with `defineList`.

## Executable example

Seven dues, two to a page, over a server in memory:

```ts runnable
import assert from "node:assert/strict";

import {
  defineMeta,
  entity,
  records,
  field,
  memoryTransport,
  metaStore,
  operation,
  restOperations,
} from "@sincpro/client-framework";
import { defineList, ListingSession } from "@sincpro/client-framework/records";

type Due = { id: string; amount: number; state: string };
const dueMeta = defineMeta({
  aggregate: "Due",
  identity: "id",
  fields: { id: field.text(), amount: field.integer(), state: field.text() },
});
const dueEntity = entity<Due>("payments:due", { model: "Due" });
const dues = records(dueEntity, {
  search: operation<{ criteria?: unknown }, { items: Due[] }>({
    identity: "payments.QuerySearchDues",
    role: "search",
    query: true,
    entities: ["Due"],
    targets: {},
    rest: { method: "GET", path: "/dues" },
  }),
});
const rows: Due[] = Array.from({ length: 7 }, (_, index) => ({
  id: `due-${index + 1}`,
  amount: (index + 1) * 10,
  state: index % 2 === 0 ? "open" : "paid",
}));
const operations = restOperations(memoryTransport({ "/dues": { meta: dueMeta, rows } }));
const metas = metaStore();
metas.set(dues.key, dueMeta);

const session = new ListingSession<Due>({
  scope: {
    entity: dues,
    input: {},
    base: { pagination: { limit: 2 } },
    tree: undefined,
  },
  means: { operations, paging: "pages", maxRows: 100, page: undefined },
  metas,
  isFlat: false,
});
const leave = session.attend();
const answered = () => new Promise((done) => setTimeout(done, 5));
const shown = () => session.snapshot().rows.map(({ id }) => id);

session.filter({ field: "state", operator: "=", value: "open" });
session.orderBy({ field: "amount", descending: true });
await answered();
assert.deepEqual(shown(), ["due-7", "due-5"], "the greatest of all, not of the page");
session.next();
await answered();
assert.deepEqual(shown(), ["due-3", "due-1"]);
leave();

// A way of looking at them, with its name
const toCollect = defineList(dues, {
  id: "to-collect",
  title: "To collect",
  scope: { selection: { field: "state", operator: "=", value: "open" } },
});
assert.equal(toCollect.entity, dues);
```

## Reference

| Piece                                  | What it is                                                                         |
| -------------------------------------- | ---------------------------------------------------------------------------------- |
| `ListingSession`                       | `search`, `filter`, `orderBy`, `next`, `prev`, `more`, `resize`, `showTree`        |
| `GroupsSession`                        | `group`, `open`, `close`, `moreGroups`, `more`: levels, and the rows of each group |
| `defineList`, `namedListOf`, `trashOf` | A way of looking with its name, and the archived ones                              |
| `readListing`, `listingAsk`            | The first page, asked with no session: a server that draws, a script               |
| `measuresOf`, `sumsOf`, `fieldTotalOf` | What a group adds up to, by what the model says                                    |
| `comparisonOf`, `weightedAverageOf`    | A figure against another                                                           |
| `reorderingOf`, `movesFor`             | Records put in order by hand                                                       |
| `exportColumnsOf`, `csvOf`             | The list as a spreadsheet opens it in its region                                   |
| `categoriesOf`, `periodOf`, `pointOf`  | The records as lanes, days and places                                              |
| `viewsFrom`, `withView`, `SavedViews`  | The views a person keeps                                                           |
| `stepIn`, `placeOf`                    | The record before and after, also past the page                                    |

With React they are `useListing`, `useGroups`, `usePivot`, `useTree` and `useSelection` ([hooks](../react.md)).

## What it does not do

It holds no table, no column and no scroll. And it does not answer a question the server refuses: a filter that
was dropped is told, never hidden.
