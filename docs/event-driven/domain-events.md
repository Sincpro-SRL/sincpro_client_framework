# Domain events

A domain event records a fact that already happened (`shop.order.v1.paid`). A `Publisher`
publishes it inside a run, a `MessageQueue` carries it, and a `Subscriber` delivers it to every
bounded context and handler that hears it. On a phone the queue is stored first and drained when
the network is back, so a fact recorded offline is never lost.

## The problem: the side effects of one action

When an order is paid on a tablet, stock must be reserved, a receipt printed and the backend told.
Calling the three from the payment screen couples the screen to every consumer, and when the tablet
is offline the call to the backend fails and the receipt is printed anyway. Adding a fourth reaction
means editing the payment code again.

## The engineering concept

- **Domain Event** ([Fowler](https://martinfowler.com/eaaDev/DomainEvent.html); Evans/Vernon DDD):
  a fact named in the past tense, published by the code that caused it, consumed by others.
- **Publish-subscribe** ([EIP Publish-Subscribe Channel](https://www.enterpriseintegrationpatterns.com/patterns/messaging/PublishSubscribeChannel.html)):
  the publisher does not know its subscribers.
- **Store and forward / offline-first**
  ([EIP Guaranteed Delivery](https://www.enterpriseintegrationpatterns.com/patterns/messaging/GuaranteedMessaging.html)):
  a message is stored before delivery and retried until it is settled, so a connection loss
  delays delivery instead of losing the message.

## How the industry solves it, and the alternatives

| Approach                                           | How                                                             | Trade-off                                                      |
| -------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------- |
| Event emitters (Node `EventEmitter`, mitt)         | In-memory callbacks                                             | Simple; lost on reload, no flow or trace, no offline           |
| Redux middleware / sagas                           | Side effects listening to actions                               | Tied to the UI store                                           |
| Background sync (Service Worker, WorkManager)      | The platform retries requests                                   | Per platform; knows HTTP requests, not domain facts            |
| Sincpro `Publisher` + `Subscriber` + `storedQueue` | The backend's event model on the client, over a pluggable store | One model on web, mobile and server; stored delivery is opt-in |

## How Sincpro does it, and why

- **One Subscriber per queue**, composite: it rebuilds each message (an event by its name, a
  Command by its identity) and hands it to every consumer subscribed to it, as the backend's
  `Subscriber(*buses)` does. One failing consumer does not stop the others.
- **The flow continues.** A `Publisher` is bound to the run that holds it: the event's envelope
  carries that run's `correlationId` and names it as the cause, so every use case that hears it is
  part of the same flow and trace.
- **Commands from a queue only when declared.** A bus never hands all its Commands to whoever can
  publish on a queue: an undeclared one fails `CommandNotConsumed`.
- **The store is a port.** `syncQueue` delivers in the call; `storedQueue` stores, then delivers
  in order, over `memoryMessageStore()` or a platform store (SQLite on mobile, IndexedDB on the
  web), and keeps which consumers already have each message, so a redelivery runs only the rest.

```mermaid
flowchart LR
    Pay["Feature Pay"] -->|"publisher.publish(OrderPaid)"| Q["MessageQueue<br/>syncQueue · storedQueue"]
    Q --> S["Subscriber"]
    S --> Stock["stock: use case for OrderPaid"]
    S --> Print["printing: handler"]
    S --> Sync["app: handler → backend"]
```

## Executable example

Paying an order publishes `OrderPaid`; the stock context hears it through a `syncQueue`:

```ts runnable
import assert from "node:assert/strict";

import {
  BoundedContext,
  Command,
  DomainEvent,
  servicesWith,
} from "@sincpro/client-framework";
import { Publisher, Subscriber, syncQueue } from "@sincpro/client-framework/events";

class OrderPaid extends DomainEvent {
  static readonly eventName = "shop.order.v1.paid";
  constructor(readonly order_id: string) {
    super();
  }
}

const reserved: string[] = [];
const stockServices = servicesWith<object>();
const stock = new BoundedContext<object>("stock");

class Reserve extends stockServices.Feature<OrderPaid, void> {
  execute(event: OrderPaid): void {
    reserved.push(event.order_id);
  }
}
stock.feature(OrderPaid, Reserve, { name: "Reserve" });

interface ShopDependencies {
  publisher: Publisher;
}
const shopServices = servicesWith<ShopDependencies>();
const shop = new BoundedContext<ShopDependencies>("shop");
shop.addDependency("publisher", new Publisher(syncQueue(new Subscriber(stock))));

class CommandPay extends Command<string> {
  constructor(readonly order_id: string) {
    super();
  }
}

class Pay extends shopServices.Feature<CommandPay, string> {
  async execute(command: CommandPay): Promise<string> {
    await this.publisher.publish(new OrderPaid(command.order_id));
    return command.order_id;
  }
}
shop.feature(CommandPay, Pay, { name: "Pay" });

assert.equal(await shop.execute(new CommandPay("O-17")), "O-17");
assert.deepEqual(reserved, ["O-17"]);
```

## Reference: consumers, publishing and stored messages

From `@sincpro/client-framework/events`.

An event reaches a use case registered for it — the backend's `@accounting.feature(InvoiceIssued)`,
when the event is that use case's input — or an event handler, the entrypoint that translates it
into Commands (see the Subscriber below). Several bounded contexts may register it; each consumer
gets it once.

```ts
@accountingBoundedContext.feature(InvoiceIssued)
class Book extends Feature<InvoiceIssued, void> { … }

@billingBoundedContext.feature([CommandIssueInvoice, OrderPaid]) // a screen, or the event
class IssueInvoice extends Feature<CommandIssueInvoice | OrderPaid, ResponseInvoice> { … }
```

A use case of an event runs through the same pipeline (span `<context>/<Service>` with
`sincpro.event`, log lines, error handlers, report). An ApplicationService may take the event and
compose Features; `execute(event)` answers whatever its use case returns (`unknown`).

### The Subscriber: the queue's entrypoint, composite

One per queue — the backend's `Subscriber(*buses)` and `QueueGateway`, never one per handler.
It pulls what the queue delivers, rebuilds it (an event by its name, a Command by its identity)
and hands it to every consumer subscribed to it. An event has three kinds of consumers, all
registered the same way, with or without a decorator:

| Consumer                         | Registered with                              | It finds on `this`                               | Acknowledged as       |
| -------------------------------- | -------------------------------------------- | ------------------------------------------------ | --------------------- |
| a use case of a bus              | `@salesBoundedContext.feature([Cmd, Evt])`   | the bus's dependencies                           | `sales`               |
| an event handler of a bus        | `@salesBoundedContext.handler([EvtA, EvtB])` | the bus's dependencies and `this.boundedContext` | `sales/OnSaleChanged` |
| an event handler of a subscriber | `@appSubscriber.handler([EvtA])`             | the subscriber's dependencies                    | `app/NotifySalePaid`  |

```ts
// entrypoints/queue/framework.ts — once, like a bounded context's framework.ts
export const { EventHandler } = handlersWith<AppSubscriberDependencies>();
export const appSubscriber = new Subscriber<AppSubscriberDependencies>("app", {
  commands: [CommandIssueInvoice], // consumed from the queue: only when declared
});
appSubscriber.addDependency("invoicingBoundedContext", invoicingBoundedContext); // to call it
appSubscriber.addDependency("notifier", notifier);
appSubscriber.addBus(salesBoundedContext); // to deliver to its use cases and handlers

// entrypoints/queue/sale_paid.handler.ts — events → handler; it decides nothing
@appSubscriber.handler([SalePaid, SaleCancelled])
export class NotifySaleChanged extends EventHandler<SalePaid | SaleCancelled> {
  async handle(event: SalePaid | SaleCancelled) {
    await this.invoicingBoundedContext.execute(new CommandIssueInvoice(event.saleId));
  }
}
appSubscriber.handler([InvoiceVoided], OnInvoiceVoided); // the same, without a decorator

// entrypoints/queue/sale_paid.handler.ts of the sales context — a handler of the bus, an entrypoint
export const { Feature, ApplicationService, EventHandler } =
  servicesWith<SalesDependencies>();
@salesBoundedContext.handler([SalePaid])
export class OnSalePaid extends EventHandler<SalePaid> {
  async handle(event: SalePaid) {
    await this.boundedContext.execute(new CommandCloseSale(event.saleId)); // its own bus
  }
}

const queue = storedQueue({ store, subscriber: appSubscriber });
await appSubscriber.receive(message); // CloudEvents, structured or { headers, body }
```

- **Two levels, never mixed.** `addDependency("x", value)` is what its handlers find on `this` —
  a bus they call is a dependency like any other —; `addBus(bus)`, with no name to write (the
  bus's own namespace), is a bus it delivers to. The same bus added again changes nothing;
  another bus of the same name is delivered to as well, under its own key (`sales#2`).
- **An event** reaches every consumer subscribed to it — the subscriber's handlers, then each bus
  in the order added (its use case, then its handlers); one that fails does not stop the others,
  and each is acknowledged under its key — which a stored queue keeps, so a redelivery runs only
  the ones that do not have it yet.
- **A handler** runs in the pipeline of a use case, in its own layer (`event_handler`): its span
  `<owner>/<Handler>`, `this.logger`, `this.execution.causationId` (the message's id), and what it
  executes is its child. `<owner>/<Handler>` is the key a stored queue keeps: a build that renames
  classes names it (`handler([SalePaid], { name: "OnSalePaid" })`). A handler takes N events: its type is their union, and TypeScript checks
  it accepts every event listed.
- **A Command** is executed by the one bounded context that registered it, continuing the
  message's flow — **only when declared** (`commands`). A bus never hands all its Commands to
  whoever can publish on a queue: an undeclared one fails `CommandNotConsumed`
  (`permission_denied`).
- `new Subscriber(...boundedContexts)` and `new Subscriber({ boundedContexts, events, commands })`
  still build one that delivers to those buses only.

### Publishing

```ts
const queue = syncQueue(new Subscriber(mailBoundedContext, stockBoundedContext)); // or storedQueue
shopBoundedContext.addDependency("publisher", new Publisher(queue));

@shopBoundedContext.feature(CommandPay)
class Pay extends Feature<CommandPay, string> {
  async execute(command: CommandPay) {
    await this.publisher.publish(new OrderPaid(command.order_id)); // its Envelope
    return command.order_id;
  }
}
```

The `Publisher` is bound to the run that holds it, so the event joins that run's flow: its
envelope carries the run's `correlationId` and names the run as its cause, and every use case
that hears it continues that flow.

What is defined here, and what each platform plugs behind the ports:

| Piece               | Here                                                           | The platform's                         |
| ------------------- | -------------------------------------------------------------- | -------------------------------------- |
| `DomainEvent`       | the class, its `eventName`, its messages                       | —                                      |
| `Command`           | its identity (given at registration), its messages             | —                                      |
| `Envelope`          | `name`, `id`, `correlationId`, `causationId`, `publishedAt`    | storing it beside the event            |
| `MessageQueue` port | `syncQueue` (in the call); `storedQueue` (store, then deliver) | a broker's queue, `BroadcastChannel`   |
| `MessageStore` port | `memoryMessageStore()`                                         | mobile: a SQLite table; web: IndexedDB |
| `Subscriber`        | pull, rebuild, deliver to every consumer; Commands declared    | where messages come from (a socket)    |

### Stored messages: events and Commands, one way to carry them, any store

```ts
const queue = storedQueue({
  store: sqliteMessageStore(db), // the platform's MessageStore; memoryMessageStore() in a tab or a test
  subscriber: new Subscriber(
    salesBoundedContext,
    stockBoundedContext,
    printingBoundedContext,
  ),
  ready: (stored) => connectivity.online || !needsNetwork(stored.envelope.name),
  policyOf: (stored) => policies[stored.envelope.name], // what its class or the app says
  onSettled: (stored) => activity.show(stored.envelope.name, stored.state),
});
shopBoundedContext.addDependency("publisher", new Publisher(queue));
connectivity.onBack(() => queue.drain()); // and on coming back to the foreground

await publisher.publish(new OrderPaid(order.id)); // a fact: every bounded context that hears it
await publisher.send(new CommandSendMessage(chat, text)); // an intention: the bus that consumes it
```

`publish` and `send` return once the message is stored. Then the queue delivers what waits, in
the order stored — the backend's store-and-forward, over whatever store the platform plugs. An
event goes to everyone who hears it and does not have it yet; a Command, to the bus that
consumes it (named in the subscriber's `commands`), and its answer is kept. What follows each
delivery is its verdict (`verdictOf`, the backend's queue verdicts), with its policy:

| What happened                                                                                                                                   | Verdict                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| every consumer has it                                                                                                                           | `delivered`                                       |
| it is not `ready` (no connection, no session)                                                                                                   | waits                                             |
| it goes over the network and the other side is not there now (`WAITING_KINDS`: unavailable, out of quota, an open circuit, sent with no answer) | `wait` — as long as it takes, until `maxAttempts` |
| a failure every attempt would repeat (`PERMANENT_KINDS`)                                                                                        | `set_aside`                                       |
| any other failure (a bug, a device that did not answer)                                                                                         | `retry` while it has `retries`, else `set_aside`  |

- **Sent once by default** (`DEFAULT_DELIVERY_POLICY`: `retries: 0`, `maxAttempts: Infinity`,
  `requiresNetwork: false`): a failure is set aside — the dead-letter queue — for a person.
- **A message waiting never holds the line**: what is due goes on.
- **Sent again with the same key.** A Command's envelope id is its key: its use case sends it as
  the `Idempotency-Key` (`this.execution.idempotencyKey`), so one that went out with no answer is
  sent again and the backend runs it once. A server without keys is verified by the use case.
- **Open for extension.** `policy` and `policyOf` set the rules per queue and per message; a
  platform adds its own by wrapping the verdict —
  `verdict: (delivery) => mine(delivery) ?? verdictOf(delivery)` —, never by changing the queue.

The port only keeps records — `add`, `next(skip)`, `save` — so a SQLite table, IndexedDB or
memory carry events the same way, with the same rules.

Three things a platform keeps in mind:

- **At least once.** A process that stops after a context executed an event and before the store
  saved it runs it there again. What must not act twice keys what it does by the message's id —
  `this.execution.causationId` in the use case that received it — or by what the event names
  (the entity's own id).
- **One drainer per store.** Two tabs over one IndexedDB claim it first (the Web Locks API).
- **Values come back as JSON.** An event that carries a `Money`, a `Decimal` or a date declares
  `static fromJSON` to read them back as such.

The events a remote service publishes arrive as generated types (`DomainEvent` in
`domain/generated/events.ts`, a union narrowed by `name`); a local event is a class, like a local
Command.
