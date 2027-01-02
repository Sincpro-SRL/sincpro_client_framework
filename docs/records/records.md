# One datum

A record being read, edited and stored, with nobody drawing it: its values, its draft, what is missing, who changed it
first. What a form shows, and what an object is in a program. Of an object in hand, or of the use cases of an
application.

## The problem: the tenth form forgets the conflict

The first form of an application reads a due, changes its date and stores it. Then come a draft that outlives the
browser, two people on one record, a photo still on its way when «Save» is pressed, and lines with a total the server
computes. Every form that is written again forgets one of them, and what it forgets is somebody's work.

And a form over an object that is already in hand — the settings of a screen, a line of a list — is asked for a
server, a key and an entity it does not have.

## The engineering concept

- **[Presentation Model](https://martinfowler.com/eaaDev/PresentationModel.html)**, or MVVM's view model: the state and
  the gestures of a screen, apart from what draws it.
- **[Optimistic offline lock](https://martinfowler.com/eaaCatalog/optimisticOfflineLock.html)**: a write says which
  version it saw, and one that saw an old one is refused.
- **[Memento](https://refactoring.guru/design-patterns/memento)**: what was typed is kept as a draft, and given back.

## How the industry solves it, and the alternatives

| Approach                                            | How                                   | Trade-off                                                                     |
| --------------------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------- |
| [React Hook Form](https://react-hook-form.com)      | Values, touched fields, validation    | Good at typing; the version, the draft and the conflict are the application's |
| [React-admin](https://marmelab.com/react-admin)     | `useEditController` over a resource   | The whole edit; only of a resource of its data provider                       |
| Active Record on the client                         | The record saves itself               | Short; what a screen is doing and what a record is become one thing           |
| Odoo's `Record`                                     | Bound to a model and its view         | Complete; also alone, over fields and values, with a component of its own     |
| Sincpro: `useRecord` over an object or a definition | State and gestures, and nothing drawn | Everything at once from the first day; one object to follow                   |

## How Sincpro does it, and why

- **It is one.** [Many](collections.md) have another life — pages, groups, the ones chosen —; a record is not a
  collection with one row in it.
- **Who answers is written.** `get`, `save`, `create`, `remove`: each is a function that executes a use case, or an
  operation of a contract. One that is not there is not offered: without `save`, every field is read only.
- **What may be done with it is on it.** A `command` is written where the record is defined and is found on the one on
  screen, by its name: `record.commands.settle.run({ method: "cash" })`. Nobody says again which record it is, nor of
  what. It is done to the record as it is when it is pressed, and when it is over the record is read again, once.
- **What was typed is over what was read.** When the record changes elsewhere, the reading is renewed and what the
  person typed stays.
- **A conflict is told, never resolved by itself.** Whoever stores it refuses with `failureKind = "conflict"` (a server,
  with a 409); nothing is overwritten, and the person reads it again.
- **«Save» waits for what is on its way.** A photo that has not arrived is waited for; one that did not arrive stops
  the save.
- **A save pressed twice is one.** It carries the key of its gesture.
- **What others compute is asked** (`preview`) when what was typed reaches it, and not on each letter.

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

A due whose date is changed, through use cases of its own and with no screen:

```ts runnable
import assert from "node:assert/strict";

import {
  BoundedContext,
  Command,
  defineMeta,
  defineRecord,
  explain,
  Feature,
  field,
  Query,
  type RecordEdit,
  type RecordOf,
  TransportError,
} from "@sincpro/client-framework";
import { metaStore } from "@sincpro/client-framework/contracts";
import { RecordSession } from "@sincpro/client-framework/records";
import { retryKeys } from "@sincpro/client-framework/server";

const dueMeta = defineMeta({
  identity: "id",
  fields: {
    id: field.text({ readonly: true }),
    due_date: field.date({ label: "Due date" }),
  },
});
type Due = RecordOf<typeof dueMeta>;

class GetDue extends Query<Due> {
  constructor(readonly id: string) {
    super();
  }
}
class EditDue extends Command<Due> {
  constructor(readonly edit: RecordEdit<Due>) {
    super();
  }
}
let stored: Due = { id: "due-1", due_date: "2026-12-31" };
const payments = new BoundedContext("payments");
payments.feature(
  GetDue,
  class DueRead extends Feature<GetDue, Due> {
    async execute() {
      return stored;
    }
  },
);
payments.feature(
  EditDue,
  class DueEdited extends Feature<EditDue, Due> {
    async execute({ edit }: EditDue) {
      stored = { ...stored, ...edit.values };
      return stored;
    }
  },
);

// One due: who reads it, who stores it, and what else may be done with it
const due = defineRecord({
  meta: dueMeta,
  get: (id, call) => payments.execute(new GetDue(id), call),
  save: (edit, call) => payments.execute(new EditDue(edit), call),
  commands: {
    postpone: ({ id }, { until }: { until: string }, call) =>
      payments.execute(
        new EditDue({
          id,
          original: stored,
          form: stored,
          values: { due_date: until },
          changed: ["due_date"],
          draft: null,
        }),
        call,
      ),
  },
});

// What `useRecord(due, "due-1")` follows
const session = new RecordSession<Due>({
  source: { definition: due, operations: undefined, metas: metaStore() },
  given: "due-1",
  start: undefined,
  retries: retryKeys(),
});
session.read();
await new Promise((done) => setTimeout(done, 5));
assert.equal(session.snapshot().reading.status, "ready");

session.set("due_date", "2027-01-31");
assert.deepEqual(session.snapshot().changed, { due_date: "2027-01-31" });
assert.equal(await session.save(), true);
assert.equal(stored.due_date, "2027-01-31");

// What is done with it is on it: read again once it is over
await session.commands.named("postpone").run({ until: "2027-02-28" });
session.read();
await new Promise((done) => setTimeout(done, 5));
assert.equal(session.snapshot().values["due_date"], "2027-02-28");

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

On a screen ([the hooks](../react.md)):

```tsx
const record = useRecord(due, "due-1"); // one that exists
const blank = useRecord(due, { new: { due_date: today } }); // a new one, and what it starts with
const none = useRecord(due, order.due_id); // `null`: there is none
const line = useRecord(expense, { meta: expenseMeta, save: (edit) => change(edit.values) }); // in hand

record.edit.set("due_date", "2027-01-31");
await record.edit.save();

const { postpone } = record.commands; // what it takes and what it answers are the command's
await postpone.run({ until: "2027-02-28" }); // `undefined` when it was refused: why, in `postpone.error`
postpone.isRunning; // its own: the others are not turned off
await record.remove?.rehearse(); // what would go, said first; it is there while it can be done
```

A command that takes something does not compile without it, and `rehearse` asks what it would do with nothing done:
in the words of whoever does it, when it is an operation that says so (`dryRunnable`).

`due` is written outside of the component, [once](collections.md); an object in hand may be written where it is drawn.

## What is answered

| Slot                           | It is given                                                  | It answers                                                   |
| ------------------------------ | ------------------------------------------------------------ | ------------------------------------------------------------ |
| `get`                          | The key                                                      | The record; `null` when there is none                        |
| `save`                         | The edit: `values`, `changed`, and the `original` it saw     | The record it left, when you have it                         |
| `create`                       | The values                                                   | It, or `{ id }`: the screen goes on in it                    |
| `preview`                      | What is on the form, and what changed                        | The values it computes, what becomes required, what it warns |
| `remove`, `archive`, `restore` | The record                                                   | Nothing                                                      |
| `history`                      | The key, and a criteria                                      | Its events                                                   |
| `drafts`                       | `read`, `save`, `discard`; `true` with the contract's `Edit` | The draft                                                    |
| `commands`                     | The record, what a person was asked                          | What it does: `record.commands.settle.run({ method })`       |

Each also takes `call`, last: handed to `execute` as it is. What a record is, its `meta` says; with none, it comes of
what `get` answers, and a command says what it takes: `close: (one: Visit, { reason }: { reason: string }) => …`.

<a id="what-a-person-is-told"></a>

## What a person is told

`explain(error)` answers a heading, a sentence and whether trying again makes sense, in the installed
language, whatever the wire; `refusalOf(error)`, the same in one line, where there is no place for a heading. A
program's message is never shown. An error of the application's own that is already written for a person extends
`WordedError`, and with a `failureKind` of something that passes (`unavailable`) it is offered again:

```ts
class CashIsClosed extends WordedError {
  readonly heading = "The cash register is closed";
}
throw new CashIsClosed("Open it before collecting.");
```

## Reference

From `@sincpro/client-framework/records`; the hooks, from `/react`.

| Piece                                         | What it is                                                                          |
| --------------------------------------------- | ----------------------------------------------------------------------------------- |
| `defineRecord`                                | Who reads it, who stores it, and what else may be done with it                      |
| `useRecord`                                   | It on a screen: `edit.set`, `edit.save`, `edit.discard`, `edit.keep`, `reload`      |
| `record.commands`                             | What may be done with it, each by its name: `run`, `rehearse`, `isRunning`, `error` |
| `record.remove`, `archive`, `restore`         | The same for what takes it away or brings it back, while it can be done             |
| `useRecordCommand`                            | A command of a record that is not on screen: a row's, one known by its key          |
| `RecordSession`                               | What the hook follows, without React: its fields are the record's too               |
| `readRecord`, `saveRecord`, `runOnRecord`     | Asked and written with nobody drawing                                               |
| `formOf`, `summaryOf`                         | What a form shows when nobody says, and what a record says of itself                |
| `fieldStateOf`, `missingOf`, `needsToReach`   | What is required, hidden or read only now, and what keeps it from its next stage    |
| `editableLines`, `linesAnswered`, `blankLine` | The lines a record holds                                                            |
| `stagesOf`, `stagesAhead`                     | The way a record goes, and what the next stage asks for                             |
| `historyOf`                                   | What happened to it, field by field                                                 |
| `explain`, `refusalOf`                        | What a person is told of a failure: under a heading, or in one line                 |
| `errorAt`, `adviceAt`                         | What was said of a field                                                            |
| `sendFile`, `uploadRefusalOf`, `FileNotSent`  | A file on its way, and why it was not taken (`/files`)                              |
| `entityConversationSource`, `chatsSource`     | What is said about a record, and a person's conversations (`/conversations`)        |

## What it does not do

It decides no rule: what a due allows is the use case's, and a refusal is shown where it points. It keeps nothing on the
device by itself: a draft is stored by whoever `drafts` says.
