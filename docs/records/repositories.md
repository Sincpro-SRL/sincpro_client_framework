# Records of your own

Where the records of an entity come from and where they are left, when they are not in a service with a
contract: a table of the phone, another company's API, rows in memory. It is a class with the methods it can
answer, and every list, form, picker and action works over it.

## The problem: one more «Dues» per source

A shop collects dues. In the office they come from its service. The collector's phone keeps them in a table,
and has no signal for hours. What was paid at the bank is in the bank's API, with the bank's words. Written
for each source, «Dues» is three lists and three forms, and the third one forgets what the first one learned:
the page that repeats a record, the filter that was left out with nothing said, the write over somebody
else's.

## The engineering concept

- **[Repository](https://martinfowler.com/eaaCatalog/repository.html)** (Evans, Fowler): the records as a
  collection in the words of the domain, with whoever stores them behind it.
- **[Ports and adapters](https://alistair.cockburn.us/hexagonal-architecture/)**: a screen asks one interface,
  and each source is an adapter of it.
- **[Interface segregation](https://en.wikipedia.org/wiki/Interface_segregation_principle)**: a source has the
  methods it can answer, and nobody asks it for the rest.
- **[Contract test](https://martinfowler.com/bliki/ContractTest.html)**: what every adapter keeps, checked in
  each one the same way.

## How the industry solves it, and the alternatives

| Approach                                           | How                                                      | Trade-off                                                                            |
| -------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| A data provider (react-admin, Refine)              | One object for the whole application: `getList(name, …)` | Any backend; the entity is a text, its filters have no type, and one answers for all |
| Collections in the client (TanStack DB)            | Each collection with its own source, queried in memory   | Live and fast; the records are in memory, and a question is written its own way      |
| A database in the device (PowerSync, WatermelonDB) | It is the source, and it is synchronized behind          | It works with no signal; one engine and one schema for everything                    |
| A hook per source (`useBankDues`)                  | Each one returns its rows                                | Nothing to learn; what a list knows is written again for each                        |
| Sincpro: a class per entity and source             | `records(dueEntity, new BankDues(bank))`                 | Typed by its entity; optional methods; the same list, form and use cases             |

## How Sincpro does it, and why

- **A class has what it can answer, and nothing else is offered.** With no `save` a form is only read; with no
  `create` a list has no «New»; and a list over records nobody can search does not compile.
- **A use case always stands between a screen and a repository.** Each method is one of a bounded context —
  `payments.SearchDue`, `payments.SaveDue` —: its span is opened, its interceptors run, and a rule has a place
  to be written. A repository holds no rule.
- **What it cannot filter by, it says.** It answers it in `dropped`, or refuses. A source that filters nothing
  brings what it has, and the engine that answers in the backend filters, orders and pages it here (`answer`).
- **Nobody writes over somebody else.** `save` is handed the record as it was read, and a stored one that is
  another by now is a `RecordConflict`: the form opens the same conflict it opens for a server's.
- **What it writes is announced.** Every screen that shows one of those records reads it again.
- **A record is handed as it is.** An instance with its methods reaches the screen that very instance, and a key
  that is a number reaches the repository as a number.

```mermaid
flowchart LR
    screen["A list, a form, a picker, an action"] --> records["dues<br/>records(dueEntity, …)"]
    records --> useCase["payments.SearchDue · payments.SaveDue<br/>its bounded context"]
    useCase --> repository(["RecordRepository"])
    repository --- memory["MemoryRepository"]
    repository --- bank["BankDues"]
    repository --- table["a table of the phone"]
    records -. "over a contract" .-> service["a service of sincpro_framework"]
```

## Executable example

What a due is, whoever has it; and the bank, that lists its movements in its own words and stores nothing:

```ts runnable
import assert from "node:assert/strict";

import {
  AnsweredByRepository,
  BoundedContext,
  defineMeta,
  entity,
  field,
  MemoryRepository,
  type OperationTransport,
  readPage,
  readRecord,
  type RecordChange,
  type RecordRepository,
  records,
  type RemoteCommand,
} from "@sincpro/client-framework";
import { repositoryChecks } from "@sincpro/client-framework/testing";
import type { Criteria } from "@sincpro/criteria";
import { answer } from "@sincpro/criteria/engine";

type Due = { id: string; concept: string; amount: string; version: number };
const dueMeta = defineMeta({
  aggregate: "Due",
  identity: "id",
  display: "concept",
  fields: {
    id: field.text({ readonly: true }),
    concept: field.text({ required: true }),
    amount: field.text(),
    version: field.integer({ readonly: true }),
  },
});
const dueEntity = entity<Due>("payments:due", { model: "Due", meta: dueMeta });

type Movement = { reference: string; detail: string; total: string };
const dueOf = ({ reference, detail, total }: Movement): Due => ({
  id: reference,
  concept: detail,
  amount: total,
  version: 1,
});

class BankDues implements RecordRepository<Due> {
  constructor(private readonly movements: readonly Movement[]) {}

  /** The bank filters nothing: what it brings is filtered, ordered and paged here. */
  async search(criteria: Criteria<Due>) {
    return answer(this.movements.map(dueOf), criteria, dueMeta);
  }
  async get(id: string) {
    const movement = this.movements.find(({ reference }) => reference === id);
    return movement === undefined ? null : dueOf(movement);
  }
}

const movements: Movement[] = [
  { reference: "B-1", detail: "January", total: "60.00" },
  { reference: "B-2", detail: "February", total: "45.00" },
  { reference: "B-3", detail: "March", total: "60.00" },
];
const paidAtTheBank = records(dueEntity, new BankDues(movements));

// No server answers this screen, and none is asked.
const nobody: OperationTransport = {
  call: () => Promise.reject(new Error("a server was asked")),
};
const page = await readPage(nobody, paidAtTheBank, {
  selection: { field: "amount", operator: "=", value: "60.00" },
  order: [{ field: "concept" }],
});
assert.deepEqual(
  page.rows.map(({ concept }) => concept),
  ["January", "March"],
);
assert.equal((await readRecord(nobody, paidAtTheBank, "B-2")).record.concept, "February");
assert.deepEqual(Object.keys(paidAtTheBank.operations).sort(), ["commands", "get", "search"]);
```

On a screen it is the same as any other: `useListing(paidAtTheBank)`, `useRecord(paidAtTheBank, "B-2")`.

What every repository keeps is checked with any test runner. `repositoryChecks` answers checks with a name,
only for the methods it has:

```ts runnable
const checks = await repositoryChecks({
  entity: dueEntity,
  holding: (rows) =>
    new BankDues(
      rows.map(({ id, concept, amount }) => ({
        reference: id,
        detail: concept,
        total: amount,
      })),
    ),
  rows: movements.map(dueOf),
  orderBy: "concept",
});
for (const { check } of checks) await check(); // test(name, check), in a test file
assert.equal(checks.length, 5);
```

A rule is a use case over one of its operations, and the form does not know it:

```ts runnable
class CashIsClosed extends Error {
  static readonly failureKind = "domain";
}
const cash = { isOpen: false };
const paymentsBoundedContext = new BoundedContext<{ cash: typeof cash }>("payments");
paymentsBoundedContext.addDependency("cash", cash);

const inHand = new MemoryRepository(dueEntity, movements.map(dueOf));
const dues = records(dueEntity, inHand, { boundedContext: paymentsBoundedContext });

class SaveDue extends AnsweredByRepository<RecordChange<Due>, Due> {
  declare readonly cash: { isOpen: boolean };

  override async execute(change: RemoteCommand<RecordChange<Due>, Due>): Promise<Due> {
    if (!this.cash.isOpen) throw new CashIsClosed("The cash register is closed");
    return super.execute(change);
  }
}
paymentsBoundedContext.feature(dues.operations.edit, SaveDue);

const original = inHand.rows[0]!;
const change = { id: "B-1", original, form: original, changed: ["amount"], draft: null };
const stored = () => dues.access(nobody).save({ ...change, values: { amount: "50.00" } });

await assert.rejects(stored, /cash register is closed/);
cash.isOpen = true;
await stored();
assert.equal(inHand.rows[0]?.amount, "50.00");
```

## Reference

| Piece                                   | What it is                                                                                                       |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `RecordRepository<T, Key>`              | The interface: `search`, `group`, `get`, `create`, `save`, `delete`, each one optional                           |
| `records(entity, repository, options?)` | The records of the entity over it; `boundedContext`, where its use cases are; `name`, what they are called after |
| `RecordPage<T>`                         | What `search` answers: `rows`, and what else it knows — `cursor`, `count`, `dropped`                             |
| `RecordChange<T, Key>`                  | What `save` is handed: the `key`, the `original` as it was read, the `values` that changed                       |
| `RepositoryCall`                        | What comes with each call: `signal`, and the `idempotencyKey` of its gesture                                     |
| `RecordConflict`, `RecordNotFound`      | Somebody stored it first; nobody is under that key                                                               |
| `AnsweredByRepository`                  | The use case already written, to extend with a rule                                                              |
| `MemoryRepository`                      | One over rows in memory, with every method: a first version, a test, what is already in hand                     |
| `repositoryChecks` (`/testing`)         | What every repository keeps, as checks with a name                                                               |
| `RecordsWith<Role, T>`                  | Records that can do a role: what a piece of your own asks of what it is handed                                   |

Its use cases are named after what they do and the model: `SearchDue`, `GetDue`, `CreateDue`, `SaveDue`,
`DeleteDue`. Two sources of one entity in one bounded context are two use cases, and each has its name:
`records(dueEntity, new BankDues(bank), { boundedContext, name: "PaidDue" })` is `SearchPaidDue`. What a repository fails with is read by `failureOf`, as any other failure
([failures](../core/failures.md)): an error of its own declares its `failureKind`.

## What it does not do

It synchronizes nothing: a repository over a table of the phone answers from the table, and who takes what
was written to a server is a use case, with a queue ([commands and events](../core/messages.md)). It keeps no
drafts and no history: those are of a service with a contract. And it has no joins: a relation is drawn
through the records of the other entity.
