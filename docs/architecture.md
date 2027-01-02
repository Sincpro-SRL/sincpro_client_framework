# Architecture

## What this package is for

Sincpro builds for the web, for a phone, for a desktop and for scripts. What all of them need is written
here once, and each one is free in what it does better:

- **What works the same everywhere lives here, whole**: how a use case is written, run and traced, how
  an event travels, what a failure is, the client of a service.
- **What the platforms do near enough the same, each with a technology of its own, is a port here, with
  its rules**, and each gives its adapter. A stored message is kept in SQLite on a phone and in IndexedDB
  in a browser; the rules of when it is sent again are the same for both.
- **What they do far apart is each one's, in its own repository.** A phone's local database has no
  counterpart in a browser that asks its server, so nothing here joins them.

So this package knows no platform: no DOM, no Expo, no SQLite. The web and the phone know it. React is not a
platform, and only one domain knows it, behind an entry of its own.

## Why it matters

- **A rule is corrected in one place.** Three copies of «send it again without doing it twice» are three
  behaviours, and one of them charges a customer twice.
- **A platform changes its technology without touching a use case.** The adapter changes; the port does
  not.
- **A use case is proved without a browser or a phone**, in milliseconds, with the adapters in memory.
- **Whoever arrives knows where to look.** The tree says what a piece is, its level and what may know it.

## Which architecture it follows

Several, each where it solves something. None is a name for the whole:

