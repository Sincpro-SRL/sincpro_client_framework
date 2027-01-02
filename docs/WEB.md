# Web on the client framework

The application layer lives in `@sincpro/client-framework`, and so does what a screen holds: a record, a
list and the hooks over them ([react](react.md)). @sincpro/web-framework gives what the browser draws,
and its tracing and error reporting. This page is
how a web application adopts it — a plan, not a claim that it is adopted.

| Responsibility        | Here                                                                                          | Web                                                                                  |
| --------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Application execution | `BoundedContext`, Commands, events, Features, AppServices                                     | —                                                                                    |
| Pipeline              | interceptors, `onStart` / `onCompletion` / `onFailure`                                        | What a screen shows of a run: it is running, its answer, why it failed               |
| Observability         | Tracer, ErrorReporter, Logger ports; console by default                                       | `browserTracer`, `sentryReporter` (web-framework), plugged in `main`                 |
| Context               | levels, `ContextStore`, `memoryContexts()`                                                    | `useContextValues`; a store over `sessionStorage` if it must survive a reload        |
| Events                | `Publisher`, `Subscriber`, `syncQueue`, the `MessageQueue` port                               | `syncQueue` by default; IndexedDB to work offline; `BroadcastChannel` for other tabs |
| The device            | `Connectivity`, `Preferences`, `UserNotifier`, `FileSharing` ([the device](device.md))        | `navigator.onLine`, `localStorage`, a toast, a download                              |
| Server                | `OperationTransport` and its REST / JSON-RPC adapters, generated clients, `screensOperations` | Choosing the wire, wiring the session's headers                                      |

## Startup

A production build keeps class names — a service's name is its class's, taken at registration —:
Vite's `esbuild: { keepNames: true }` (and `build.minify` left to esbuild). Next.js has no such
option, and an application on it registers with legacy decorators (`experimentalDecorators`),
which hand over no name: each registration names its service,
`@cursosBoundedContext.feature(CommandLeerCursos, { name: "LeerCursos" })`, and a Command that
travels declares `static commandName` — the README's «Names that survive a minifier».

```ts
// entrypoints/main.tsx
configureProcess({
  tracer: browserTracer({ endpoint: settings.otlp, service: "forge-web" }),
  reporter: sentryReporter(client),
  logger: { mode: import.meta.env.PROD ? "production" : "development" },
});
```

A server that renders pages (Next.js) and runs use cases while it renders traces them on its own
provider, with `openTelemetryTracer`. Built with `{ adoptActiveSpan: true }`, a use case with no
parent starts under the render's span — one trace: render → use case → API — when a context
manager is registered on the server (`NodeSDK` and `@vercel/otel` register one; with a bare
`TracerProvider`, `AsyncLocalStorageContextManager` from `@opentelemetry/context-async-hooks`).
In the browser the option changes nothing. The README's «One trace from a server render». Where
errors go to GlitchTip, `{ recordExceptions: false }` keeps a failure's message and stack out of
the traces — the README's «A failure's detail».

## Reaching the services

```ts
// domains/common/infrastructure/operations.ts — what `sincpro-client scaffold` imports
export const operations = restOperations(
  restTransport({ base: "/v1", headers: () => session() }),
);
```

Every generated client of the application is made over it; changing to JSON-RPC is changing this
line (`jsonRpcOperations({ endpoint: "/rpc", headers })`). Screens that list and edit stand on the same
operations: each generated entity says which one answers for many and which for one (`dueEntity.collection`,
`dueEntity.record`), and they are asked through `screensOperations`, so they change wire with that line too.

## Running a use case from a screen

A screen executes a bounded context's Command; the pipeline traces it, reports it and answers
through its handlers. In React there is one hook for each kind of call
(`@sincpro/client-framework/react`):

- **A command** — what runs when a person presses — is `useServiceCommand(boundedContext,
CommandX)`: it never runs on mount; after `run(new CommandX(…))` it says that it `isRunning`, its
  `answer` (typed by the class) or its `error`, and it drops the answer of a screen that closed.
- **A query** — what a screen shows — is `useServiceQuery(boundedContext, new CommandX(…), {
follows })`: the Command is the query, keyed by its bounded context, its identity and its
  values; it runs on mount, again when its values change (the answer to other values is never
  shown), when the process's context changes and when a write touches an entity it follows. Its
  `answer` is cached and shared by every screen that runs the same query.

```ts
const quote = useServiceCommand(salesBoundedContext, CommandQuote);
await quote.run(new CommandQuote(3)); // ResponseTotal; the failure, if any, in `quote.error`

const balance = useServiceQuery(membersBoundedContext, new QueryBalance(memberId), {
  follows: [payments],
});
balance.status === "ready" ? balance.answer : null; // another member starts as "loading"
```

A page rendered on a server prefetches the same Commands (`prefetchQueries`) and hydrates them
(`<HydrationBoundary state>`): the screen queries as it would in the browser, with no props.

