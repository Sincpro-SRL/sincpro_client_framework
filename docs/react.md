# What a screen holds, in React

The hooks over a collection, a record, a question and a use case. They draw nothing, so a screen of the web and one
of a phone use the same ones. They are an entry apart, `@sincpro/client-framework/react`: who does not use React
installs none. Every hook is in `/screens`, also the ones a design system builds its own with.

## The problem: the state of a screen, written on each platform

`useRecord` was the web's and the phone had another. The web's knew what to do when somebody stores first; the
phone's knew how to wait for a photo. One product, two behaviours.

## The engineering concept

- **[Thinking in React](https://react.dev/learn/thinking-in-react)**: the state goes down to what draws it, and
  gestures go up to who holds it.
- **[An external store](https://react.dev/reference/react/useSyncExternalStore)**: the state lives in a session
  with no React, and a hook only follows it.

## How the industry solves it, and the alternatives

| Approach                           | How                          | Trade-off                                                                                        |
| ---------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------ |
| One store of the whole application | Redux: actions, reducers     | Everything in one place; a screen with ten records writes ten times as much                      |
| A query library and a form library | Each its own part            | Mature; joining them is the application's, on each screen                                        |
| Sincpro: a hook per thing held     | `useCollection`, `useRecord` | Each is complete by itself, over data of any kind; they follow our idea of what one and many are |

## How Sincpro does it, and why

- **The logic is not in the hook.** `CollectionSession` and `RecordSession` are tested with no React and serve what
  is not a screen; the hook opens one, follows it and closes it.
- **A hook takes what there is.** Rows in hand, an object in hand, or a definition that says who answers: the same
  hook, and nothing of a server is asked of who has none. They work with no `GlobalContext` around them.
- **One context, once.** `GlobalContext` says who answers the operations of a contract, the language, how the business
  writes and who is who. It is asked for by who uses one of those.
- **A screen asks by itself only what reads.** `useServiceQuery` with a write does not compile; a write is a
  gesture, `useServiceCommand`.

## Executable example

Many sales and one of them, drawn by hand over rows the screen has. No server, no name, nothing around them, and
every field named here is one of a sale: `edit.set("regoin", …)` does not compile.

```tsx runnable
import assert from "node:assert/strict";

import { defineMeta, field, type RecordOf } from "@sincpro/client-framework";
import { useCollection, useRecord } from "@sincpro/client-framework/react";
import { renderToString } from "react-dom/server";

const saleMeta = defineMeta({
  identity: "id",
  search: ["region"],
  fields: {
    id: field.text({ readonly: true }),
    region: field.text({ label: "Region" }),
    amount: field.number({ label: "Amount" }),
  },
});
type Sale = RecordOf<typeof saleMeta>;
const SALES: readonly Sale[] = [
  { id: "s-1", region: "Oruro", amount: 10 },
  { id: "s-2", region: "La Paz", amount: 30 },
  { id: "s-3", region: "Oruro", amount: 20 },
];

/** Many: the rows on screen, and what a person does with them. */
function Sales() {
  const sales = useCollection(SALES, { meta: saleMeta, order: "-amount", pageSize: 2 });
  return (
    <section>
      <input value={sales.text} onChange={(event) => sales.search(event.target.value)} />
      <button onClick={() => sales.filter(["amount", ">", 15])}>Over 15</button>
      <button onClick={() => sales.orderBy(["region", "-amount"])}>By region</button>
      {sales.rows.map(({ id, region, amount }) => (
        <p key={id}>{`${region} ${amount}`}</p>
      ))}
      <button disabled={!sales.page.hasNext} onClick={sales.next}>
        Next
      </button>
    </section>
  );
}

/** One: what was typed over it, and how it is stored. */
function SaleForm({ sale, store }: { sale: Sale; store: (sale: Partial<Sale>) => void }) {
  const { edit } = useRecord(sale, { meta: saleMeta, save: ({ values }) => store(values) });
  return (
    <section>
      <input
        value={edit.values.region ?? ""}
        onChange={(event) => edit.set("region", event.target.value)}
      />
      <button disabled={!edit.dirty || edit.isSaving} onClick={() => void edit.save()}>
        Save
      </button>
    </section>
  );
}

assert.match(renderToString(<Sales />), /La Paz 30.*Oruro 20.*Next/s);
const form = renderToString(<SaleForm sale={SALES[0]!} store={() => undefined} />);
assert.match(form, /value="Oruro".*disabled/s);
```

The same two are handed a [collection](records/collections.md) and a [record](records/records.md) that say who answers,
and nothing else of the screen changes. What is neither many nor one — a figure, a charge — is a use case, asked and
run:

```tsx runnable
import { apiOf, operation, type OperationTransport } from "@sincpro/client-framework";
import {
  GlobalContext,
  useServiceCommand,
  useServiceQuery,
} from "@sincpro/client-framework/react";

const server: OperationTransport = { call: async () => ({ pending: 60 }) as never };
const about = { entities: ["Due"], targets: { Due: "due_id" } };
const paymentsClient = apiOf(
  {
    read: operation<{ due_id: string }, { pending: number }>({
      ...about,
      identity: "payments.QueryDue",
      role: "get",
      query: true,
    }),
    charge: operation<{ due_id: string }, { paid: boolean }>({
      ...about,
      identity: "payments.CommandChargeDue",
      role: "command",
      query: false,
    }),
  },
  server,
);

function Due({ id }: { id: string }) {
  const due = useServiceQuery(paymentsClient.read, { due_id: id });
  const charge = useServiceCommand(paymentsClient.charge);
  return (
    <button disabled={charge.isRunning} onClick={() => void charge.run({ due_id: id })}>
      {due.answer === undefined ? "Reading…" : `Charge ${due.answer.pending}`}
    </button>
  );
}

const html = renderToString(
  <GlobalContext operations={server} language="en">
    <Due id="due-1" />
  </GlobalContext>,
);
assert.match(html, /Reading…/);
```

## The same words in every one

Whatever it holds, it is one of three things, and each of them is said with the same words:

| What it is                             | It says                                                           | It does               | Which                                                                                                                                        |
| -------------------------------------- | ----------------------------------------------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **A reading**: what is on screen       | `status`: `idle`, `loading`, `ready` or `failed`, and its `error` | `reload()`            | `useCollection`, `useGroups`, `usePivot`, `useStages`, `useLookup`, `useRecord`, `useHistory`, `useConversation`, `useServiceQuery`          |
| **A run**: what somebody asked for     | `isRunning`, its `answer` and its `error`                         | `run()`, `reset()`    | `useServiceCommand`, `record.commands`, `collection.commands`, `useRecordCommand`, `useCollectionCommand`, `useBatchCommand`, `useBatchEdit` |
| **An edit**: what somebody is changing | `isSaving`, and why it was refused                                | `save()`, `discard()` | `record.edit`, `useAggregates`                                                                                                               |

- **`error` is `null` when nothing failed**, in all of them, and `answer` is `undefined` while there is none.
- **What is on screen stays while it is read again.** `loading` is the first reading of something: `reload()` blinks nothing.
- **`idle` is that nobody asked it yet**: a question that waits for its month, the history of a record not stored yet. Of a
  record that does not exist, `useRecord(invoice, null)`, it is known: it is `absent`.
- **An answer stays until the next one.** `isRunning` says that another is on its way, and `reset()` lets go of it and of its
  error. The one of a batch is what became of each record: while it runs there is none, and its `progress` says how far it is.
- **`retry()` is sending again what failed**: the ones of a batch, a file, a message. Reading again is `reload()`.
- **`reload()` never drops what was typed.** When somebody stored first, taking their version and letting go of one's own is
  `record.edit.takeTheirs()`, and only a person asks for it.

## Reference

| Hook                                                             | What it holds                                                                                |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `GlobalContext`, `useGlobalContext`                              | Who answers, the language, the models, how the business writes                               |
| `useServiceQuery`, `useServiceCommand`                           | A use case's answer, and one that is run on a gesture                                        |
| `useRecord`                                                      | [One record](records/records.md): its draft, its conflict, its save                          |
| `useAggregates`, `useAggregate`                                  | [Several](records/aggregates.md), with one save for all                                      |
| `useStored`                                                      | Stores [one](records/records.md), and tells what it became once it is read back (`/screens`) |
| `fieldsOfRecord`, `readField`                                    | What [each of its fields](records/fields.md) says now, for whoever draws it                  |
| `useCollection`, `useGroups`, `usePivot`, `useTree`, `useStages` | [Many](records/collections.md): pages, groups, a pivot, levels                               |
| `useSelection`, `useCount`, `useCounts`                          | Which were chosen, and how many answer a question                                            |
| `useReorder`                                                     | Rows put in order by hand: the move, and why it was refused                                  |
| `useRecordCommand`, `useCollectionCommand`                       | A command of one, or of the chosen, that are not what is on screen                           |
| `useHistory`, `useRelated`, `useLookup`, `useNameOf`             | What hangs from a record                                                                     |
| `useUpload`, `useUploads`                                        | A file on its way: its progress, its refusal, sending it again                               |
| `useConversation`, `useEntityConversation`, `useInteraction`     | What is said about a record, and a process in steps                                          |
| `useBatchCommand`, `useBatchEdit`                                | The same on many records, one by one                                                         |
| `AdditionsProvider`, `useAdded`                                  | What [other modules](records/composition.md) add to a place (`/screens`)                     |
| `HydrationBoundary`                                              | What the server read before drawing                                                          |

## What it does not do

It holds no component: a field, a table and a window are the web's framework's and the phone's.
