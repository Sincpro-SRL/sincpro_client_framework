# The service layer

Everything a client asks — a screen written by hand, a list the framework draws, a script — is a
use case of a bounded context. One line gives a bounded context every operation of its server's
contract; the application writes a service only for the ones it has something to say about, in the
place they already have.

```text
screen → bounded context → service → server
                              └─ the application's own, or the server's (AnsweredByServer)
```

## The problem: a rule that is not there

A payments application has fourteen operations. Ten of its use cases only ask the server, and each
one still costs a Command class that repeats every field and a Feature of one line. To avoid it,
the list and the form the framework draws ask the server by themselves.

Then a cashier must not charge with the cash register closed. The rule goes in the Feature
`ChargeDue`, and the button respects it; the form, which never went through that Feature, charges
anyway. The developer finds two spans for the same operation, under two names, and no single
place to put the rule.

## The engineering concept

- **Service Layer** ([Fowler](https://martinfowler.com/eaaCatalog/serviceLayer.html)): the
  application's boundary is a set of operations, and every interface goes through it.
- **Facade** ([GoF](https://refactoring.guru/design-patterns/facade)): one typed object offers
  them, `payments.due.charge({ … })`, whoever answers behind.
- **Decorator / Template Method**: a service that extends the one that asks the server adds its
  code around `super.execute(command)`.

## How the industry solves it, and the alternatives

| Approach                                                   | How                                                               | Trade-off                                                                      |
| ---------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| The generated client called from the component             | `api.charge()` in a hook                                          | Nothing to write; no place for a rule, a cache or an audit but the component   |
| A use case written by hand for each operation              | A Command, a Feature                                              | One place for everything; most of them repeat the contract                     |
| Middleware of a data library (React Query, RTK Query)      | Around requests and their cache                                   | One place for all of them, not for one use case; tied to the UI                |
| Sincpro: `AnsweredByServer` and `boundedContextOperations` | Every operation is a use case; one's own takes the server's place | One path to follow and to debug; the bounded context must be told its contract |

## How Sincpro does it, and why

- **The use case always exists.** `extend(AnsweredByServer.of(operations))` registers one service
  per operation of the contract. It runs like any other: its span, its context, its interceptors,
  its error handlers, its idempotency key. Nothing is skipped, so nothing has to be remembered.
- **Writing one's own is adding code where it already goes.** `@bus.feature(operations.X)` on a
  class that extends `AnsweredByServer` (it asks the server when it decides) or `Feature` (it
  answers by itself, with no server). It takes the place of the server's, whichever module
  loads first; two services of the application for one operation are still refused.
- **In sight.** Who answers is a class: `handlerOf(operations.X)` names it, and so does the span —
  `payments/CommandChargeDue`, as the contract calls the operation, when the server answers;
  `payments/ChargeDue`, as the application calls its class, when it does. Where both call something
  the same, the application's keeps the name and the server's reads `payments/ChargeDueByDefault`.
  An operation nobody answers fails and says how to register it; no call finds another way.
- **One door for whoever speaks operations.** `boundedContextOperations(paymentsBoundedContext)`
  is an `OperationTransport`: the generated client, an entity's list and form and an interaction
  are made over it as over any wire, and each call is a use case.
- **Every server stays apart.** A bounded context has its own `server`, so a second backend is a
  second bounded context — even one that publishes the same contract. Given two that answer the
  same operation, the door refuses to choose.

```mermaid
flowchart LR
    Button["a screen's button"] --> Client["clientOf(…)<br/>payments.due.charge"]
    Form["an entity's form"] --> Door
    Client --> Door["boundedContextOperations"]
    Door --> Context["paymentsBoundedContext<br/>interceptors · span · handlers"]
    Context --> Own["ChargeDue<br/>the application's"]
    Context --> Default["CommandReadDue<br/>AnsweredByServer"]
    Own -->|"super.execute"| Server["server: OperationTransport<br/>REST · JSON-RPC · a platform's"]
    Default --> Server
```

## Executable example

A contract of two operations: the server answers both, and one gains a rule. The client and an
entity's screens ask through the same door.

```ts runnable
import assert from "node:assert/strict";

import {
  apiOf,
  BoundedContext,
  operation,
  type OperationTransport,
  servicesWith,
} from "@sincpro/client-framework";
import { boundedContextOperations, type RemoteCommand } from "@sincpro/client-framework/core";
import { jsonRpcOperations } from "@sincpro/client-framework/server";

type CommandReadDue = { due_id: string };
type ResponseDue = { due_id: string; pending: number };
type CommandChargeDue = { due_id: string; amount: number };
type ResponseCharge = { receipt: string };

// adapters/generated/client.ts — the generator writes it from the server's contract
const operations = {
  CommandReadDue: operation<CommandReadDue, ResponseDue>({
    identity: "payments.CommandReadDue",
    role: "get",
    query: true,
    entities: ["Due"],
    targets: { Due: "due_id" },
    rpc: { method: "payments.read_due" },
  }),
  CommandChargeDue: operation<CommandChargeDue, ResponseCharge>({
    identity: "payments.CommandChargeDue",
    role: "command",
    query: false,
    entities: ["Due"],
    targets: { Due: "due_id" },
    rpc: { method: "payments.charge_due" },
  }),
};
const api = {
  due: { read: operations.CommandReadDue, charge: operations.CommandChargeDue },
};

// a server that answers as the backend would, and remembers what it was asked
const asked: string[] = [];
const backend: typeof fetch = async (_url, init) => {
  const { id, method } = JSON.parse(String(init?.body));
  asked.push(method);
  const result =
    method === "payments.read_due" ? { due_id: "c-7", pending: 60 } : { receipt: "R-1" };
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, result }));
};

// infrastructure/ — what its services count on, and its bounded context
interface PaymentsDependencies {
  server: OperationTransport;
  cash: { isOpen: boolean };
}
const { AnsweredByServer } = servicesWith<PaymentsDependencies>();
const cash = { isOpen: false };
const paymentsBoundedContext = new BoundedContext<PaymentsDependencies>("payments")
  .addDependency("server", jsonRpcOperations({ endpoint: "/rpc", fetch: backend }))
  .addDependency("cash", cash);

// services/client.ts — every operation is a use case: the server answers it…
paymentsBoundedContext.extend(AnsweredByServer.of(operations));

// …until the application has something to say
class CashIsClosed extends Error {
  static readonly failureKind = "domain";
}
class ChargeDue extends AnsweredByServer<CommandChargeDue, ResponseCharge> {
  async execute(command: RemoteCommand<CommandChargeDue>) {
    if (!this.cash.isOpen) throw new CashIsClosed("Open the cash register first");
    return super.execute(command);
  }
}
paymentsBoundedContext.feature(operations.CommandChargeDue, ChargeDue);

// services/client.ts — the typed client, over all of them
const payments = apiOf(api, boundedContextOperations(paymentsBoundedContext));

assert.equal((await payments.due.read({ due_id: "c-7" })).pending, 60);
await assert.rejects(payments.due.charge({ due_id: "c-7", amount: 60 }), CashIsClosed);
assert.deepEqual(asked, ["payments.read_due"]); // the rule held: the server was never asked

cash.isOpen = true;
assert.equal((await payments.due.charge({ due_id: "c-7", amount: 60 })).receipt, "R-1");
```

## Reference

From `@sincpro/client-framework/core`; the wires, from `/server`.

| Piece                                           | What it does                                                                                                                                        |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AnsweredByServer.of(operations)`               | the extension that registers every operation of a contract, each named as the contract names it                                                     |
| `AnsweredByServer<Input, Answer>`               | the Feature that asks the server for the operation it is registered for; extend it to add code                                                      |
| `servicesWith<Dependencies>().AnsweredByServer` | the same, with the bounded context's dependencies typed on `this`                                                                                   |
| the dependency `server`                         | who answers: the `OperationTransport` the application chose (`restOperations`, `jsonRpcOperations`)                                                 |
| `boundedContextOperations(…boundedContexts)`    | the bounded contexts as an `OperationTransport`: each call a use case of the one that answers it                                                    |
| `commandOf(operations.X, input)`                | the generated Command, typed: `paymentsBoundedContext.execute(commandOf(operations.X, input))`                                                      |
| `feature(operations.X, Service)`                | one's own service for an operation, in the place of the server's                                                                                    |
| `feature(dto, Service, { byDefault: true })`    | a service that stands only while nobody else is registered for the DTO: what a component brings                                                     |
| `handlerOf(operations.X)`                       | who answers an operation now                                                                                                                        |
| `payments.due.charge.operation`                 | which operation a method of the client calls, and `answeredBy` its bounded context: what a screen's hook, handed the method, keeps its answer under |

### Loading what was added

A service of one's own registers itself when its module is loaded. The client's file loads them all
(`services/client.ts` imports `services/index.ts`, which names each), so whoever asks finds them.
One that nobody loads would leave the server answering in its place, without its rule:
`sincpro-client check` says which, and one that arrives after its operation was already answered
leaves a warning on the bounded context's log.

### Adding code

| What is added                                            | Where                                                                                        |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| a rule, a print, a second call of one operation          | a class that extends `AnsweredByServer`, around `super.execute(command)`                     |
| another input for the server                             | `super.execute({ ...command, note: "…" })`: the operation is the one it is registered for    |
| an answer of its own, with no server (offline, a device) | a class that extends `Feature`                                                               |
| something for all of them: a cache, an audit             | a class that extends `AnsweredByServer`, and `of(operations)` on it                          |
| something around some of them, from outside              | an [interceptor](pipeline.md): `run.execution.operation` says its role and whether it writes |
| several operations as one                                | an `ApplicationService` with a Command of the application                                    |

```ts
// around every write of the area, whoever asks
paymentsBoundedContext.interceptor((command, next, run) => {
  if (!run.execution.onlyReads) period.requireOpen();
  return next(command);
});

// a class of one's own for every operation
class RememberedByDevice extends AnsweredByServer {
  async execute(command: RemoteCommand) {
    const { operation } = this.execution;
    …
  }
}
paymentsBoundedContext.extend(RememberedByDevice.of(operations));
```

### A use case of several writes

A person who tries again repeats the whole use case, and part of it may be done. Each step asks
with the key it had — its use case's, the operation it executes and what it is asked —, so the
server answers what it already did and writes only what was missing:

```ts runnable
import { ApplicationService, Command } from "@sincpro/client-framework";
import { commandOf } from "@sincpro/client-framework/core";

class CommandChargeDues extends Command<void> {
  constructor(readonly dueIds: readonly string[]) {
    super();
  }
}
class ChargeDues extends ApplicationService<CommandChargeDues, void> {
  async execute({ dueIds }: CommandChargeDues) {
    for (const due_id of dueIds)
      await this.featureBus.execute(
        commandOf(operations.CommandChargeDue, { due_id, amount: 60 }),
      );
  }
}
paymentsBoundedContext.appService(CommandChargeDues, ChargeDues);

// the key each charge is sent with
const keys: string[] = [];
paymentsBoundedContext.interceptor(operations.CommandChargeDue, (command, next, run) => {
  keys.push(run.execution.idempotencyKey);
  return next(command);
});

const gesture = { idempotencyKey: "gesture-1" };
await paymentsBoundedContext.execute(new CommandChargeDues(["c-7", "c-8"]), gesture);
// tried again: c-7 was paid, and nobody heard whether c-8 was
await paymentsBoundedContext.execute(new CommandChargeDues(["c-8"]), gesture);

const [first, second, again] = keys;
assert.ok(first?.startsWith("gesture-1/payments.CommandChargeDue/"));
assert.notEqual(second, first);
assert.equal(again, second); // the same charge: the server answers the one it already made
```

The same thing asked twice by one run is two steps: the second key ends in `#2`. What is made anew
each time — the moment, the id of a new record, of a file uploaded again — makes another step of
it. Make it once, in the Command (`newEntityId()`), or give the step its own key:

```ts
await this.featureBus.execute(new CommandPay(dues, proof), {
  idempotencyKey: `${this.execution.idempotencyKey}/pay`, // whatever the proof is this time
});
```

### What a run knows of its call

`this.execution` says it to a service, and `run.execution` to an interceptor:

- **`operation`** — what the contract says of the operation it answers: its role, whether it
  writes nothing (`query`), its entities. None for a Command of the application's own.
- **`idempotencyKey`** — what makes its write harmless to repeat: the key it was executed with
  (`execute(command, { idempotencyKey })`, a gesture's), the delivered message's id — each
  consumer of an event adds which one it is —, the step's when another run began it, or its own
  id. `AnsweredByServer` sends it with every write; a service written by hand passes it on:
  `this.client.due.charge(command, { idempotencyKey: this.execution.idempotencyKey })`.
- **`headers`** — what it was executed with besides its trace and its context.

### Screens over a bounded context

A generated entity stays what it is — which operation answers each thing —; what changes is who is asked:

```ts
const operations = boundedContextOperations(paymentsBoundedContext, membersBoundedContext);
const some = criteria<Due>().limit(20);
await readCollection(dueEntity.collection, some, { operations }); // payments/CommandListDues
```

One written by hand names the use case itself, and needs nobody in the middle:

```ts
const dues = defineCollection({
  meta: dueMeta,
  search: (asked, call) => paymentsBoundedContext.execute(new QueryListDues(asked), call),
});
```

`screensOperations` answers them as they are, so a screen's call is one use case. A write is
announced once on `processChanges`, by the wire that sent it; a service that stores by itself
announces its own (`announced(processChanges, operation, command, () => …)`), and the lists on
screen read again either way. Injected in a run of another bounded context — `clientOf(…)` as a
dependency —, what it executes is a child of that run.

A Command class of the application with the same identity as an operation
(`static commandName = operations.X.identity`) is that Command: its Feature answers the
operation, as an instance of the class.

## What it does not do

- It does not decide when a write goes offline or is sent later: that is a service's own code, or a
  [stored queue](../event-driven/domain-events.md). A server that does not answer is a failure,
  never a silent local answer — the write may have happened.
- It does not cache. A cache is a class extended from `AnsweredByServer`, or a wrapper of `server`.
- It does not merge servers: an operation is answered by one bounded context.
