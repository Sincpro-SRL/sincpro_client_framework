# Extending the pipeline

Every run of a use case goes through the same pipeline: context, execution chain, span, log
lines, outcome, report and error handlers. An application changes a run from outside with
**interceptors** (around the use case: look, veto, adjust or answer) and observes it with
**listeners** (start, completion, failure), without touching the use cases themselves.

## The problem: the same check in every use case

A shop must refuse payments for customers without credit, show a spinner while any command runs,
and audit every completed payment. Written inside each Feature, the credit check is copied into
three Features and forgotten in the fourth; the spinner is wired screen by screen; the audit is
one more line every developer must remember.

## The engineering concept

- **Pipeline / middleware** ([Chain of Responsibility](https://refactoring.guru/design-patterns/chain-of-responsibility)):
  each step wraps the next and may act before, after, or instead of it, as Express middleware,
  ASP.NET Core middleware and MediatR `IPipelineBehavior` do.
- **Observer** ([GoF](https://refactoring.guru/design-patterns/observer)): listeners hear what
  happened and cannot change the answer.
- **Cross-cutting concerns** ([AOP](https://en.wikipedia.org/wiki/Aspect-oriented_programming)):
  authorization, auditing and metrics live beside the use cases, not inside them.

## How the industry solves it, and the alternatives

| Approach                                             | How                                                   | Trade-off                                                                 |
| ---------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------- |
| Copy the check into each handler                     | Inline code                                           | Explicit; forgotten in the next handler                                   |
| HTTP interceptors (Axios, Angular `HttpInterceptor`) | Around requests                                       | Sees URLs, not use cases; nothing for local Features                      |
| Redux middleware                                     | Around dispatched actions                             | Tied to the UI store                                                      |
| Sincpro interceptors and listeners                   | Around and beside every use case of a bounded context | Same mechanism as the backend's `bus_pipeline`; filtered by Command class |

## How Sincpro does it, and why

- **Interceptors control, listeners observe.** An interceptor runs inside the run, outermost first
  in the order registered; a veto (throwing) is the use case's own failure, answered by its error
  handlers. A listener never changes the answer, and one that throws is ignored, so observing can
  never break a sale.
- **By DTO or for everything.** `interceptor(CommandPay, fn)` wraps one Command, a list wraps each
  of its own, and `interceptor(fn)` wraps every one. What an interceptor passes on is the DTO it
  received, because the bus routes by it: another instance of its class, or a changed copy of a
  generated Command (`{ ...command, amount }`).
- **Composition is a call.** `extend(fn)` is `fn(context)`, so a module or plugin wires its
  interceptors and listeners in one place, and `fresh()` copies them.

```mermaid
flowchart LR
    Call["execute(CommandPay)"] --> I1["interceptor: credit"]
    I1 --> I2["interceptor: every class"]
    I2 --> F["Feature Pay"]
    F --> Done["completion listeners"]
    I1 -->|"throws NoCredit"| Fail["error handlers → failure listeners"]
```

## Executable example

A credit check that vetoes one Command, and a listener that records what completed:

```ts runnable
import assert from "node:assert/strict";

import { BoundedContext, Command, servicesWith } from "@sincpro/client-framework";

class NoCredit extends Error {}

class CommandPay extends Command<string> {
  constructor(readonly customer_id: string) {
    super();
  }
}

const { Feature } = servicesWith<object>();
const shop = new BoundedContext<object>("shop");

class Pay extends Feature<CommandPay, string> {
  execute(command: CommandPay): string {
    return `paid by ${command.customer_id}`;
  }
}
shop.feature(CommandPay, Pay, { name: "Pay" });

shop.interceptor(CommandPay, async (command, next) => {
  if ((command as CommandPay).customer_id === "blocked") throw new NoCredit();
  return next(command);
});

const completed: string[] = [];
shop.onCompletion((done) => completed.push(done.execution.useCase));

assert.equal(await shop.execute(new CommandPay("ana")), "paid by ana");
await assert.rejects(shop.execute(new CommandPay("blocked")), NoCredit);
assert.equal(completed.length, 1);
```

## Reference

From `@sincpro/client-framework/core`.

The flow of a run is the core's — context, chain, span, log lines, outcome, report, handlers —,
and an application changes or hears it from outside, as the backend's `bus_pipeline`:

```ts
// control: around the service — look, veto (throw), adjust (the same DTO), or answer
shopBoundedContext.interceptor(CommandPay, async (command, next, run) => {
  if (!credit.allows(command.customer_id)) throw new NoCredit();
  return next(command);
});
shopBoundedContext.interceptor((executable, next, run) => next(executable)); // every one

// observation: never changes the answer
shopBoundedContext.onStart((started) => activity.running(started.execution.useCase));
shopBoundedContext.onCompletion(
  (done) => activity.succeeded(done.execution.useCase),
  CommandPay,
);
shopBoundedContext.onFailure((failed) =>
  activity.failed(failed.execution?.useCase, failed.outcome),
);

// composition: a module or plugin wires its pieces in one place
shopBoundedContext.extend(auditing);
```

- **Interceptors** run inside the run, outermost first in the order registered: a veto is the
  use case's failure — observed, answered by the error handlers. What an interceptor passes on is
  the DTO it received, with other values if it changes them; `run` gives it the use case, the
  execution — for an operation of a server, what its contract says of it
  (`run.execution.operation`: its role, its entities, whether it writes) — and its logger.
  `withoutInterceptor(fn)` stops one; registered later, it wraps from the next call.
- **Listeners** hear each run start and each service that answered, filtered by class when
  named; a failure is heard once, when it escapes the call after every handler, from where it
  first failed. One that throws is ignored. Each `on…` answers how to stop.
  `processListeners.onStart / onCompletion / onFailure` hear every bounded context at once — a
  progress bar, a toast —, after each one's own.
- **`extend(fn)`** is `fn(context)`, said as composition; `fresh()` copies everything an
  extension registered.
