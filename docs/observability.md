# Observability

Every run of a use case is traced, logged and, when it fails unexpectedly, reported, with the same
keys `sincpro_framework` uses (`release`, `tenant`, `sincpro.context`, `sincpro.use_case`). The
platform plugs its tracer, error reporter and logger once with `configureProcess`; each request a
bound transport sends carries `traceparent`, so the backend continues the same trace.

## The problem: a click nobody can follow

A user reports "the invoice did not save". The browser console shows nothing, the backend log has
a request with no link to the click, Sentry has an error from another release, and the mobile app
logs in a different format. Following one action from the tap to the database needs four tools
and luck.

## The engineering concept

- **Distributed tracing** with [W3C Trace Context](https://www.w3.org/TR/trace-context/): a
  `traceparent` header carries the trace across processes, so the browser's span is the parent of
  the backend's.
- **[OpenTelemetry](https://opentelemetry.io/docs/concepts/signals/)**: one vendor-neutral model for
  traces, logs and metrics.
- **Correlated logs and errors**: every log record and error report carries the trace and the
  release, so the three signals join on the same ids.

## How the industry solves it, and the alternatives

| Approach                               | How                                                                                                 | Trade-off                                                                         |
| -------------------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `console.log` + an error tracker       | Ad hoc logs, Sentry for crashes                                                                     | No link between a click and the server                                            |
| OpenTelemetry web auto-instrumentation | Spans for `fetch`, document load                                                                    | Sees requests, not use cases; its own trace for each `fetch`                      |
| Vendor SDK only (Sentry, Datadog RUM)  | The vendor's model                                                                                  | Locked to one vendor                                                              |
| Sincpro                                | One span per use case, the app's own OpenTelemetry provider and Sentry client plugged through ports | Use-case level traces joined to the backend; no vendor initialized by the package |

## How Sincpro does it, and why

- **A span per use case.** Each execution opens `<bounded context>/<Service>`; an
  ApplicationService's Features are its children on the same trace.
- **Identity, not guesses.** Every span, log record and report says `release`
  (`<name>:<version>`, the backend's `APP_RELEASE`) and, when there is one, `tenant`.
- **The trace reaches the wire through the transport.** A bound transport (`restTransport`,
  `restOperations`, `jsonRpcOperations`, a generated client) sends `traceparent` and
  `sincpro-context` with each request; no OpenTelemetry context manager is needed.
- **Observing never changes the answer.** A tracer, reporter or logger that fails is ignored.
- **The package initializes nothing.** The vendor entries wrap what the application built; they
  read no environment and register nothing global.

```mermaid
flowchart LR
    Click["click"] --> UC["span shop/Pay"]
    UC --> F["span shop/Total (child)"]
    UC -->|"traceparent"| BE["backend span billing/IssueInvoice"]
    UC --> Log["log records: release, tenant, trace"]
    UC -->|"unexpected failure"| Report["error report"]
```

## Executable example

The memory tracer (a real implementation of the port, from `@sincpro/client-framework/testing`)
records the spans a run opens:

```ts runnable
import assert from "node:assert/strict";

import {
  BoundedContext,
  Command,
  configureProcess,
  servicesWith,
} from "@sincpro/client-framework";
import { memoryTracer } from "@sincpro/client-framework/testing";

const tracer = memoryTracer();
configureProcess({ tracer, identity: { release: "shop-web:1.4.0" } });

class CommandTotal extends Command<number> {
  constructor(readonly quantity: number) {
    super();
  }
}
class CommandQuote extends Command<number> {
  constructor(readonly quantity: number) {
    super();
  }
}

const { Feature, ApplicationService } = servicesWith<object>();
const shop = new BoundedContext<object>("shop");

class Total extends Feature<CommandTotal, number> {
  execute(command: CommandTotal): number {
    return command.quantity * 10;
  }
}
shop.feature(CommandTotal, Total, { name: "Total" });

class Quote extends ApplicationService<CommandQuote, number> {
  execute(command: CommandQuote): Promise<number> {
    return this.featureBus.execute(new CommandTotal(command.quantity));
  }
}
shop.appService(CommandQuote, Quote, { name: "Quote" });

assert.equal(await shop.execute(new CommandQuote(3)), 30);
const service = tracer.spans.find((span) => span.name === "shop/Quote");
const feature = tracer.spans.find((span) => span.name === "shop/Total");
assert.ok(service && feature);
assert.equal(feature.parentSpanId, service.spanId);
assert.equal(feature.traceId, service.traceId);

configureProcess({});
```

## Reference: configuring the process

From `@sincpro/client-framework/observability`; `configureProcess` and `configureLogger`, from `/core`.

The platform plugs the implementations once, at startup; nothing breaks without them:

```ts
import { configureProcess } from "@sincpro/client-framework";
import { memoryContexts } from "@sincpro/client-framework/context";
import { openTelemetryTracer } from "@sincpro/client-framework/opentelemetry";
import { sentryReporter } from "@sincpro/client-framework/sentry";

configureProcess({
  identity: { release: "forge-web:1.4.0" }, // + tenant, when the deployment serves one
  timeZone: { keys: ["timezone"] }, // where a run's zone is read from — the backend's key, the default
  tracer: openTelemetryTracer(provider.getTracer("forge-web")), // the app's provider
  reporter: sentryReporter(client), // the app's Sentry or GlitchTip client
  logger: { mode: production ? "production" : "development" },
  context: memoryContexts(),
});
```

Every execution opens a span `<bounded context>/<Service>`; an ApplicationService's Features
are its children, on the same trace. Each span, log record and report says who was running, with
sincpro_framework's keys: `release` (`<name>:<version>`, the backend's `APP_RELEASE`) and, when
there is one, `tenant` — the run's context's, else the deployment's. `processIdentity()` gives
`release`, `serviceName` and `serviceVersion` (read out of the release with the backend's rules)
to a platform's tracer resource and log labels; nothing else of the context is copied. A logger or
a reporter of your own is given who it ran for (`record.tenant`, `record.userId`), and names it as
everybody does, so its lines are found beside the server's: `{ [TENANT]: record.tenant, [USER_ID]:
record.userId }`. A dependency that says it can be bound — a generated
client, or one of the framework's transports (`restTransport`, `restOperations`,
`jsonRpcOperations`, `guardedTransport`; `bindableTransport`/`bindableOperations` for a
platform's own) — is bound to the run, so each request carries `traceparent` (and `tracestate`)
and `sincpro-context` — the backend continues the trace. Nothing is guessed from a method's
name: an application's own object (an Odoo client with a `call`) reaches its use cases as it is. A tracer, reporter or logger that fails is
ignored: telling about a use case never changes its answer.

The vendor entries wrap what the application built — they initialize nothing, read no
environment and register nothing global. No context manager is needed: the trace reaches the
wire through the transport. On the web, leave the backend's origin out of OpenTelemetry's
automatic `fetch` instrumentation (`ignoreUrls`), or it writes a `traceparent` of a trace of its
own over this one.

### One trace from a server render

A run's parent is the run above it, or the message it continues — never what is active in
OpenTelemetry's context —, so a use case with neither starts a trace of its own. A server that
renders pages (Next.js) keeps a span of its own active while it renders; to have the use cases
the render runs start under it — one trace: render → use case → API —, opt in:

```ts
import { context } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";

// once, where the server registers its provider — NodeSDK and @vercel/otel already do this
context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());

configureProcess({
  tracer: openTelemetryTracer(provider.getTracer("forge-web"), { adoptActiveSpan: true }),
});
```

- **Only a run with no parent reads the active span.** A Feature under its ApplicationService, a
  bounded context injected into a run, a run continuing a delivered message keep the parent they
  are given — the active span is never mixed in —, and the framework never makes its own spans
  active, so two renders at once never take each other's use cases. It is the backend's rule at
  its root: sincpro_framework's use case is a child of the span active in its process.
- **It reads what the application registered, and registers nothing.** On Node that is a context
  manager: `NodeSDK` and `@vercel/otel` register one; a bare `TracerProvider` does not, and then
  the application registers `AsyncLocalStorageContextManager` itself, as above. Without one the
  active context is the root and the option changes nothing.
- **In a browser it is harmless.** With no context manager registered (`browserTracer` registers
  none) every root run starts its own trace, as without the option.
- **Off by default.** `openTelemetryTracer(tracer)` behaves as it always has.

### A failure's detail: in the trace, or in the error tracker

A failed run's span carries its exception — an `exception` event with its type, message and stack
— and its message as the status. Where errors go to an error tracker with their trace id
(GlitchTip, through `sentryReporter`), keep the detail there:

```ts
openTelemetryTracer(provider.getTracer("forge-web"), { recordExceptions: false });
```

The failed span still says what failed — `error.type`, `sincpro.outcome`, `sincpro.fault` and an
ERROR status —, and the error tracker holds the message and the stack under its access rules, not
every backend that stores traces: in an ERP a failure's message can name a customer or an amount.
OpenTelemetry, too, moves away from exceptions as span events (2026). Default `true`: a span keeps
its exception, as it always has.

### Logging

The application layer imports no logger. Two are predefined, for the code around the use cases:

```ts
import { logger, loggerAdapter } from "@sincpro/client-framework/observability";

logger.info("Database opened"); // infrastructure — the global logger
loggerAdapter.warn("Printer is slow", { ms: 900 }); // an adapter
salesBoundedContext.logger.info("Catalog preloaded"); // a bounded context, outside a use case
this.logger.info("Totalling"); // inside a Feature or ApplicationService
```

| Logger                       | Layer                 | Each line carries                              |
| ---------------------------- | --------------------- | ---------------------------------------------- |
| `logger`                     | `infrastructure`      | —                                              |
| `loggerAdapter`              | `adapter`             | the run, when injected as a dependency         |
| `salesBoundedContext.logger` | `bounded_context`     | its bounded context                            |
| `this.logger`, Feature       | `feature`             | bounded context, use case, execution and trace |
| `this.logger`, AppService    | `application_service` | the same                                       |

`this.logger` keeps its run across awaits and concurrent calls, without a global stack. An
adapter that imports `loggerAdapter` at module level writes without the run; inject it
(`salesBoundedContext.addDependency("log", loggerAdapter)`) or pass `this.logger` when a line must carry it.

One configuration, two doors — `configureProcess({ logger })` replaces every process port,
`configureLogger(...)` only logging (an in-app debug switch):

```ts
configureLogger({ mode: "development", level: "info", layers: { adapter: false } }); // the console
configureLogger({ mode: "production" }); // the console, silent
configureLogger({ engine: combineLoggers(consoleLogger({ mode }), lokiLogger) }); // other sinks
configureLogger({ engine: false }); // no logs

// Which INFO and DEBUG lines speak — by level, layer and bounded context; WARN and ERROR always.
// Spans are never filtered: a quiet line still has its span.
const production = {
  level: "info",
  layers: { adapter: false },
  boundedContexts: { common: false },
};
configureLogger({
  engine: filteredLogger(combineLoggers(consoleSink, lokiSink), () =>
    debugging ? {} : production,
  ),
});
```

The console is the default engine. In production it is silent; in development it prints
everything, and `level` and `layers` hide only INFO/DEBUG. A supplied `engine` owns its own
policy, and each sink of `combineLoggers` keeps its own — the console's silence never silences
another. Every execution writes `execution.started` (DEBUG) and `execution.finished` with its
outcome and duration (INFO, also when refused or aborted; ERROR when failed). No line carries a
DTO, a result, an error body or the session's context unless the author writes it. Delivery,
buffering and credentials (Loki, a phone's queue) are the platform's.

In development each record is one line for a person — time, level, layer, use case, message, its
attributes as `key=value`, and the run's short id — never the record object after it:

```text
10:20:30.045 DEBUG [feature] ▶ shop.Pay #0193a1
10:20:30.051 INFO  [feature] shop.Pay Paying order=A-1 note="two words" #0193a1
10:20:30.057 INFO  [feature] ✔ shop.Pay 12ms #0193a1
10:20:31.002 INFO  [feature] ✖ shop.Pay refused: domain 3ms #0193b7
10:20:32.118 ERROR [feature] ✖ shop.Pay TypeError: card is undefined 4ms #0193c2   + the Error, with its stack
```

An unexpected failure also prints its `Error`, so LogBox, Expo's terminal and a browser show its
code frame. `consoleLogger({ mode, colors })` colors the lines of the levels named (`true`: every
one) with ANSI codes: the platform knows where its console renders them — a terminal does, React
Native's LogBox (WARN and ERROR in the app) does not. `prettyLine(record)` is the same line, for a
sink of one's own.
