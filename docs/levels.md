# The levels

A Sincpro frontend is built in levels. **Each level solves one more thing, with pieces of any level below
it**, and an application can use every one of those pieces by itself: what comes ready-made can be opened,
replaced or left out, and no level has to be gone through to reach another. This page says what each level
adds, which architecture it follows and what may know what. This package is levels 0, 2 and 3 whole, and the
logic of 5 and 6; what is drawn — 1 and 4, and the ready-made screens of 5 — is the web's and the phone's.

## The problem

A shop collects dues. Its first screen is a button somebody drew. Then come a form with a draft and
a conflict to resolve, a list with filters, the due opened from a search, a job that collects at
night, and a phone that does it with no network. Two ways of building it end badly:

- **Everything by hand.** Each screen writes again how a record is read, edited and stored, and the
  tenth one forgets the conflict.
- **Everything drawn from a model.** The form is there on the first day. On the day a screen needs
  what the platform did not foresee, there is no way in: it is taken as it is, or written from
  nothing.

## The engineering concept

A level is an abstraction one may leave: it gives something solved, and says what it is made of. Each
one adds a single thing and follows the architecture that fits it:

| Level                       | Adds                           | Mostly of | Architecture it follows                                                                                                                                                                                     |
| --------------------------- | ------------------------------ | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 · Contracts               | what a datum is, what it means | —         | [Metadata Mapping](https://martinfowler.com/eaaCatalog/metadataMapping.html), [value objects](https://martinfowler.com/bliki/ValueObject.html), [Specification](https://martinfowler.com/apsupp/spec.pdf)   |
| 1 · Components              | how it looks                   | 0         | [Atomic Design](https://atomicdesign.bradfrost.com/chapter-2/): controlled components, that take their data as properties                                                                                   |
| 2 · Use cases               | what it does                   | 0         | The application layer of DDD, with [ports and adapters](https://alistair.cockburn.us/hexagonal-architecture/) and [commands apart from queries](https://martinfowler.com/bliki/CommandQuerySeparation.html) |
| 3 · Collections and records | many data, and one: their life | 0, 2      | MVVM, or [Presentation Model](https://martinfowler.com/eaaDev/PresentationModel.html): the state and the gestures of each, apart from what draws it and from who answers                                    |
| 4 · Data components         | how many data, or one, look    | 1, 3      | A tree of named parts, each replaceable, handed a collection or a record                                                                                                                                    |
| 5 · Entities                | a name for the two             | 3, 4      | A [registry](https://martinfowler.com/eaaCatalog/registry.html): what has a name is found, linked and told of — and drawn with nothing written                                                              |
| 6 · Modules                 | where it is found              | 4, 5      | Plug-ins: typed [contribution points](https://code.visualstudio.com/api/references/contribution-points), joined in one place                                                                                |
| 7 · Product                 | for whom                       | 6         | A [composition root](https://blog.ploeh.dk/2011/07/28/CompositionRoot/): what the application is made of, in one file                                                                                       |

The third column says what each one is mostly made of, never the only thing it may use. A screen of level 5
executes a use case (2) and draws a button (1) with nothing of 4 in between.

Levels 1 and 2 are siblings: a use case knows no button, a button knows no use case, and they meet
in 3. A job at night is levels 0 and 2, with nothing on screen. A list of four rows written by hand is 1, 3 and 4: no
server, no name. A till, a board or a calculator is made of 1 to 4, and is opened, found and composed as any other.

It is built in two directions. **Down**, each piece is made of pieces of any level below it.
**Across**, a payment's screen shows the dues it covers, its journal entry and its attachments, each
brought by the area that knows it, and none imports another's insides.

<a id="mvc-mvvm"></a>

### MVC, MVVM, one-way data: which one is it

It is not one pattern for everything: each solves what its level is about. Who comes from one of
them finds its pieces here:

| Who knows…                                                      | Finds it as                                                                                                              |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| MVC's **model**                                                 | the structure of a datum, and its values (0)                                                                             |
| MVC's **controller**                                            | the use case (2): a `Feature` or an `ApplicationService`, never the component                                            |
| MVC's **view**                                                  | a component (1), or a whole one already made (4)                                                                         |
| MVVM's **view model**                                           | a collection or a record (3): `CollectionSession`, `RecordSession`; in React, `useCollection` and `useRecord`            |
| [One-way data](https://react.dev/learn/thinking-in-react), Flux | the state goes down to what draws it, gestures go up to who holds it; each record holds its own, with no store of it all |
| Hexagonal architecture                                          | the ports a use case counts on, the adapters a bounded context is given (2)                                              |

An application may follow any of them at its own level. What it is asked is who knows whom.

## How the industry solves it, and the alternatives

| Approach                               | What it gives                                             | Trade-off                                                                                  |
| -------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| A design system                        | Level 1                                                   | Everything about data, drafts and use cases is written per application                     |
| Headless libraries                     | Pieces of level 3: a query, a table, a form               | Free to draw; each brings its own idea of a record, and the application joins them         |
| Model-driven platforms (ERP, low-code) | Levels 5 and 6: a form and a list bound to a model        | Fast while a screen is one it foresees; leaving it is another way of working, with its own |
| Sincpro: levels                        | Every level, each made of public pieces of the ones below | A piece has to be made openable, and that is checked                                       |

## How Sincpro does it, and why

- **Down is free.** An application uses one level or several in the same screen, and replaces a
  field, a part, a use case or the whole screen. Low levels are ordinary programming: components,
  properties, functions; there is nothing to register.
- **Three things are not allowed**: needing a level above, reaching into what a piece keeps to itself, and closing a piece so
  that it can only be used whole.
- **What matters has a public contract.** Every behaviour of a ready-made piece that an application
  may want to reproduce or replace is something it can import. How it is written inside is not.
- **Up is unknown.** A level never knows the ones above it. That is what lets it be used alone. In this package the build refuses a collection that knows what an entity is, a
  browser, a UI, and React outside the one domain that is an entry apart.
- **Where data comes from is said once, at its door.** Rows in hand, a file, a service, a server or the ORM of a phone
  answer the same collection and the same record: nothing above asks which.
- **What may be done is on what it is done to.** A record and a collection on screen are objects with their methods —
  `record.edit.save()`, `record.commands.settle.run(…)`, `collection.next()` —, and a level above is handed the object:
  a button takes a command, a form a record, a table a collection.
- **Going down a level loses nothing.** The record drawn by hand is the same record, with its draft
  and its conflict, and what it stores goes through the same use case.
- **The application layer always governs.** A button, a ready-made form, a job, a queue and an event
  execute the same use case ([the service layer](core/service-layer.md)).
- **What only reads never writes.** A question is asked again without asking a person, so its type
  says that it only reads, and a write asked of a server inside it is refused, however deep. What a
  use case changes by itself — a device, a repository — nobody else sees: it is the use case's to
  leave alone.
- **What is foreign is translated where it comes in**: the
  [anti-corruption layer](https://learn.microsoft.com/en-us/azure/architecture/patterns/anti-corruption-layer).
  Another system's names, types and errors stop at an adapter; another bounded context's insides, at
  its entrypoints; a drawing library's API, at the component that wraps it.
- **Start at the highest level that solves the screen**, and go down only in the part that asks for
  it. When two products go down for the same reason, that level lacks something: it is added there.

```mermaid
flowchart TB
    P["7 · Product"] --> M["6 · Modules"]
    M --> E["5 · Entities"]
    E --> D["4 · Data components"]
    D --> R["3 · Collections and records"]
    D --> C["1 · Components"]
    R --> U["2 · Use cases"]
    C --> K["0 · Contracts"]
    U --> K
```

## Executable example

Levels 0 and 2 of the shop, with nothing on screen. The bank's words stop at its adapter:

```ts runnable
import assert from "node:assert/strict";

import {
  BoundedContext,
  Command,
  Money,
  Query,
  servicesWith,
} from "@sincpro/client-framework";

// adapters/bank.ts — how the bank tells a transfer; none of these names goes past this file
type BankNotice = { trx: string; amt: string; ccy: string; st: "OK" | "REJ" };

/** domain/ — what the use cases count on, in the words of the shop. */
interface Transfers {
  received(reference: string): Promise<Money | undefined>;
}
class BankTransfers implements Transfers {
  constructor(private readonly ask: (reference: string) => Promise<BankNotice>) {}
  async received(reference: string) {
    const notice = await this.ask(reference);
    return notice.st === "OK" ? new Money(notice.amt, notice.ccy) : undefined;
  }
}

// services/ — one question, one order
class QueryPending extends Query<Money> {}
class CommandCollect extends Command<Money> {
  constructor(readonly reference: string) {
    super();
  }
}
const due = { pending: new Money("60", "BOB") };

interface PaymentsDependencies {
  transfers: Transfers;
}
const { Feature } = servicesWith<PaymentsDependencies>();
class ReadPending extends Feature<QueryPending, Money> {
  async execute() {
    return due.pending;
  }
}
class Collect extends Feature<CommandCollect, Money> {
  async execute({ reference }: CommandCollect) {
    const received = await this.transfers.received(reference);
    if (received !== undefined) due.pending = due.pending.minus(received);
    return due.pending;
  }
}
const bank = async (trx: string): Promise<BankNotice> => ({
  trx,
  amt: "60.00",
  ccy: "BOB",
  st: "OK",
});
const paymentsBoundedContext = new BoundedContext<PaymentsDependencies>(
  "payments",
).addDependency("transfers", new BankTransfers(bank));
paymentsBoundedContext.feature(QueryPending, ReadPending);
paymentsBoundedContext.feature(CommandCollect, Collect);

// A job at night, a queue, a console: the use case a button would execute
assert.equal(String((await paymentsBoundedContext.execute(new QueryPending())).amount), "60");
const left = await paymentsBoundedContext.execute(new CommandCollect("t-1"));
assert.equal(left.isZero, true);
```

The same due, drawn and mounted level by level, is in
[web-framework's page](https://github.com/Sincpro-SRL/sincpro_web_framework/blob/main/docs/levels.md).

## Reference

What this package gives at each level. The domain each one is in, and who implements each port, are
in [Architecture](architecture.md#the-domains):

| Level | Piece                                                        | What it is for                                                                                                          |
| ----- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| 0     | `defineMeta`, `field`, `RecordOf`                            | [What a datum is](records/structures.md): its fields, its labels, its type                                              |
| 0     | `Money`, `Decimal`, days, ids, `failureOf`                   | [Values on the wire](client/values-on-the-wire.md), [failures](core/failures.md)                                        |
| 0     | `Operation<Input, Answer, OnlyReads>`, `clientOf`            | What a server publishes, typed: what it takes, what it answers and whether it only reads                                |
| 2     | `Command<Answer>`                                            | A request for work                                                                                                      |
| 2     | `Query<Answer>`                                              | A Command that only reads: what a screen may ask by itself                                                              |
| 2     | `execution.onlyReads`                                        | Whether a run writes nothing: its operation is a query, a preview or a dry run, its Command a `Query`, or the run above |
| 2     | `BoundedContext`, `Feature`, `ApplicationService`            | [Where a use case lives](core/bounded-context.md)                                                                       |
| 2     | `AnsweredByServer`, `boundedContextOperations`               | [Everything a client asks, through one place](core/service-layer.md)                                                    |
| 2     | `Connectivity`, `Preferences`, `UserNotifier`, `FileSharing` | [What a use case asks of the device](device.md)                                                                         |
| 2     | `queryOf`, `QueryCache`, `cachedOperations`                  | [A question that is kept](records/queries.md)                                                                           |
| 3     | `fromLoader`, `fromParquet`, `fromWorker`, `cachedSource`    | [Who has the rows](records/sources.md): a file, another thread, rows made of others                                     |
| 3     | `defineCollection`, `CollectionSession`, `GroupsSession`     | [Many data](records/collections.md): pages, groups, totals, the ones chosen                                             |
| 3     | `readPivot`, `calculated`, `shareOf`                         | [A set, crossed](records/analysis.md): by as many levels as it takes, and figures made of others                        |
| 3     | `defineRecord`, `RecordSession`, `explain`, `formOf`         | [One](records/records.md): its draft, its conflict, what is refused                                                     |
| 3     | `useAggregates`, `refusalOfAggregates`                       | [Several, one save](records/aggregates.md): a sale, its invoice and its deliveries, none the owner of the others        |
| 5     | `defineEntity`, `defineList`                                 | [A name for both](records/entities.md): found, linked, told of                                                          |
| 6     | `ApplicationModule`, `extensionPoint`, `defineAction`        | [How the parts of an application join](records/composition.md)                                                          |
| —     | `useCollection`, `useRecord`, `useServiceQuery`              | [The hooks](react.md), for a screen in React                                                                            |

Handing a write to what repeats a question is an error of the compiler:

```ts
useServiceQuery(paymentsClient.due.read, { due_id }); // Call<…, true>
useServiceQuery(paymentsClient.due.charge, { due_id }); // does not compile: it writes
```

Inside a run that only reads, a write is refused before it leaves, by the name of both:
`payments.ReadPanel only reads, and it asked payments.CommandChargeDue, which writes`.
