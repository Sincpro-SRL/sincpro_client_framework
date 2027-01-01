# Entities of your own

An entity is not always the backend's. A till keeps its tickets in the phone's database, a screen joins what
two services answer, a prototype has no server yet. `ownEntity` declares one with no contract, and
`answeredByStore` says who keeps its records: from there on it is an entity like any other — the same list, the
same form, the same conflict, the same action.

## The problem: the ticket no server knows

The till's ticket lives in the phone until it is paid: sincpro_framework never hears of it. The dues beside it
come from the backend, with their list, their form and their picker. The ticket had to write all three again,
because the ones that were there asked a server.

A month later the same till reads a price list of another company's API. Its records are shaped their way, and
the third list is written.

## The engineering concept

- **Repository** ([Fowler](https://martinfowler.com/eaaCatalog/repository.html)): whoever uses the records asks
  for them by what they are like, and never by where they are.
- **Specification** ([Evans and Fowler](https://martinfowler.com/apsupp/spec.pdf)): the question is a value — a
  criteria —, so a table, an API and an array answer the same one.
- **Ports and adapters**: what is asked is one port (`RecordStore`), and each place that keeps records is an
  adapter of it.

## How the industry solves it, and the alternatives

| Approach                           | How                                             | Trade-off                                                                     |
| ---------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------- |
| Two sets of screens                | One over the server, one over the local base    | Each is simple; they drift, and the person learns two                         |
| A local replica of everything      | The client reads only its own base, and syncs   | Fast and offline; a conflict policy for what nobody edits offline             |
| A fake server in front of the base | The local data answered as REST                 | Nothing above changes; routes and status codes for what never travels         |
| Sincpro: an entity over a store    | The same operations, answered by who keeps them | One contract to implement: read a criteria, and save one if it may be written |

## How Sincpro does it, and why

- **An entity is an index over operations, whoever answers them.** A generated one's are the contract's; these are
  made from its model, in the application's words: `register.SearchTicket`, `register.EditTicket`.
- **What is read is criteria's `Source`.** `read(criteria)` answers a page: a SQLite repository, another API and an
  array in memory are one already. What is stored is `save` and `delete`, and a store without them is only read.
- **It goes through the area's use cases.** Each operation is a Feature of the bounded context, with its trace and
  its interceptors, and a rule of one's own is a Feature registered for that operation.
- **A new one takes its key here**, in the field its model is keyed by, called `uuid` or anything else: there is no
  server to give it one. One whose key somebody else gives — a number, a code it is opened by beside its identity —
  is made by a Command of yours that answers it, as an invoice's whose number is the server's:
  `commands: { create: createInstallment }`. Without it, no list offers «New».
- **A conflict is a conflict, whoever says it.** A store that finds another version throws `RecordMovedOn`, and the
  form opens what it opens for a server's 409.

```mermaid
flowchart LR
    L["A list, a form, a picker, an action"] --> E["Entity"]
    E --> B["Its bounded context"]
    B -- "AnsweredByServer" --> S["The backend"]
    B -- "answeredByStore" --> R["RecordStore"]
    R -.-> Q["SQLite, in the phone"]
    R -.-> A["Another API"]
    R -.-> M["memoryStore"]
```

## Executable example

The till's tickets, kept in memory. On a phone, the store is its table and nothing else changes:

```ts runnable
import assert from "node:assert/strict";

import {
  answeredByStore,
  BoundedContext,
  boundedContextOperations,
  defineMeta,
  Feature,
  field,
  memoryStore,
  ownEntity,
  readPage,
  type RemoteCommand,
} from "@sincpro/client-framework";

type Ticket = { uuid: string; number: string; total: string; version: number };
const ticketMeta = defineMeta({
  aggregate: "Ticket",
  identity: "uuid",
  display: "number",
  fields: {
    uuid: field.text({ readonly: true }),
    number: field.text({ label: "Number" }),
    total: field.number({ label: "Total", exact: true }),
    version: field.integer({ readonly: true }),
  },
});

// domain/ — no contract brings it
const tickets = ownEntity<Ticket>("register:ticket", { meta: ticketMeta });

// infrastructure/ — who keeps them
const store = memoryStore<Ticket>(ticketMeta, [
  { uuid: "t-1", number: "A-1", total: "60.00", version: 1 },
  { uuid: "t-2", number: "A-2", total: "15.00", version: 1 },
]);
const registerBoundedContext = new BoundedContext("register").extend(
  answeredByStore(tickets, store),
);

// What a screen has: useListing(tickets), useRecord(tickets, "t-1")
const operations = boundedContextOperations(registerBoundedContext);
const page = await readPage(operations, tickets, {
  selection: { field: "total", operator: ">", value: 20 },
});
assert.deepEqual(
  page.rows.map((one) => one.number),
  ["A-1"],
);

// A rule of the area: a use case of its operation, whoever keeps the records
class TotalIsNegative extends Error {
  static readonly failureKind = "domain";
}
type Edit = { uuid: string; values: Partial<Ticket> };
registerBoundedContext.feature(
  tickets.operations.edit!,
  class StoreTicket extends Feature<RemoteCommand<Edit>, unknown> {
    async execute({ uuid, values }: RemoteCommand<Edit>) {
      if (Number(values.total ?? 0) < 0) throw new TotalIsNegative("A ticket owes nothing");
      return { record: await store.save!({ key: uuid, values }) };
    }
  },
  { name: "StoreTicket" },
);
await assert.rejects(
  operations.call(tickets.operations.edit!, { uuid: "t-1", values: { total: "-1" } }),
  TotalIsNegative,
);
```

## Reference

### `ownEntity(key, options)`

| Option                 | What it says                                                                                                    |
| ---------------------- | --------------------------------------------------------------------------------------------------------------- |
| `meta`                 | Its model (`defineMeta`): fields, words, `identity` — its key, whatever it is called —, `version`               |
| `readOnly`             | Its records are only read: no form stores one, and no list offers «New»                                         |
| `commands`             | What else is done to one: each an `operation(…)`, answered by a Feature of the application                      |
| `model`                | Its name for the operations that name it; `meta.aggregate` without it                                           |
| `summary`, `aggregate` | As [`entity`](../codegen/generated-code.md)'s: which fields are its state, its picture; how a relation calls it |

### `RecordStore`

| Method                           | What it does                                                                                          | Without it                           |
| -------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `read(criteria, signal)`         | The page a criteria asks for: criteria's `Source`                                                     | —                                    |
| `group(criteria, signal)`        | The groups it asks for                                                                                | Grouping it is an error that says so |
| `save({ key, values, version })` | Stores what changed, or a new one, and answers the record; another version there is a `RecordMovedOn` | The entity is declared `readOnly`    |
| `delete(key)`                    | Takes one away                                                                                        | It is not offered                    |

Each key reaches it as its records hold it: the ones opened by a number are a `RecordStore<Installment, number>`.

`answeredByStore(entity, store)` is a bounded context's extension, and each operation it answers is taken over by a
Feature registered for it. Several entities are several extensions, and the ones of a contract stay beside them
(`AnsweredByServer.of(operations)`). `memoryStore(meta, rows)` keeps them in memory: what an application has in hand,
and what a test gives in place of a table.

## What it does not do

- **It keeps no drafts.** What is typed and not saved lives in the form; a draft that survives is the backend's
  `Edit`.
- **It synchronises nothing.** A store that is a replica has its own rules for that, in its platform's repository.
- **It is not a second way to reach the backend.** What the contract publishes is generated.