| Architecture                                                                              | Where it is                                                                                                |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| [Ports and adapters](https://alistair.cockburn.us/hexagonal-architecture/) (hexagonal)    | Each domain: the port in its `domain/`, an adapter for everywhere in its `adapters/`, a platform's outside |
| [DDD](https://www.domainlanguage.com/ddd/): bounded contexts, an application layer        | `use_cases`: a `BoundedContext` is a bus of its use cases, with what they count on                         |
| [Commands apart from queries](https://martinfowler.com/bliki/CommandQuerySeparation.html) | `Command` and `Query`: what only reads may be asked again, and never writes                                |
| [Event-driven](https://martinfowler.com/articles/201701-event-driven.html)                | `event_driven`: facts published and heard, delivered at once or stored first                               |
| MVVM, or [Presentation Model](https://martinfowler.com/eaaDev/PresentationModel.html)     | `collections` and `records`: a session is the view model, with nobody drawing it; `screens` follows it     |
| MVC                                                                                       | The structure is the model and the use case the controller; the view is each platform's                    |
| Plug-ins, with contribution points                                                        | `composition`: a module adds to another's place, and neither imports the other                             |

What someone who comes from MVC or MVVM finds, piece by piece, is in
[the levels](levels.md#mvc-mvvm).

## The domains

The package is laid out as it asks an application to be: each piece in its domain, each domain with only
the layers it needs.

```text
src/
  domains/<domain>/
    domain/          the port, the types and the rules
    adapters/        what implements a port on every platform, and each vendor's optional one
    services/        what uses them
    infrastructure/  what lives in the process: its context, its tracer, its change feed
    entrypoints/     the door: index.ts, for applications; internal.ts, for the other domains
  entrypoints/       the package's own entries
```

| Domain          | Door                 | [Level](levels.md) | What it is                                                                                     |
| --------------- | -------------------- | ------------------ | ---------------------------------------------------------------------------------------------- |
| `common`        | `/values`            | 0                  | The values of the wire: money, decimals, days, ids — and what kind of failure an error is      |
| `contracts`     | `/contracts`         | 0                  | What a datum is — its fields, typed — and what a server publishes: its operations, a selection |
| `fields`        | `/fields`            | 0                  | What a field of a record is, where it is and how it reads                                      |
| `context`       | `/context`           | 2                  | What a use case runs with — the tenant, the user, the language — and what a run is             |
| `observability` | `/observability`     | 2                  | Spans, reports and lines                                                                       |
| `use_cases`     | `/core`              | 2                  | Commands, Features, ApplicationServices, bounded contexts, the pipeline, the process           |
| `event_driven`  | `/events`            | 2                  | Domain events and Commands that travel: publisher, subscriber, queues                          |
| `server`        | `/server`            | 2                  | Who answers: the wires, the typed client, what changed, retries, the circuit breaker           |
| `device`        | `/device`            | 2                  | Whether there is internet, telling a person, their preferences, giving them a file             |
| `queries`       | `/queries`           | 2                  | A question that is kept until somebody writes what it read                                     |
| `files`         | `/files`             | 2                  | A file on its way, and why it was not taken                                                    |
| `sources`       | `/sources`           | 3                  | Who has the rows when no server does: a file, another thread, rows made of others              |
| `collections`   | `/collections`       | 3                  | Many data: who answers, pages, groups, totals, the ones chosen                                 |
| `records`       | `/records`           | 3                  | One: who reads and stores it, its draft, its conflict, its lines, its history                  |
| `conversations` | `/conversations`     | 3                  | What is said about a record, and a person's conversations                                      |
| `entities`      | `/entities`          | 5                  | A name for a collection, a record and a conversation, and the reference to one of them         |
| `composition`   | `/composition`       | 6                  | Modules, places another module adds to, actions on a record                                    |
| `screens`       | `/react`, `/screens` | —                  | What a screen holds of all of it, in React: the only one that knows it                         |
| `codegen`       | `/codegen`           | —                  | The generator and its CLI: it writes an application's files, and no application runs it        |

They know each other in one direction:

```mermaid
flowchart BT
    contracts --> common
    context --> common
    observability --> context
    device --> observability
    fields --> contracts
    use_cases --> contracts
    use_cases --> observability
    event_driven --> use_cases
    server --> use_cases
    queries --> server
    files --> server
    files --> fields
    records --> queries
    records --> files
    sources --> server
    collections --> sources
    collections --> fields
    conversations --> files
    entities --> collections
    entities --> records
    entities --> conversations
    composition --> entities
    screens --> composition
    codegen --> contracts
```

`event_driven` and `server` do not know each other: who carries a fact and who answers a question are two
things. Neither do `collections`, `records` and `conversations`, and none of the three knows what an entity is. The build
holds all of this (`tests/architecture.test.ts`): a domain is entered by its door, no layer knows one that stands on it,
and nothing goes round in a circle.

## The ports, and who implements them

| Port                               | What it asks                          | Comes with                                             | A platform's                                           |
| ---------------------------------- | ------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------ |
| `ContextStore` · `context`         | Where the values of a run live        | memory                                                 | what survives a reload or a restart, when it is needed |
| `Tracer` · `observability`         | Opens a span for each run             | memory, OpenTelemetry                                  | the web's `browserTracer`; the phone's exporter        |
| `ErrorReporter` · `observability`  | Tells what nobody expected            | memory, Sentry                                         | the client each one builds                             |
| `Logger` · `observability`         | Takes the lines                       | console, memory                                        | the phone's, that sends them later                     |
| `MessageQueue` · `event_driven`    | Carries an event or a Command         | `syncQueue`, in the call; `storedQueue`, stored first  | —                                                      |
| `MessageStore` · `event_driven`    | Keeps a message until it is delivered | memory                                                 | the phone's, in SQLite                                 |
| `OperationTransport` · `contracts` | Answers an operation by who it is     | REST, JSON-RPC, a bounded context                      | another wire: gRPC                                     |
| `Source` · `@sincpro/criteria`     | Answers a question about many data    | rows in hand, in the same package                      | a table of the device, an analytical engine            |
| `Transport` · `server`             | Moves a page, a record, a file        | REST over `fetch`, memory                              | —                                                      |
| `Network` · `device`               | Says whether there is a network       | memory                                                 | `navigator.onLine`; the system's                       |
| `PreferenceStore` · `device`       | Keeps what a person chose here        | memory                                                 | `localStorage`; a table                                |
| `UserNotifier` · `device`          | Tells a person something              | memory                                                 | a toast; the phone's notice                            |
| `FileSharing` · `device`           | Gives a person a file                 | memory                                                 | a download; the share sheet                            |
| `NoticeStream` · `server`          | Hears what changed on the server      | server-sent events, over the `EventSource` it is given | the `EventSource` of each one                          |

A collection and a record ask for no port. Who answers them is said in their definition, one function for each thing
that can be done — `search`, `get`, `save` —, and each calls a use case, a client, or nothing at all
([many data](records/collections.md), [one](records/records.md)).

## Where a new piece goes

1. **Does it work the same on every platform?** It lives here, whole, in the domain it is about.
2. **Do the platforms do it near enough the same, each with a technology of its own?** The port, its
   rules and an adapter in memory live here; each platform writes its adapter.
3. **Are they far apart, or does only one need it?** Each has it in its own repository. A port that joins
   what is not alike fits neither, and every use case pays for it.
4. **Is it a business's?** It is the application's.

Near or far is told by the use case: if it would be written with the same words on both, they are near.

| What                                                           | Where            | Why                                                                          |
| -------------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------- |
| Whether there is internet, a notice, a preference, a file      | Here             | The same question and the same rule; only the last line changes              |
| A local database: its transactions, its replica, its conflicts | The phone's      | It is SQLite, and a browser that asks its server has nothing like it         |
| Work that wakes a closed application                           | The phone's      | A browser wakes nothing                                                      |
| Printing                                                       | Each has its own | A phone sends an image to a device over Bluetooth; a browser prints the page |
| Credentials, the device's permissions, its location            | The phone's      | Only the phone uses them                                                     |

An application that needs one of those in both declares a port of its own, in its `domain/`, in the
words of its business.

A new domain says in `tests/architecture.test.ts` which ones it knows.

## An application's layout

An application is laid out as a sincpro_framework service is — the entrypoints call the bus, the
bus runs the use cases, the use cases use the adapters:

```text
src/
  entrypoints/main.ts(x)               configureProcess, the stored queue
  entrypoints/queue/                   the Subscriber (framework.ts) and its event handlers
  domains/
    common/infrastructure/operations.ts  export const operations — the wire every client uses
    <bounded context>/
      domain/                          local Commands, Responses, DomainEvents, value rules
        generated/                       sincpro-client generate: models, commands, events — never edited
      adapters/                        repositories, printers, other systems
        generated/                       sincpro-client generate: the client and the entities
      services/                        the use cases, one folder per aggregate or entity
        <aggregate>/                     sale_order/: its Features and ApplicationServices
          confirm-quotation.feature.ts
          <entity of the aggregate>/     payments/: a related entity with use cases of its own
            register-payment.feature.ts
            reconcile-payments.app-service.ts
        index.ts                         exports each use case's Command and Response
      infrastructure/
        dependencies.ts                  <Context>Dependencies and registerDependencies
        framework.ts                     servicesWith<…>() bases, and <context>BoundedContext
      entrypoints/                     the only way in: they translate, they decide nothing
        index.ts                         the door: <context>BoundedContext and its Commands — exports only
        react.ts                         web: what other contexts and faces embed — exports only
        <face>/                          web: what one face (admin, sitio, portal) draws — its main components
        queue/                           the bus's event handlers: event → Command → bus
        cron/                            mobile only — its scheduler: tick → Command → bus
```

- **Services by aggregate.** A simple entity is one folder with its Features (a CRUD). When an
  aggregate holds related entities with use cases of their own — the payments of a sale order —,
  they get a folder inside it, and its Features and ApplicationServices live there, grouped by
  what they are about.
- **Entrypoints translate.** A screen and a cron build a Command and execute it; what a queue
  carries goes through the one `Subscriber` (`entrypoints/main.ts`). A workflow of several use
  cases is an ApplicationService. `sincpro-client check` refuses a service that imports an
  entrypoint.
- **A cron is a platform's door, and only where the platform has a scheduler.** A phone wakes a
  closed app on a schedule (mobile's `CronWorker`); a browser does not — Periodic Background Sync
  is Chromium-only, for an installed PWA, and the browser decides when. On the web, refreshing
  what a screen shows is the screen's (a query it reloads every so often), not a cron, and work on a
  schedule is the backend's (`Crons`). This package has no cron: the day web needs one, its
  registry and a `Scheduler` port come here.
- **A bounded context is named for what it is**: `salesBoundedContext`, never `sales` (an
  entity?) or `ctx` — `context` is already the run's (`this.context`).

## The package's entries

There is a short door for every day, and one for each part with everything it gives:

| Entry                                                   | What                                                                                                                                                  |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@sincpro/client-framework`                             | What an application writes every day: what its data is, who answers for it, its use cases, the wire to its server, and how a value and a failure read |
| `@sincpro/client-framework/react`                       | The hooks a screen uses every day                                                                                                                     |
| `@sincpro/client-framework/<part>`                      | A whole part, by the door [its row](#the-domains) says: `/collections`, `/records`, `/server`…                                                        |
| `@sincpro/client-framework/testing`                     | The ports in memory                                                                                                                                   |
| `@sincpro/client-framework/codegen`                     | The generator, as functions                                                                                                                           |
| `./console`, `./opentelemetry`, `./sentry`, `./parquet` | Optional; a vendor's SDK only there                                                                                                                   |

- **What is in a short door is in its part's too**, and it is the same thing: whoever works on lists may import everything from
  `/collections`.
- **A name is in one part.** Looking for it is looking for what it is about.
- **Only `/react` and `/screens` need React**, and React is the application's. `/screens` has every hook: also the ones a design
  system or the framework of a platform builds its own with.
- **A new name goes in the door of its part.** In a short one, when applications write it every day: it is a decision, and
  `tests/entrypoints/doors.test.ts` names them one by one.
