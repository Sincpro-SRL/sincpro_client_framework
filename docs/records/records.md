# One record

A record being read, edited and stored, with nobody drawing it: its values, its draft, what is missing, who
changed it first. `RecordSession` holds all of it, and a screen, a phone or a test only follow it.

## The problem: the tenth form forgets the conflict

The first form of an application reads a due, changes its date and stores it. Then come a draft that
outlives the browser, two people on one record, a photo still on its way when «Save» is pressed, and lines
with a total the server computes. Every form that is written again forgets one of them, and what it forgets is
somebody's work.

## The engineering concept

- **[Presentation Model](https://martinfowler.com/eaaDev/PresentationModel.html)**, or MVVM's view model: the
  state and the gestures of a screen, apart from what draws it.
- **[Optimistic offline lock](https://martinfowler.com/eaaCatalog/optimisticOfflineLock.html)**: a write says
  which version it saw, and one that saw an old one is refused.
- **[Memento](https://refactoring.guru/design-patterns/memento)**: what was typed is kept as a draft, and
  given back.

## How the industry solves it, and the alternatives

| Approach                      | How                                   | Trade-off                                                                     |
| ----------------------------- | ------------------------------------- | ----------------------------------------------------------------------------- |
| A form library                | Values, touched fields, validation    | Good at typing; the version, the draft and the conflict are the application's |
| Active Record on the client   | The record saves itself               | Short; what a screen is doing and what a record is become one thing           |
| An ERP's own form             | Everything, bound to its view         | Complete; it is drawn its way or not at all                                   |
| Sincpro: a session per record | State and gestures, and nothing drawn | Everything at once from the first day; one object to follow                   |

## How Sincpro does it, and why

- **What was typed is over what was read.** When the record changes elsewhere, the reading is renewed and
  what the person typed stays.
- **A conflict is told, never resolved by itself.** Nothing is overwritten: the person reads it again.
- **«Save» waits for what is on its way.** A photo that has not arrived is waited for; one that did not
  arrive stops the save.
- **A save pressed twice is one.** It carries the key of its gesture.
- **What the server computes is asked**, when what was typed reaches it, and not on each letter.

```mermaid
stateDiagram-v2
    [*] --> loading
    loading --> ready
    ready --> dirty: a value is typed
    dirty --> saving: save
    saving --> ready: stored
    saving --> conflict: somebody stored first
    saving --> dirty: refused, each field says why
    conflict --> ready: read again
    dirty --> ready: discarded
```

## Executable example

A due whose date is changed, and stored, with no screen:

```ts runnable
import assert from "node:assert/strict";

import {
  defineMeta,
  entity,
  records,
  field,
  metaStore,
  operation,
  type OperationTransport,
  retryKeys,
  TransportError,
} from "@sincpro/client-framework";
import { explain, RecordSession } from "@sincpro/client-framework/records";

type Due = { id: string; due_date: string };
const about = { entities: ["Due"], targets: { Due: "id" } };
const dueEntity = entity<Due>("payments:due", { model: "Due" });
const dues = records(dueEntity, {
  search: operation<{ criteria?: unknown }, { items: Due[] }>({
    ...about,
    targets: {},
    identity: "payments.QuerySearchDues",
    role: "search",
    query: true,
  }),
  get: operation<{ id: string }, { due: Due }>({
    ...about,
    identity: "payments.QueryDue",
    role: "get",
    query: true,
  }),
  edit: operation<{ id: string; values: Partial<Due> }, { due: Due }>({
    ...about,
    identity: "payments.CommandEditDue",
    role: "edit",
    query: false,
  }),
});

let stored: Due = { id: "due-1", due_date: "2026-12-31" };
const operations = {
  call: async ({ role }: { role: string }, input: { values?: Partial<Due> }) => {
    if (role === "edit") stored = { ...stored, ...input.values };
    return { due: stored };
  },
} as unknown as OperationTransport;
const metas = metaStore();
metas.set(
  dues.key,
  defineMeta({
    aggregate: "Due",
    identity: "id",
    fields: { id: field.text({ readonly: true }), due_date: field.date() },
  }),
);

const source = { entity: dues, operations, metas };
const session = new RecordSession({
  source,
  given: "due-1",
  start: undefined,
  retries: retryKeys(),
});
session.read(source);
await new Promise((done) => setTimeout(done));
assert.equal(session.snapshot().reading.status, "ready");

session.set("due_date", "2027-01-31");
assert.equal(session.snapshot().values["due_date"], "2027-01-31");
assert.equal(await session.save(), true);
assert.equal(stored.due_date, "2027-01-31");

// What a person is told of a refusal
const refused = new TransportError("/dues/due-1", 409, {
  kind: "conflict",
  next_step: "refresh_and_retry",
  title: "Conflict",
  status: 409,
  reason: "STALE",
} as never);
assert.equal(explain(refused).heading, "Someone changed it first");
```

<a id="what-a-person-is-told"></a>

## What a person is told

`explain(error)` answers a heading, a sentence and whether trying again makes sense, in the installed
language, whatever the wire. A program's message is never shown. An error of the application's own that is
already written for a person extends `WordedError`:

```ts
class CashIsClosed extends WordedError {
  readonly heading = "The cash register is closed";
}
throw new CashIsClosed("Open it before collecting.");
```

## Reference

| Piece                                         | What it is                                                                           |
| --------------------------------------------- | ------------------------------------------------------------------------------------ |
| `RecordSession`                               | `read`, `set`, `save`, `saveAndNew`, `keep` (its draft), `discard`, `hold`, `reload` |
| `session.snapshot()`, `session.subscribe(…)`  | What there is now, the same object until it changes, and hearing that it did         |
| `formOf`, `summaryOf`                         | What a form shows when nobody says, and what a record says of itself                 |
| `fieldStateOf`, `missingOf`, `needsToReach`   | What is required, hidden or read only now, and what keeps it from its next stage     |
| `editableLines`, `linesAnswered`, `blankLine` | The lines a record holds                                                             |
| `stagesOf`, `stagesAhead`                     | The way a record goes, and what the next stage asks for                              |
| `historyOf`                                   | What happened to it, field by field                                                  |
| `explain`, `errorAt`, `adviceAt`              | What was refused, and where                                                          |
| `sendFile`, `uploadRefusalOf`, `FileNotSent`  | A file on its way, and why it was not taken                                          |
| `entityConversationSource`, `chatsSource`     | What is said about a record, and a person's conversations                            |

With React it is `useRecord` ([hooks](../react.md)).

## What it does not do

It stores nothing on the device: a draft is the server's. A phone that edits with no network has its own
local database ([where a new piece goes](../architecture.md#where-a-new-piece-goes)).
