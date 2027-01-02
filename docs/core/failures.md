# Failures

A failure is classified once, in the backend's words, wherever it came from: a `FailureKind`
(`conflict`, `unavailable`, `domain`, `unknown_outcome`, …) and a `NextStep` (`refresh_and_retry`,
`retry_later`, `authenticate`, `do_not_retry`, …). Error handlers decide the answer; the
observation (span, log line, report) happens before any handler runs.

## The problem: every screen guesses what an error means

The cart screen shows "Something went wrong" for a 409, a 503 and a refused payment alike. The
offline queue retries a "credit limit exceeded" refusal forever, and gives up on a timeout that
may have succeeded. The error tracker fills with business refusals that are not bugs.

## The engineering concept

- **Problem Details** ([RFC 9457](https://www.rfc-editor.org/rfc/rfc9457)): a machine-readable
  error body with a stable type, so a client branches on the kind, never on the message.
- **Error classification for retries** (Nygard, _Release It!_;
  [AWS: timeouts, retries and backoff](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)):
  transient failures are retried with backoff, permanent ones are not, and an unknown outcome is
  never blindly repeated.
- **Circuit Breaker** ([Fowler](https://martinfowler.com/bliki/CircuitBreaker.html)): stop calling
  a dependency that keeps failing, and try again after a pause.

## How the industry solves it, and the alternatives

| Approach                             | How                                                         | Trade-off                                                  |
| ------------------------------------ | ----------------------------------------------------------- | ---------------------------------------------------------- |
| Branch on HTTP status in each screen | `if (status === 409)`                                       | Only works for REST; repeated everywhere                   |
| Axios interceptors / fetch wrappers  | One place for HTTP errors                                   | Knows status codes, not business refusals or gRPC/JSON-RPC |
| Error boundaries (React)             | Catch render errors                                         | UI-level; no retry semantics                               |
| Sincpro `failureOf` + error handlers | One classification for every wire, the backend's vocabulary | Same kinds and next steps as `sincpro_framework` publishes |

## How Sincpro does it, and why

- **One reading of any error.** `failureOf(error)` reads, in order: an `AbortError`; what the
  error declares (`failureKind`, `reason`, `retryAfter`, on itself or as a static of its class);
  the `Problem` the server sent (the same over REST, JSON-RPC and gRPC); a REST status. Screens and
  queues read `kind`, `nextStep`, `retryable`, `retryAfter`, `permanent` and `fault`.
- **Business refusals are not faults.** `expectErrors(QuoteExpired)` marks errors the business
  answers with: their outcome is `refused` and they are never reported.
- **Three chains of handlers**, as the backend's: Feature, ApplicationService and global, run
  first-registered-first. A handler returns the answer or throws to pass it on.
- **Cancelling and circuit breaking** use the same classification: an aborted call is `aborted`,
  a call refused by an open circuit says when to try again.

```mermaid
flowchart LR
    Error["any error<br/>AbortError · declared kind · Problem · HTTP status"] --> F["failureOf(error)"]
    F --> Kind["kind + nextStep"]
    Kind -->|"retryable"| Retry["queue retries after retryAfter"]
    Kind -->|"permanent"| Aside["set aside, show the reason"]
    Kind -->|"fault"| Report["reported once"]
```

## Executable example

An error that declares its kind, read by `failureOf`, and a Feature error handler that answers a
known refusal:

```ts runnable
import assert from "node:assert/strict";

import { BoundedContext, Command, failureOf, servicesWith } from "@sincpro/client-framework";

class Throttled extends Error {
  readonly failureKind = "unavailable";
  readonly retryAfter = 30;
}

const throttled = failureOf(new Throttled("slow down"));
assert.equal(throttled.kind, "unavailable");
assert.equal(throttled.retryable, true);
assert.equal(throttled.retryAfter, 30);

class PriceNotFound extends Error {}

class CommandTotal extends Command<number> {
  constructor(readonly sku: string) {
    super();
  }
}

const { Feature } = servicesWith<object>();
const sales = new BoundedContext<object>("sales");

class Total extends Feature<CommandTotal, number> {
  execute(): number {
    throw new PriceNotFound("no price");
  }
}
sales.feature(CommandTotal, Total, { name: "Total" });
sales.addFeatureErrorHandler((error) => {
  if (error instanceof PriceNotFound) return 0;
  throw error;
});

assert.equal(await sales.execute(new CommandTotal("x")), 0);
```

## Reference: error handlers

`failureOf` is in `@sincpro/client-framework/values`, and the circuit breaker in `/server`.

As the backend's, a bounded context has three chains of error handlers, run
first-registered-first. A handler returns the answer, or throws to hand the error on; the last
one's throw reaches the caller:

```ts
salesBoundedContext.addFeatureErrorHandler((error) => {
  if (error instanceof PriceNotFound) return new ResponseTotal(0); // the answer
  throw error; // the next handler, or the caller
});
salesBoundedContext.addAppServiceErrorHandler(toBusinessError);
salesBoundedContext.addGlobalErrorHandler(toProblem); // what reaches salesBoundedContext.execute or a scope

salesBoundedContext.expectErrors(QuoteExpired); // the business answering: `refused`, never reported
```

A failure is observed where it happened, before any handler runs: its span closes with its
outcome, its log line is written and, when unexpected, it is reported once. A handler decides
the answer, not whether the failure is seen; an answered one adds an `error.handled` line. A
feature handler answers wherever the Feature ran, inside an ApplicationService too; the global
chain wraps only `execute` and `scoped(...).execute`.

### What kind of failure it is

`failureOf(error)` says what any error is, in the backend's words (`FailureKind`, `NextStep`
from @sincpro/criteria), whatever raised it:

```ts
const failure = failureOf(error);
failure.kind; // "conflict", "unavailable", "domain", "unknown_outcome"…
failure.nextStep; // "refresh_and_retry", "retry_later", "authenticate", "do_not_retry"…
failure.retryable; // may sending it again succeed
failure.retryAfter; // seconds to wait first
failure.permanent; // every attempt fails the same way: set it aside
failure.fault; // the system's problem: reported
failure.aborted; // whoever asked stopped waiting
```

It reads, in order: an `AbortError`; what the error declares (`failureKind`, `reason`,
`retryAfter` — on itself or as a static of its class, as the backend's errors do); the `Problem`
the server sent, the same over REST, JSON-RPC and gRPC; a REST status. Not every wire is REST: a
JSON-RPC or gRPC transport — or another backend's adapter, such as Odoo's — makes errors that
declare their kind, with the backend's own tables:

```ts
class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
  get failureKind() {
    return kindOfJsonRpcCode(this.code); // kindOfGrpcCode, kindOfHttpStatus
  }
}
```

How an error ended a use case follows from it (`outcomeOf`):

| Outcome   | When                                                                       | Reported |
| --------- | -------------------------------------------------------------------------- | -------- |
| `ok`      | it answered                                                                | —        |
| `refused` | the caller's answer: a 4xx, a declared kind (`domain`…), or `expectErrors` | no       |
| `aborted` | whoever asked stopped waiting: an `AbortError`, a cancelled run            | no       |
| `failed`  | a fault: a bug, a 5xx, a server nobody reached                             | yes      |

`configureProcess({ outcomeOf })` replaces the process-wide rule. `reportError(error, where)`
reports what fails outside a use case — a view, a worker —, with the same rule.

### Cancelling a run

```ts
const screen = new AbortController();
const answer = salesBoundedContext.execute(new CommandQuote(3), { signal: screen.signal });
screen.abort(); // the run ends `aborted` at once; nothing is reported
```

Its Features inherit the signal, a service reads it as `this.signal`, and every request its bound
transport or generated client sends is cancelled with it — with nothing passed by hand.

### A circuit breaker

```ts
const odoo = new CircuitBreaker("odoo", { failures: 5, openFor: 30_000 });
const transport = guardedTransport(rpcTransport, odoo); // every call through the circuit
await odoo.call(() => printer.print(receipt)); // or one call; odoo.wrap(fn) for a function
```

The backend's `CircuitBreaker`, in this process's memory. After `failures` counted failures in a
row — the dependency did not answer (`unavailable`, `unknown_outcome`, `exhausted`, `internal`) —
it opens: calls fail at once with `CircuitOpen`, `unavailable` with the time left as its
`retryAfter`, so `failureOf`, a stored queue (which waits that long) and a screen already know
what to do. After `openFor`, one call tries: an answer closes it, a counted failure opens it
again. A refusal is an answer and never counts. Put it where the dependency is — the transport, an
adapter —, not in each Feature.
