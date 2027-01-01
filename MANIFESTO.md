# Manifesto

> **@sincpro/client-framework is the client side of
> [sincpro_framework](https://github.com/Sincpro-SRL/sincpro_framework), for every platform:
> where a client's logic lives, how every use case is traced and reported, how an application is
> made of domains, how it talks to a service through a client generated from that service's contract,
> and what a screen holds of a record and of a list. It draws nothing and knows no platform.**

This is the founding statement of the repository: what it is responsible for, what it is not,
how it is composed and where it is going. Every change is measured against it. If a change needs
something this page does not say, change this page first, and say why.

## Why it exists

Sincpro builds business software with one backend framework and several clients: the web
([@sincpro/web-framework](https://github.com/Sincpro-SRL/sincpro_web_framework)), mobile
([@sincpro/mobile](https://github.com/Sincpro-SRL/sincpro_mobile)), server-side renders, scripts,
tests. Each one was growing the same core on its own — mobile wrote `Feature` and
`ApplicationService` with interceptors; the web wrote the transport, the entities and the
generator from the contract — and a use case written for one could not run on the other.

The backend already answers how a use case is written, traced and reported. This package gives
every client the same answer, once: **a Feature written here runs in a browser, on a phone, in a
server-side render, in a script and in a test, unchanged.**

And it serves many projects, not one. Each application chooses its shape — a single-page app, a
server render, both in one, a phone, a script —, its shell, its bundler and its style; this
package fixes only how a use case is written, run and observed, so every one of them is built
the same way underneath and read the same way when something goes wrong.

## What it is responsible for

1. **Services.** A `Feature` executes a registered Command through `execute(dto)`;
   an `ApplicationService` composes its context's Features through `featureBus`, never another
   ApplicationService. Dependencies are typed attributes supplied by the bounded context. A
   service's name — what its span, its logs and its reports say — survives any build: where a
   bundler renames classes, its registration gives it (`{ name }`). A use case that only asks the
   server is already written (`AnsweredByServer`), one per operation of a contract, and an
   application writes its own in the place it has.
2. **Execution.** Every Command and event enters one execution pipeline, defined here: context,
   chain, span, log lines, outcome, report, error handlers — not handwritten by each service. An
   application changes it from outside through its extension points, as the backend's
   `bus_pipeline`: interceptors control a run (look, veto, adjust, answer); listeners hear it
   start, answer or fail, and never change it; an extension wires a component in one place.
3. **Observability, as ports.** `Tracer`, `ErrorReporter` and `Logger` are the contracts: one span per use
   case, named `<bounded context>/<Service>`; the unexpected reported
   with its trace id; what the server already explained (a validation, a conflict), or what a
   bounded context declares expected, not reported.
   The platform plugs the implementation — OpenTelemetry, GlitchTip, a queue on the phone, memory
   in a test — once, for the process (`configureProcess`). One trace crosses the platforms: a run
   carries its `traceparent` to the server, and where the platform holds a span of its own — a
   server render's request — a run can start under it (`adoptActiveSpan`), so a page, its reads
   and what the backend did are one tree. Structured logs are tagged by layer
   (infrastructure, adapter, bounded context, ApplicationService, Feature) and by execution;
   console filtering never controls another sink's delivery.
4. **Context.** The levels a call sees — the process, its bounded context, a scope — read once
   where a gesture starts and inherited by everything it runs, and what travels to the server with
   it (`traceparent`, `sincpro-context`). Where the values live is a port (`ContextStore`) each
   platform implements with its own technology; the execution is carried by each call, never kept
   in a global stack: two calls at once never mix their parents.
5. **Bounded contexts.** Set up like the backend's — its dependencies (`addDependency`), its
   Features and ApplicationServices, registered for class DTOs — and called as
   `projectBoundedContext.execute(new Command(...))`. The bounded context is the bus. An application is the set
   of bounded contexts it loads; they never import each other's insides.
6. **The client.** The `OperationTransport` port — an operation called by who it is, over any
   wire — with its REST and JSON-RPC adapters (a platform adds gRPC or its own); the `Transport`
   port and its implementations (REST, memory), `entity()` for the frontend model and
   `records()` for its typed queries, commands and answers, the service's client contract, model definitions read once from
   the server and the server's `Problem`; which records were chosen (`Selection`) and a step run
   once per record with one outcome each (`runBatch`, the backend's `BatchResult`).
7. **The values of the wire.** How every value travels, as the backend writes it — a decimal as
   text, a money with its currency, a day that is never an instant, bytes tagged, ids as UUID v7 —
   and the exact arithmetic a client needs on them (`Decimal`, `Money`). Only the wire form and
   what follows from it: showing a value to a person is each platform's.
8. **The generator.** From a service's client contract to each domain's types, client and
   entities — and its domain events when the contract carries them —, generated as types,
   never edited, and as platform-neutral as everything else here.
9. **Testing.** An in-memory transport, tracer and reporter, so a use case is proven in Node with
   nothing else.
10. **The command core (`./core`).** The single model matching the backend's application
    abstractions: class DTOs and Responses, a bounded context that is a bus, Features and
    ApplicationServices registered for DTO classes, attribute-injected dependencies and a
    feature bus for composition, domain events as the input of a use case, replacements,
    and the backend's error handlers — global, feature and application service — with the
    errors a bounded context expects. The internal engine uses
    the injected process ports. Remote clients and mapping remain distinct.
11. **Event-driven, as ports (`event_driven`).** How every platform publishes domain events and
    subscribes to them the same way: the envelope that travels beside an event (its flow and
    its cause), how a Command and an event are written and read (each its own way), the
    `MessageQueue` and `Subscribes` ports, a `Publisher` a Feature holds, the `Subscriber` — the
    queue's composite entrypoint: its event handlers and the buses added to it, Commands
    consumed only when declared —, the queue that
    delivers in the call, and the stored queue's rules over a `MessageStore` the platform plugs.
    The guidelines, the rules and the contracts are here; where events are kept is the
    platform's.
12. **Resilience.** What a failure is (`failureOf`, the backend's kinds on every wire) and the
    backend's circuit breaker, guarding any transport or adapter.
13. **The device.** What a use case asks of it where the platforms are near enough: whether there is
    internet, telling a person, what they chose there, giving them a file.
14. **What a screen holds.** A record with its draft and its conflicts, a list with its pages and its
    groups, a question that is kept until somebody writes what it read — with nobody drawing them
    (`./records`), and as React hooks (`./react`).
15. **How the parts of an application join.** Modules, places another one adds to, and actions on a
    record, each a value.

## What it is not

- **Not a UI.** No components, no styles: drawing belongs to @sincpro/web-framework on the web and to
  @sincpro/mobile on a phone. Its hooks hold a state and draw nothing, in an entry of their own.
- **Not a shell, a router or a window manager.** Where things open is the platform's.
- **Not one store of the whole application.** Each record and each list holds its own state, and a
  question's answer is a copy of the server's. The context is no store either: a handful of values every
  use case runs with — the tenant, the company — kept wherever the platform says.
- **Not offline storage.** SQLite on a phone or IndexedDB in a point of sale are platform
  adapters.
- **Not a port for everything.** Where two platforms are far apart — a local database, a printer —,
  joining them fits neither: each has its own, in its repository.
- **Not a telemetry or error-tracking SDK.** It defines the ports and calls them. For the
  common vendors it offers optional adapters (`./opentelemetry`, `./sentry`) that wrap what the
  application built — its provider, its client, with its endpoint and its DSN. It initialises
  nothing and registers nothing global; an application that does not import them installs
  nothing and ships nothing, and without a tracer or a reporter everything runs the same.
- **Not where application-specific business rules live.** The package supplies execution
  abstractions; a registered use case may delegate to a server or use a local domain. A remote
  adapter does not authorize reimplementing the server's rules.
- **Not a broker, nor where messages are kept.** How a message is carried is here — the ports, the
  envelope, the queue in the call and the stored one, with when it waits, when it is sent again and when
  it is set aside —, so web and mobile do it alike. Keeping it, telling other tabs and a server's broker
  are the platform's, behind `MessageStore` and `MessageQueue`.

## What we believe

1. **Platform-neutral, or it does not go in.** It runs on Node, in a browser and on React Native.
   What it needs from a platform it asks through a port, never by reaching for it. The build
   enforces it.
2. **The backend's words.** Bounded context, Feature, ApplicationService, dependencies, context,
   process, the span name — the same as sincpro_framework, so whoever knows the backend already
   knows the client.
3. **Nothing escapes execution.** Reusing a use case means dispatching its Command through the
   bounded context or feature bus. Directly constructing and calling a service bypasses its
   execution context and instrumentation. What a client asks its server is a use case too: a
   generated client, a list and a form go through their bounded context
   (`boundedContextOperations`), where an application's rules are.
4. **Context travels with the call.** Never in a global stack: clients run many things at once.
5. **A port where there are two implementations, a class where there is one.** `Transport` has
   REST and memory; `Tracer` has a platform's and a test's; `ContextStore` has the browser's, the
   phone's and memory.
6. **Generated, never edited.** Applications extend by composition; regenerating never loses
   work.
7. **Authority is explicit.** A generated client reads the server's model and refusal and never
   authorizes duplicating server rules. A local domain can own local rules; synchronization and
   conflict policy are separate from command delivery.
8. **Small, and paid for only when used.** No side effects at import, tree-shakable, and no
   dependency it can avoid.
9. **Grow by evidence.** Nothing before its second use; every change ships with a test that fails
   without it.
10. **Grow without breaking.** A new capability arrives as an option, never as a change to what
    exists. Every form keeps working — standard decorators, legacy decorators, the plain call —
    on every platform and in every rendering: a single-page app, a server render, a phone. An
    application upgrades by changing a version number; nothing is deprecated to make room.

## How it is composed

```text
@sincpro/criteria           the contract with the server: Criteria, Meta, Page, Problem
        ▲
@sincpro/client-framework   this package — platform-neutral
        │   BoundedContext · Command · Feature · ApplicationService · execution
        │   the process · the context · Tracer, ErrorReporter, Logger and ContextStore ports
        │   Transport · entity() · client contract · model definitions · ids
        │   a record · a list · kept questions · modules and actions · React hooks, apart
        │   the generator · in-memory doubles for tests
        ▲
@sincpro/web-framework      the web: components on @sincpro/web-ui, the shell on
                            @sincpro/web-composer, the browser's tracing and error reporting
@sincpro/mobile             mobile: the React Native shell, SQLite, its queue, its exporter
```

Dependencies point down only. This package knows nothing above it.

**What goes where.** client-framework + web-framework is to a web application what
sincpro_framework is to a backend; client-framework + @sincpro/mobile, the same for a phone. What
works the same on every platform lives here, whole. What a platform does with a technology of its own
is a port here, with its rules and an adapter in memory, and that platform gives the adapter — when the
platforms do it near enough the same. What is far apart, and what only one needs, is that platform's. An
application's business is the application's. Nothing is replicated, and nothing is forced together: a
phone's SQLite domain stays the phone's.

## Where it stands

**The application layer is the backend's.** A bounded context executes class Commands through
one pipeline — context, span, log lines, outcome, report — with its dependencies injected,
its ApplicationServices composing Features through `featureBus`, and the backend's error
handlers: a failure is observed where it happened, then answered or handed on. Screen requests
and scaffolded applications run through the same pipeline.

**Observability is ports, plugged once.** Tracing, error reporting and logging are ports the
process configures; the console is the default log engine, OpenTelemetry and Sentry optional
entries that wrap what the application built. The application layer imports no logger: a
bounded context has its own, and a run hands `this.logger`, bound to its execution; only the
infrastructure and the adapters have a predefined one.

**The client and the generator read the backend's contract.** Types per model, operation and —
when the contract is exported with them — domain event; a client whose methods call each
operation by who it is, over the `OperationTransport` the application injects — REST, JSON-RPC,
a platform's gRPC —; the entities screens use. What is generated is types, never classes, and
never names a wire: the contract's bindings are data, read by the adapter of each wire.

**The package is laid out as an application is.** `src/domains/<domain>/` with `domain/`, `adapters/`,
`services/`, `infrastructure/` and `entrypoints/`, only those it needs; each domain knows only the ones
below it, by their door, and the build holds it.

**The pipeline is the core's, and open.** The flow of a run is defined once; interceptors,
listeners and extensions change or hear it from outside, without touching a service.

**Events travel the same way on every platform.** A Feature publishes through a `Publisher`;
a `Subscriber` executes the event in every bounded context that hears it, in the same flow
(`correlationId`, caused by the run that published it). In the call (`syncQueue`), or stored
first and delivered by the backend's store-and-forward rules (`storedQueue`) over the
`MessageStore` each platform plugs — a SQLite table, IndexedDB, memory.

**A failure means the same thing everywhere.** `failureOf` reads any error — whatever the wire,
whatever backend — in the backend's kinds and next steps; retrying, setting aside, reporting and
a screen's answer follow from it. A run can be cancelled, and its requests with it. The
backend's circuit breaker guards any transport.

**A server render is one more client.** It runs the same use cases through the same pipeline;
its runs keep the names their registrations give, and nest under the request the server traces
when the application opts in. Nothing here knows which renderer, router or framework drew the
page.

**Consumers have a guide.** The `sincpro-client-framework` skill says, for an application and for
a platform's framework, what goes where and how each thing is done.

**Next:** web and mobile adopt it in their own releases — mobile's SQLite `MessageStore` and gRPC or
JSON-RPC wire, web's in-memory or IndexedDB store and its hooks —, declaring this package as a
peer dependency; events from the server live, with the backend's server-sent events; generated
readers that validate and convert what arrives, when a use needs them.

## How we decide

This page is the yardstick. A piece that serves nothing here does not go in. A piece this page
forbids does not go in either. To change what this page says, change the page first — in the
open, with the reason.

Open source, under the [MIT license](LICENSE).
