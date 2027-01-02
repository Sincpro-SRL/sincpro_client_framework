# Many data

A collection, and everything a person does with it: its question, its page, its groups, the ones chosen and what they
add up to. Of rows in hand, of whatever answers a question, or of the use cases of an application.

## The problem

Two of them, at the two ends:

- **Four rows need a server.** A list of expenses written by hand wants to be searched and ordered like any other, and
  the piece that does it asks for an entity, a key and somebody who answers.
- **A page lies about the whole.** A list of a million dues sorts the twenty rows in hand and says that the oldest is
  from March; page two holds one from January. Page four hundred takes a minute, because the database counts its way
  there.

## The engineering concept

- **[Repository's port](https://alistair.cockburn.us/hexagonal-architecture/)**: a collection is asked, and it does not
  matter who answers.
- **[Specification](https://martinfowler.com/apsupp/spec.pdf)**: the question is a value (a criteria), built by a
  search, a filter and an order.
- **Keyset pagination** ([Winand](https://use-the-index-luke.com/no-offset)): the next page starts after the last row,
  so page four hundred costs what page one does.
- **[Presentation Model](https://martinfowler.com/eaaDev/PresentationModel.html)**: its state and its gestures, apart
  from the table that draws it.

## How the industry solves it, and the alternatives

| Approach                                                     | How                                                 | Trade-off                                                                 |
| ------------------------------------------------------------ | --------------------------------------------------- | ------------------------------------------------------------------------- |
| [TanStack Table](https://tanstack.com/table)                 | Rows in, a headless table out                       | Any row; asking a server for the page, the order and the groups is yours  |
| [useAsyncList](https://react-aria.adobe.com/useAsyncList)    | A `load` function that answers items                | Any origin; no groups, no totals, no count of the whole                   |
| [RTK Query](https://redux-toolkit.js.org/rtk-query/overview) | An endpoint per question, cached                    | Every operation is named; what a list does with them is written each time |
| Odoo's `DynamicList` and `StaticList`                        | One for the server's records, one for lines in hand | Complete; both are of a model of that server                              |
| Sincpro: `useCollection` over rows, a source or a definition | The same gestures, whoever answers                  | Each gesture is a question; who answers says what it can                  |

## How Sincpro does it, and why

- **It knows no entity.** It is handed rows, something that answers a criteria, or a definition of who does. What a
  datum is, is [its structure](structures.md); a name comes last ([entities](entities.md)).
- **What is written is what runs.** `search` is a function that executes a use case, or an operation of a contract.
  Nothing is put in between unseen.
- **Nothing is sorted, added up or counted in hand**, unless every row is: then it is the whole, and it is answered here.
- **Rows handed over stay in the order they were given**, until somebody says another: the question, the collection
  (`order`) or the structure (`defaultOrder`). The lines of an entry are read debit first because they were written so.
- **What narrows adds up.** A collection's own cut, a search, a filter and an order are asked together; none replaces
  another.
- **A letter asks nothing; its pause does.** And an answer that comes late, for a question nobody asks any more, lands
  nowhere.
- **A group is a question.** Opening it asks for its rows; what it adds up to is said by whoever has them.
- **What may be done with many is on it.** A `command` of a collection takes the ones chosen — the keys ticked, or «all
  that match», never read for a use case of the application — as one use case: it is done or it is not. When it is over
  the collection is read again, once. What is done to each, one by one, is a command of [the record](records.md).
- **A name is how one hears of another.** With `name`, what a record of the same name stores is read again here. Without
  it, `reload()` is called by whoever knows.

## Executable example

The same seven dues, by hand and through a use case:

```ts runnable
import assert from "node:assert/strict";

import {
  BoundedContext,
  defineCollection,
  defineMeta,
  Feature,
  field,
  Query,
  type RecordOf,
} from "@sincpro/client-framework";
import { readCollection } from "@sincpro/client-framework/collections";
import { type Criteria, criteria, fromRows, type Page } from "@sincpro/criteria";

const dueMeta = defineMeta({
  identity: "id",
  fields: {
    id: field.text(),
    amount: field.integer(),
    state: field.choice(["open", "paid"]),
  },
});
type Due = RecordOf<typeof dueMeta>;
const rows: Due[] = Array.from({ length: 7 }, (_, index) => ({
  id: `due-${index + 1}`,
  amount: (index + 1) * 10,
  state: index % 2 === 0 ? "open" : "paid",
}));
const asked = criteria<Due>().selection(["state", "=", "open"]).order("-amount").limit(2);

// Rows in hand: every one there is, searched, ordered and paged here
const byHand = defineCollection({ meta: dueMeta, rows });
const first = await readCollection(byHand, asked);
assert.deepEqual(
  first.rows.map(({ id }) => id),
  ["due-7", "due-5"],
  "the greatest of all, not of the page",
);

// A use case of the application: who has them is its business
class ListDues extends Query<Page<Due>> {
  constructor(readonly asked: Criteria<Due>) {
    super();
  }
}
const payments = new BoundedContext("payments");
payments.feature(
  ListDues,
  class DuesListed extends Feature<ListDues, Page<Due>> {
    async execute({ asked }: ListDues) {
      return fromRows(rows, { meta: dueMeta }).read(asked);
    }
  },
);
const dues = defineCollection({
  meta: dueMeta,
  search: (asked: Criteria<Due>, call) => payments.execute(new ListDues(asked), call),
});
assert.deepEqual((await readCollection(dues, asked)).rows, first.rows);
```

On a screen it is one line, and its gestures ([the hooks](../react.md)):

```tsx
const expenses = useCollection([{ concept: "Light", amount: 120 }], { pageSize: 10 });
const open = useCollection(dues, {
  criteria: ["state", "=", "open"], // what it always asks, under whatever a person looks for
  order: "-amount",
  pageSize: 20,
});

open.search("jan");
open.filter(["amount", ">", 20]);
open.orderBy(["state", "-amount"]);
open.next();

// commands: { remind: (chosen, { text }: { text: string }, call) => … }, in `defineCollection`
const { selection } = useSelection(open);
await open.commands.remind.run(selection, { text: "It is due tomorrow" });
open.commands.remind.error; // why it was refused; `isRunning`, whether it is on its way
```

What is defined is written outside of the component, once: it is known by being the one it is, and one written inside
would be another on every draw. It is refused, saying so. Rows in hand may be written where they are drawn.

## How each thing is asked

One alone is written alone, several are a list, and a name that is no field of it does not compile.

| What               | Written                                                                                   | Where                                                                        |
| ------------------ | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Which ones         | `["state", "=", "open"]`, or `{ any: […] }`, `{ all: […] }` of them                       | `criteria`, `filter`, `useCount(dues, …)`, `readCollection(dues, …)`, `when` |
| In what order      | `"-amount"`, or `["state", "-amount"]`                                                    | `order`, `orderBy`, a structure's `defaultOrder`                             |
| Split by what      | `"state"`, `["sold_on", "month"]`, `{ field: "sold_on", part: "day_of_week" }`, or a list | `groupBy`, `groups.group(…)`, each side of a [pivot](analysis.md)            |
| What it adds up to | `["amount"]`, or `{ "Average ticket": measure.avg("amount") }`                            | `measures`                                                                   |

`criteria` also takes a whole one, when more than which ones is said: `criteria<Due>().selection(…).limit(2)`, or
`bucket.criteria`, which is the question that reads the records of a group.

## Who has the rows

One of three, in `defineCollection`, or handed to `useCollection` as it is:

| Written              | When                                                                                        | It answers                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `rows: […]`          | They are all here: countries, the lines of a form                                           | At once, on a server's render too                                            |
| `source: …`          | [Anything that answers a criteria](sources.md): a file, another thread, rows made of others | A page, and its groups when it has `group`                                   |
| `search: (asked, …)` | A use case, or an operation of a contract                                                   | A page — or **an array, which is every row there is**: the rest is done here |

`call`, the last argument, goes to `execute` as it is: a reading nobody waits for any more is cancelled, and a write
pressed twice is one. It also carries what the screen adds to every question (`params`).

## Data to analyse

The structure may change, and the collection is the same: a group, a pivot and a total are questions of it
(`useGroups`, `usePivot`), whoever answers.

```tsx
const sales = defineCollection({
  meta: saleMeta,
  source: fromParquet("/reports/sales-2026.parquet"),
});

const collection = useCollection(sales);
const pivot = usePivot(collection, {
  rows: ["region", "product"],
  columns: [["sold_on", "month"]],
  measures: {
    Sold: measure.sum("amount"),
    Cost: measure.sum("cost"),
    Margin: calculated(["Sold", "Cost"], (sold, cost) => (sold - cost) / sold, "percent"),
  },
  order: "-Sold",
  limit: 10,
});
```

As many levels a side as it takes, or no columns; the ten that sold most; a figure made of others; what part of the
whole each one is, and how much it grew: [a set, crossed](analysis.md). Without `measures`, each group adds up what
its structure says (`total`). A name that is no field of it does not compile, here or in any other gesture.

A million rows of a file are grouped in a fifth of a second, and in a thread of their own the page never stops: how
each source works, what it was measured with and when to hand them to an engine is [who has the rows](sources.md).

Group by group, each one read when it is opened:

```tsx runnable
import { detailOf } from "@sincpro/client-framework/collections";
import { useCollection, useGroups } from "@sincpro/client-framework/react";
import { renderToString } from "react-dom/server";

const byState = defineCollection({ meta: dueMeta, rows, groupBy: "state" });

/** «Open · 4 · Amount 160», and its dues once it is opened. */
function DuesByState() {
  const groups = useGroups(useCollection(byState), { measures: ["amount"] });
  return (
    <ul>
      {groups.buckets.map((state) => (
        <li key={groups.nameOf(state)}>
          <button onClick={() => groups.toggle(state)}>
            {[
              groups.nameOf(state),
              state.count,
              detailOf(groups.figures, state.measures),
            ].join(" · ")}
          </button>
          {groups.rowsOf(state)?.map(({ id, amount }) => (
            <p key={id}>{amount}</p>
          ))}
        </li>
      ))}
    </ul>
  );
}
assert.match(renderToString(<DuesByState />), /<ul>/);
```

`nameOf` reads as a person does: «Paid» for `paid`, «November 2026» for a month, and a record by its name.
`groups.group("state")` splits it another way, and so does `groups.group(["region", ["sold_on", "month"]])`, where
`groupsOf` is the level inside an opened one.

What is on screen stays while it is read again, and when it could not be: `groups.status` and `groups.error` say it of
the first level, and `groups.isReading(state)` and `groups.errorOf(state)` of what an opened group holds. Whoever presses
for more, or opens the group again, asks for it again.

## Reference

From `@sincpro/client-framework/collections`; the hooks, from `/react`.

| Piece                                           | What it is                                                                             |
| ----------------------------------------------- | -------------------------------------------------------------------------------------- |
| `defineCollection`                              | Who has the rows, how it opens (`criteria`, `order`, `groupBy`, `tree`), its commands  |
| `useCollection`                                 | It on a screen: `search`, `filter`, `orderBy`, `next`, `previous`, `more`, `resize`    |
| `useGroups`, `usePivot`, `useTree`, `useStages` | The same set split, [crossed](analysis.md), hung from one another, counted by stage    |
| `useSelection`, `collection.commands`           | The ones chosen, and what is done with them at once: `run`, `rehearse`, `isRunning`    |
| `useCollectionCommand`                          | The same, of a collection that is not on screen                                        |
| `useLookup`, `useRelated`, `useCount`           | Its rows as choices, the ones a record points to, how many                             |
| `readCollection`, `readFirstPage`, `keysOf`     | Asked with nobody drawing — a script, a server that draws —, under what it always asks |
| `readGroups`                                    | The same, of a question that groups: each group, with what was worked out of it        |
| `readMatching`                                  | The ones that match a typed text, for a control that keeps its own list                |
| `readEveryRow`                                  | Every row, whoever has them, to make [another collection](sources.md) of them          |
| `CollectionSession`, `GroupsSession`            | What the hooks follow, without React                                                   |
| `Measures`, `measuresOf`, `sumsOf`              | What a group works out: fields by what the structure says, or figures of one's own     |
| `figuresOf`, `detailOf`                         | What each figure is called and how it reads, and all of them in a line                 |
| `exportCollection`, `exportColumnsOf`, `csvOf`  | Every row of a question, and how a spreadsheet opens them in its region                |
| `Asking`, `Ordering`, `Splitting`               | Which ones, in what order and split by what, as a component of one's own takes them    |
| `groupNameOf`, `groupableOf`                    | What a group is called, and the fields a set may be split by, in words                 |
| `useReorder`, `reorderingOf`, `movesFor`        | Rows put in order by hand: the move, and why it was refused                            |
| `viewsFrom`, `withView`, `SavedViews`           | The views a person keeps                                                               |
| `stepIn`, `placeOf`                             | The one before and after, also past the page                                           |

## What it does not do

It holds no table, no column and no scroll. It does not open a record: [one datum](records.md) has a life of its own.
And it does not answer a question that was refused: a filter that was dropped is told, never hidden.
