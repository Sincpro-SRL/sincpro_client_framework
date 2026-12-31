# Records of your own

A list, a form and a picker ask for records. When a contract describes them, the generated entity is
enough. When they live anywhere else — a bank's API, a file, a table on the device —, the
application writes one class with what it can do (`RecordService`), and `entityFromService` makes it an
entity like any other. Each thing a screen asks is a use case of a bounded context.

## The problem: a list needs a contract

A shop shows the movements of its bank account beside its own invoices. The bank has an API of its
own and no contract of ours, so the list the framework draws has nothing to stand on: the team
writes operations by hand, a transport that pretends to be a server and the shape of its answers.
The phone, where the same movements are read from SQLite, does it again with another interface.

## The engineering concept

- **Repository** ([Fowler](https://martinfowler.com/eaaCatalog/repository.html)): records are asked
  for as a collection, whatever keeps them.
- **Interface segregation** ([Martin](https://en.wikipedia.org/wiki/Interface_segregation_principle)):
  a list needs only to search, a form that creates only to write; nobody implements what no
  screen of theirs asks.
- **Adapter** ([GoF](https://refactoring.guru/design-patterns/adapter)): the class is written in the
  application's words, and one function gives it the shape screens take.

## How the industry solves it, and the alternatives

| Approach                                         | How                                                  | Trade-off                                                                   |
| ------------------------------------------------ | ---------------------------------------------------- | --------------------------------------------------------------------------- |
| A table component fed with rows                  | Fetch, then `<Table rows />`                         | Direct; search, pages, groups and editing are written again for each screen |
| Data providers (React Admin, Refine)             | One provider with `getList`, `getOne`, `update`…     | Ready screens over any API; one global provider, resources by name          |
| A backend for the frontend                       | A service of ours in front of the other              | One contract; a service to run for what the client could ask by itself      |
| Sincpro: `RecordService` and `entityFromService` | A class per kind of record, each capability optional | The model is written by hand, since no contract says it                     |

## How Sincpro does it, and why

- **A class of the application, in its words.** `search`, `group`, `read`, `write`, `remove`: each
  optional. What it does not do no screen offers — without `write` a record is read only.
- **What it does is in its type.** `movements.operations.edit` is there only when the class reads and
  writes, so a form that asks for an entity with `edit` does not compile over one that only reads.
- **The records are handed over as they are.** Never copied nor written as JSON: an object with
  methods and private fields keeps them.
- **A new one may have no key.** `write(undefined, draft)` stores it, and its answer says the key it
  was given; it may be a number.
- **Always through the service layer.** Each capability is registered in the bounded context it is
  given (`bank/SearchMovement`), with its interceptors and its trace, `byDefault`: a Feature of one's
  own for one of them takes its place.
- **Told once.** A write is announced when it was stored, and every reading of it on screen reads
  again.

```mermaid
flowchart LR
    List["a list, a form, a picker"] --> Door["boundedContextOperations"]
    Door --> Context["bankBoundedContext<br/>SearchMovement · ReadMovement · EditMovement"]
    Context --> Service["BankMovements<br/>search · read · write"]
    Service --> Bank["the bank's API · SQLite · a file"]
```

## Executable example

```ts runnable
import assert from "node:assert/strict";

import {
  BoundedContext,
  boundedContextOperations,
  defineMeta,
  entityFromService,
  field,
  readPage,
  readRecord,
  type RecordService,
} from "@sincpro/client-framework";
import { type Criteria, criteria, fromRows } from "@sincpro/criteria";

class Movement {
  constructor(
    readonly id: number,
    readonly account: string,
    readonly amount: number,
  ) {}
  get isCredit() {
    return this.amount > 0;
  }
}

/** What the application knows how to do with them: here in memory. */
class BankMovements implements RecordService<Movement, number> {
  private rows = [new Movement(1, "savings", 100), new Movement(2, "current", -40)];
  async search(asked: Criteria<Movement>) {
    return fromRows(this.rows, { identity: "id" }).read(asked);
  }
  read(id: number) {
    return this.rows.find((one) => one.id === id);
  }
}

const bankBoundedContext = new BoundedContext("bank");
const movements = entityFromService("bank:movement", new BankMovements(), {
  boundedContext: bankBoundedContext,
  meta: defineMeta({
    aggregate: "Movement",
    identity: "id",
    fields: {
      id: field.integer({ label: "Number", readonly: true }),
      account: field.text({ label: "Account" }),
      amount: field.number({ label: "Amount" }),
    },
  }),
});

// what a list and a record on screen ask
const operations = boundedContextOperations(bankBoundedContext);
const page = await readPage(operations, movements, criteria().order("-amount").limit(1));
assert.equal(page.rows[0]?.account, "savings");

const { record } = await readRecord(operations, movements, "2");
assert.equal(record.isCredit, false); // the very object the service gave
assert.equal(movements.operations.edit, undefined); // it does not write: nothing offers to
```

## Reference

| Capability                       | What needs it                                   | Without it                                 |
| -------------------------------- | ----------------------------------------------- | ------------------------------------------ |
| `search(criteria, signal)`       | a list, a picker, a search                      | asking for a page is an error that says it |
| `group(criteria, signal)`        | a list that groups                              | no field is offered to group by            |
| `read(key, signal)`              | a record on screen                              | the entity has no `get`: nothing opens it  |
| `write(original, draft, signal)` | a form; `original` is `undefined` for a new one | read only                                  |
| `remove(key, signal)`            | «Delete»                                        | not offered                                |

- `entityFromService(key, service, { boundedContext, meta })` answers the entity. Give the
  provider the operations of that bounded context beside the others':
  `boundedContextOperations(paymentsBoundedContext, bankBoundedContext)`.
- An edit reads what is stored before it writes, so it needs both `read` and `write`; with only
  `write`, a form creates.
- `read` that answers nothing is `RecordNotFound`, a failure of kind `not_found`.
- A collection @sincpro/criteria already reads (`fromRows`, `fromQuery`) is a service's `search` and
  `group` in two lines.
- For something that is not a record — a scale, a printer, a calculator — there is nothing to adapt:
  a Command and its Feature, as [the service layer](../core/service-layer.md) says.

## What it does not do

- It keeps no draft between sessions: only a save writes.
- It has no history, no trash and no export; a Feature registered for an operation of one's own adds
  them when a screen asks.
