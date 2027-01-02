# Commands and events

Two kinds of DTO cross a process boundary, and they travel differently. A **Command** asks one bus
to do something and expects one answer. A **domain event** says something already happened, and
any number of buses may hear it. Both travel as [CloudEvents 1.0](https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md),
exactly as `sincpro_framework` writes them on every queue, so a message written by the browser is
read by the backend and the other way round.

## The problem: two names for the same message

The web app enqueues "archive issue" under the name `ArchiveIssue`; the backend registered it as
`support.CommandArchiveIssue`. An event published as `IssueClosed` is heard by nobody because the
backend subscribes to `support.issue.v1.closed`. A minifier renames `CommandArchiveIssue` to `e`,
and the name on the wire changes with every build.

## The engineering concept

- **Command vs event** ([Hohpe & Woolf, _Enterprise Integration Patterns_](https://www.enterpriseintegrationpatterns.com/patterns/messaging/CommandMessage.html):
  Command Message and [Event Message](https://www.enterpriseintegrationpatterns.com/patterns/messaging/EventMessage.html)):
  a command has one receiver and expects an outcome; an event has any number of receivers and
  expects none.
- **A stable message identity**, independent of the class that represents it, so producers and
  consumers in different languages and builds agree.
- **A standard envelope** (CloudEvents): `id`, `source`, `type`, `time`, plus the correlation and
  causation ids and the W3C `traceparent`, so a message continues its flow and its trace.

## How the industry solves it, and the alternatives

| Approach                         | Identity on the wire                                                                                            | Trade-off                                                 |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Class name (`constructor.name`)  | Whatever the bundler leaves                                                                                     | Breaks under minification                                 |
| Hand-written string per message  | A constant per class                                                                                            | Works; drifts from the backend's names                    |
| Schema registry (Avro, Protobuf) | A registered schema id                                                                                          | Strong; extra infrastructure for a web client             |
| Sincpro                          | Commands: `<context>.<Command>`, given by the bounded context that registers it; events: a declared `eventName` | The same identities the backend publishes in its contract |

## How Sincpro does it, and why

- A Command's identity is **the framework's**: the bounded context that registers it names it
  `<context>.<Command>`, the identity the backend's `registered_name` gives and a generated
  contract's `operations` carry. Nothing on the class has to repeat it; `static commandName`
  fixes another when needed.
- An event's name is **declared** (`static eventName = "billing.invoice.v1.issued"`): it is the
  contract other processes read, with its version, so it never comes from the class.
- Generated code is **data, not classes**: the bus accepts a contract's `operations.X` and
  `events.X` entries as what a service is registered for, so a generated client needs no class
  per message.

```mermaid
sequenceDiagram
    participant UI as Browser
    participant Q as Queue
    participant BE as Backend
    UI->>Q: CloudEvent type=support.CommandArchiveIssue, data={...}
    Q->>BE: same identity the backend registered
    BE->>Q: CloudEvent type=support.issue.v1.closed
    Q->>UI: event heard by its eventName
```

## Executable example

A Command registered in a context gets its identity there, travels as a CloudEvent, and is read
back as its class:

```ts runnable
import assert from "node:assert/strict";

import {
  BoundedContext,
  Command,
  DomainEvent,
  servicesWith,
} from "@sincpro/client-framework";
import {
  commandFrom,
  commandMessageOf,
  envelopeOf,
  eventMessageOf,
} from "@sincpro/client-framework/events";

const { Feature } = servicesWith<object>();
const support = new BoundedContext<object>("support");

class CommandArchiveIssue extends Command<void> {
  constructor(readonly issue_id: string) {
    super();
  }
}

class ArchiveIssue extends Feature<CommandArchiveIssue, void> {
  execute(): void {}
}
support.feature(CommandArchiveIssue, ArchiveIssue, { name: "ArchiveIssue" });

const message = commandMessageOf(new CommandArchiveIssue("I-7"));
assert.equal(message.specversion, "1.0");
assert.equal(message.type, "support.CommandArchiveIssue");
const back = commandFrom(CommandArchiveIssue, message.data);
assert.ok(back instanceof CommandArchiveIssue);
assert.equal((back as CommandArchiveIssue).issue_id, "I-7");
```

An event travels by its declared name, whatever its class is called:

```ts runnable
class IssueClosed extends DomainEvent {
  static readonly eventName = "support.issue.v1.closed";
  constructor(readonly issue_id: string) {
    super();
  }
}

const closed = new IssueClosed("I-7");
const published = eventMessageOf(closed, envelopeOf(closed));
assert.equal(published.type, "support.issue.v1.closed");
assert.equal(closed.name, "support.issue.v1.closed");
```

## Reference: how each travels

From `@sincpro/client-framework/events`.

|                      | A Command                                                                                                              | An event                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Is                   | a request to **one** bus                                                                                               | a fact **N** buses hear                                                            |
| Known on the wire by | its identity, `<context>.<Command>` — given by the bounded context that registers it (the backend's `registered_name`) | its wire name, `static eventName = "billing.invoice.v1.issued"` — required, dotted |
| Travels as           | CloudEvents 1.0, `type` = its identity                                                                                 | CloudEvents 1.0, `type` = its name; `data` repeats `name`                          |
| Written / read with  | `commandMessageOf(command, cause?)` / `commandFrom(type, data)`                                                        | `eventMessageOf(event, envelope)` / `eventFrom(type, data)`                        |

Both travel as the backend writes them on every queue — CloudEvents 1.0: `id`, `source`, `type`,
`time`, `correlationid`, `causationid`, `traceparent`, and the DTO's JSON as `data` —; what differs
is the route. `readMessage` reads one structured, or in a broker's binary mode (the attributes as
`ce_`, `ce-` or `cloudEvents:` headers, the type falling back to `sincpro-event`), as the backend's
`Envelope.of`. A delivered message continues its flow and its trace: the run's span is a child of
its `traceparent`. An event's name is declared — the contract other processes read, with its
version; a Command's identity is the framework's, the one a generated contract's `operations`
carry (`static commandName` fixes another). A value that is not JSON (`Money`, `Decimal`, a day)
comes back as such through the class's `static fromJSON`.

```ts
class InvoiceIssued extends DomainEvent {
  static readonly eventName = "billing.invoice.v1.issued";
  static fromJSON(values: {
    invoice_id: string;
    total: { amount: string; currency: string };
  }) {
    return new InvoiceIssued(
      values.invoice_id,
      new Money(values.total.amount, values.total.currency),
    );
  }
  constructor(
    readonly invoice_id: string,
    readonly total: Money,
  ) {
    super();
  }
}
```

`event.name` reads `eventName`; `name` is reserved, and a subclass cannot make it a field.

### What the generator writes is recognized on the bus

A contract's Commands and events are generated as types and data, never classes. The bus takes
their entries — `operations.X` (an identity), `events.X` (a wire name) — as what a service is
registered for, and executes them as data:

```ts
import { events, operations } from "../adapters/generated/client";
import type * as remote from "../domain/generated";

@projectBoundedContext.feature([events.IssueClosed, operations.CommandArchiveIssue])
class Archive extends Feature<remote.IssueClosed | RemoteCommand<remote.CommandArchiveIssue>, void> {
  execute(input: remote.IssueClosed | RemoteCommand<remote.CommandArchiveIssue>) { … }
}

await projectBoundedContext.execute(issueClosed); // the event's data: its `name` says which
await projectBoundedContext.execute(commandOf(operations.CommandArchiveIssue, { issue_id }));
```

`commandOf` tags the input with the operation's identity — never serialized with its data.
