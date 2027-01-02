# Queries that are kept

A question asked once is one answer for every screen that asks it. It is kept until somebody writes what
it read, on this device or anywhere, and then it is asked again.

## The problem: a screen that shows yesterday's answer

A cashier charges a due from its record. The list behind still says «pending», and the total in the panel
did not move. Each screen added a `reload()` after the actions it knew about, and missed the ones it did
not. Two panels that open the same record send two requests.

## The engineering concept

- **Cache invalidation by entity**: an answer is tagged by the entities it read, and a write names the
  ones it touched.
- **[Commands apart from queries](https://martinfowler.com/bliki/CommandQuerySeparation.html)**: only what
  reads may be asked again without asking anyone.
- **Notify, then read again**: who hears of a change is not sent the rows, but asks its own question, with
  its own rights.

## How the industry solves it, and the alternatives

| Approach                                      | How                                          | Trade-off                                                       |
| --------------------------------------------- | -------------------------------------------- | --------------------------------------------------------------- |
| `reload()` after each action                  | The screen that acted asks again             | Explicit; every other screen is stale                           |
| TanStack Query, SWR                           | `invalidateQueries(key)` after each mutation | A mature cache; the application names every key a write touches |
| Rows pushed by the server                     | Each change is streamed                      | Immediate; permissions, filters and order again on each client  |
| Sincpro: writes announce, questions ask again | The operation says its entities              | No screen names a key; one more request per write               |

## How Sincpro does it, and why

- **The write says what it touched.** Every wire announces it on the process's `changeFeed`, with the entities its
  operation names. Nobody writes a key by hand.
- **What writes cannot be a query.** `queryOf` takes an operation that only reads, or a `Query` of one's own:
  handing it a write does not compile.
- **A write always wins.** One made while an answer travels makes that answer old: it is given to who waited, and
  not kept.
- **Who answers is part of the question.** Two servers of one contract never share an answer.

```mermaid
flowchart LR
  save["A use case that writes"] -->|"entities: [Due]"| feed["changeFeed"]
  notice["The server's change notice"] --> feed
  feed --> cache["cachedOperations<br/>forgets what read Due"]
  feed --> readings["What is on screen<br/>asks its same question"]
```

## Executable example

The second question comes from memory. A write that names the dues makes the next one ask again:

```ts runnable
import assert from "node:assert/strict";

import {
  BoundedContext,
  defineCollection,
  defineMeta,
  field,
  memoryTransport,
  operation,
  Query,
  restOperations,
  servicesWith,
} from "@sincpro/client-framework";
import { readCollection } from "@sincpro/client-framework/collections";
import { cachedOperations, queryKeyOf } from "@sincpro/client-framework/queries";

const dueMeta = defineMeta({
  identity: "id",
  fields: { id: field.text({ label: "Id" }) },
});
const dues = defineCollection({
  meta: dueMeta,
  search: operation({
    identity: "payments.QuerySearchDues",
    role: "search",
    query: true,
    entities: ["Due"],
    targets: {},
    rest: { method: "GET", path: "/dues" },
  }),
});

let requests = 0;
const operations = cachedOperations(
  restOperations(
    memoryTransport(
      { "/dues": { meta: dueMeta, rows: [{ id: "due-1" }] } },
      { observe: () => void (requests += 1) },
    ),
  ),
);
await readCollection(dues, {}, { operations });
await readCollection(dues, {}, { operations });
assert.equal(requests, 1, "the same question: from memory");

operations.changed({
  operation: "payments.CommandChargeDue",
  entities: ["Due"],
  keys: { Due: ["due-1"] },
});
await readCollection(dues, {}, { operations });
assert.equal(requests, 2, "a write named the dues: asked again");

// A question of the application's own: its bounded context, its name and its values
class QueryPending extends Query<number> {
  constructor(readonly member_id: string) {
    super();
  }
}
const { Feature } = servicesWith<object>();
const paymentsBoundedContext = new BoundedContext("payments");
class ReadPending extends Feature<QueryPending, number> {
  async execute() {
    return 60;
  }
}
paymentsBoundedContext.feature(QueryPending, ReadPending);
assert.equal(
  queryKeyOf(paymentsBoundedContext, new QueryPending("m-1")),
  'payments|payments.QueryPending|{"member_id":"m-1"}',
);
```

## Reference

From `@sincpro/client-framework/queries`; the hooks, from `/react`.

| Piece                                     | What it does                                                                  |
| ----------------------------------------- | ----------------------------------------------------------------------------- |
| `queryOf(client.due.read, input)`         | The question as a value: its key, who answers it and which entities it reads  |
| `queryOf(boundedContext, new Query…())`   | The same, of a use case of one's own; `follows` says what it reads            |
| `QueryCache`                              | Answers by key, shared by every screen under one context                      |
| `cachedOperations(operations, options)`   | The same over a whole wire: what reads is kept, what writes forgets           |
| `prefetchQueries([…])`, `getQueryData(…)` | On a server that draws the page: read there, and kept by the one who shows it |
| `readFirstPage`, `readRecordOnServer`     | A collection's first page, and one record, read there                         |

## What it does not do

It keeps nothing across a restart: the server's answer is the truth, and memory is a copy. It does not carry
rows either: a notice says only that something is old.