`processListeners.onStart`, `onCompletion` and `onFailure` are where an application-wide
indicator (a toast, a progress bar) hears every run of every bounded context. A run takes an
`AbortSignal` (`execute(command, { signal })`): cancelled, it ends `aborted`, never reported, and
its requests with it — what a screen reads can be dropped with the screen; a write, once sent,
is not, since the server may have done it. `failureOf(error)` tells the screen what to do — fix
the form, sign in again, retry, refresh — whatever the wire. A `CircuitBreaker` around a
transport (`guardedTransport`) stops a screen from hammering a backend that is down.

## Which way a screen reaches the backend

One way: through the bounded context of the operation. The server answers every operation of its
contract as a use case, and the application writes a service only for what it has something to say
about — a rule, a cache, a second call, an answer with no server —, in the place it already has
([the service layer](core/service-layer.md)):

```ts
// domains/shop/services/client.ts — what «shop» can do, typed: shopClient.product.publish({ … })
import { clientOf, operations } from "../adapters/generated/client";
import "./index"; // its own services: loaded with it, so none is missing whoever asks

shopBoundedContext.extend(AnsweredByServer.of(operations)); // the server answers the rest
export const shopClient = clientOf(boundedContextOperations(shopBoundedContext));

// entrypoints/main.tsx — what the framework draws asks through the same bounded contexts
<GlobalContext operations={boundedContextOperations(shopBoundedContext, accountsBoundedContext)}>
```

| The screen…                                            | Writes                                                                                                           |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| lists, opens, edits or runs a command of a record      | `useCollection(dueEntity.collection)`, `useRecord(dueEntity.record, id)`, `record.commands.charge.run(…)`        |
| asks one operation                                     | the typed client: `shopClient.product.publish({ … })`                                                            |
| runs something of the application's own, several calls | a Command and its `Feature` or `ApplicationService`, read with `useServiceQuery` or run with `useServiceCommand` |

A Feature that asks the server uses `this.client`, or extends `AnsweredByServer` and calls
`super.execute(command)`; never the client made over its own bounded context, which would run it
again. Every operation the screens ask
needs a bounded context that answers it among those given: `AnsweredByServer.of(operations)` for
each contract is enough, and one missing is an error that names it. A `GlobalContext` given a wire
instead (`restOperations(…)`) runs each call as a use case of `screens` (`screensOperations`).

## What a ref points at

A payment, an event or a notification names its record by an entity ref
(`billing.Invoice:0192…`, `EntityRef`). A screen that shows what it points at asks the backend's
`Resolve` — a Query like any other, generated as a method of whichever bounded context publishes
it (`GET /platform/refs?refs=[…]`) —, and each record comes back through its own `Get`, under that
`Get`'s guards:

```ts
const subjects = useServiceQuery(
  platformBoundedContext,
  new QueryResolve(payments.map((one) => one.subject)),
);
// subjects.answer?.records: [{ ref, display: "F-0042", record }], in the order asked
```

`display` is what a link shows; `record` is `null` when the record is gone. Where a ref opens is
the application's: `parseEntityRef(ref)` gives its bounded context, its entity and its key. One
to 500 refs per request: with none, ask nothing.

## Events in a browser

The same `Publisher` and `Subscriber` as on a phone; what changes is the queue:

- **`syncQueue(subscriber)`** — in the call, in memory: what a single tab needs.
- **`storedQueue({ store, subscriber })`** — stored first, delivered in order and decided by
  the same verdict as on a phone. `memoryMessageStore()` in a tab; an IndexedDB
  `MessageStore` for a point of sale that works offline.
- **`BroadcastChannel`** — an adapter that also tells the other tabs; each tab's `Subscriber`
  executes the event in its own bounded contexts.
- **From the server** — with the backend's server-sent events, an entrypoint that rebuilds each
  event (`subscriber.eventTypeOf(name)`) and hands it to `subscriber.handle(event, envelope)`.

Events a backend publishes are generated types when its contract is exported with `--events`;
a screen narrows `DomainEvent` by `name`. They are registered as they are generated —
`@bc.feature(events.IssueClosed)` — and the one `Subscriber` recognizes them by name.

## Work on a schedule

A web application has no cron: a closed tab runs nothing, and Periodic Background Sync is
Chromium-only, for an installed PWA, at the browser's choosing. What looks like one is something
else:

- **Keeping a screen fresh** is the screen's — a query it reloads every so often, or polling while a
  stream is down (synthesis's execution view) —, executing a Query through its bounded context.
- **Work that must happen on time** is the backend's `Crons`; the web hears its result as an
  event or reads it.

So a web module has no `entrypoints/cron/`. When a web application needs scheduled work of its
own, a cron registry and a `Scheduler` port come to the client framework.

## Adoption order

1. Depend on a published release; never a local link or a version written by hand.
2. Plug the tracer, the reporter and the logger once, in `main`.
3. Write each bounded context's Commands and services; inject the generated client.
4. Run each use case from its screen — `useServiceQuery` for what it shows, `useServiceCommand`
   for what a person presses —, and give the provider the bounded contexts' operations, so what the framework draws takes the
   [same way](#which-way-a-screen-reaches-the-backend).
5. Start with `syncQueue`; add a durable or cross-tab queue when a screen needs it.

See the [shared vocabulary](UBIQUITOUS_LANGUAGE.md), [MOBILE.md](MOBILE.md) and the
[README](../README.md).
