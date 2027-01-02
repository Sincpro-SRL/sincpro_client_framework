# AGENTS.md — working on @sincpro/client-framework

Rules for any agent (or person) changing this package. Read [`MANIFESTO.md`](MANIFESTO.md) first:
it says what this package is responsible for and what it is not. This file is how to keep it.

## Before you change anything

- **Read the manifesto.** A piece that serves nothing there does not go in; a piece it forbids
  does not either. If you think it should, change the manifesto first and say why.
- **Look at the backend.** This package mirrors sincpro_framework (`~/dev/sincpro_framework`):
  the bounded context and its dependencies, `Feature`, `ApplicationService`, the context and its
  store, the process, the span per use case. When in doubt about a
  word or a behaviour, read how the backend does it, not memory.
- **Use the shared words.** [`docs/UBIQUITOUS_LANGUAGE.md`](docs/UBIQUITOUS_LANGUAGE.md) is the
  vocabulary of every Sincpro framework. A new word, or a word that changes, goes there in the
  same pull request; a word in its «do not use» table never enters code or docs.
- **Look at who uses it.** @sincpro/web-framework (`~/dev/sincpro_web_framework`) and
  @sincpro/mobile (`~/dev/mobile/sincpro_mobile`). A piece only one of them needs, and that
  needs a platform, belongs there.

## Where things go

Each domain is laid out as an application's bounded context is: `domain/` (ports, types and rules),
`adapters/` (implementations of the ports), `services/` (what uses them), `infrastructure/` (what
lives in the process) and `entrypoints/` (its door). A domain has only the layers it needs. What it offers
to an application is in `entrypoints/index.ts`, and what only the other domains take, in
`entrypoints/internal.ts` — exports only, never logic. [Architecture](docs/architecture.md) says what each
one is for, its level, and which ports a platform implements.

| Folder                       | What                                                                                             |
| ---------------------------- | ------------------------------------------------------------------------------------------------ |
| `src/domains/common/`        | The values of the wire: ids, a day and an instant, `Decimal`, `Money`, `valuesOf` / `rebuilt`    |
| `src/domains/contracts/`     | What a datum is, `defineMeta`; `operation()`, `OperationTransport`, the contract; `UseCaseCall`  |
| `src/domains/context/`       | `ContextStore`, codec, `Run` (domain); memory and plain codec; `Context`; the process's          |
| `src/domains/observability/` | `Tracer`, `ErrorReporter`, `Logger`; console, memory, OpenTelemetry, Sentry; loggers, reporting  |
| `src/domains/use_cases/`     | DTOs and events, `Execution`, services, handlers, the pipeline; `BoundedContext`; the process    |
| `src/domains/event_driven/`  | `Envelope`, messages, `MessageQueue`/`MessageStore`; queues; `Publisher`, `Subscriber`           |
| `src/domains/device/`        | `Network`, `PreferenceStore`, `UserNotifier`, `FileSharing`; `Connectivity`, `Preferences`       |
| `src/domains/server/`        | `Transport`; REST, JSON-RPC, memory, Parquet; `apiOf`, reads, changes, notices, `CircuitBreaker` |
| `src/domains/fields/`        | What a field is, where it is and how it reads: `textOf`, `fieldKindOf`; the words, `clientCopy`  |
| `src/domains/queries/`       | A question that is kept: `queryOf`, `QueryCache`, `cachedOperations`, `prefetchQueries`          |
| `src/domains/files/`         | A file on its way: `sendFile`, `uploadRefusalOf`                                                 |
| `src/domains/sources/`       | Who has the rows when no server does: `fromLoader`, `fromParquet`, `fromWorker`, `cachedSource`  |
| `src/domains/collections/`   | Many: `defineCollection`, `CollectionSession`, `GroupsSession`, a selection, the spreadsheet     |
| `src/domains/records/`       | One: `defineRecord`, `RecordSession`, its lines, what is missing, what is refused, `explain`     |
| `src/domains/conversations/` | What is said about a record, and a person's conversations                                        |
| `src/domains/entities/`      | A name for the three: `defineEntity`, `defineList`, the reference to one of them                 |
| `src/domains/composition/`   | `ApplicationModule`, `extensionPoint`, `defineAction`, the application's routes                  |
| `src/domains/screens/`       | The React hooks over all of it — the only place React is allowed                                 |
| `src/domains/codegen/`       | The generator and its CLI (`sincpro-client generate`) — the only place Node is allowed           |
| `src/entrypoints/`           | The package's doors: a short one, `react`, and one for each part with everything it gives        |
| `tests/domains/`             | vitest in Node, each test beside what it tests: `<domain>/<layer>/`                              |
| `tests/support/`             | Fakes and forge's contracts; `tests/integration/` crosses domains; `tests/docs/`, the guides     |

## Hard rules (the build enforces them — `make doctor`)

- **Platform-neutral.** No `react-dom`, no `react-native`, no web-ui, no composer, no
  @sincpro/mobile; no `document`, `window`, `localStorage`, `navigator`. What a platform must give, it gives
  through a port.
- **React only in `screens/`.** Its hooks follow what `collections`, `records` and `queries` hold; a rule
  written in a hook is one a job, a queue and a test do not have. Nothing else imports `screens/`.
- **Node only in the generator.** `node:` imports, `process` and `Buffer` live in
  `src/domains/codegen/` and nowhere else; nothing an application runs imports it.
- **Self-imports, no extensions.** Inside `src/`, import `@sincpro/client-framework/<path>` —
  never a relative path, never `.ts`.
- **One direction** (`tests/architecture.test.ts`). A domain knows only the ones below it, by their
  `entrypoints/`; inside one, no layer knows one that stands on it, and `domain/` knows nothing but
  itself. Two that need each other share something below both: find it, and put it there.
- **A public name is in the door of its part, and in one** (`tests/entrypoints/doors.test.ts`). `index` and `react` are
  short: a name goes there when applications write it every day, and that is decided, not a side effect.
- **Vendors in their entry.** A vendor's SDK is imported only in its optional entry
  (`observability/adapters/opentelemetry.ts`, `observability/adapters/sentry.ts`,
  `sources/adapters/parquet.ts`), and nothing in `src/` imports one.

## Conventions

- Code, comments and docs in English: this package is open source.
- `Context:` blocks at the top of a file are the design record: why it is the way it is. Keep
  them true.
- A change ships with a test in `tests/` that fails without it, run in Node.
- Public means exported from `src/index.ts`. No side effects at import (`sideEffects: false`).
- A port (an `interface`) only where there are two implementations; a class or a type otherwise.

## Known traps

- **A run sees the instance through a view of its own.** Inside a method, each dependency
  (`this.client`), `this.context` and `this.featureBus` are that run's — bound to its execution. So a
  service declares no `#private` fields (they refuse the view); use TypeScript's `private`.
- **A service is a singleton of its generation.** What a method writes on `this` lands on the
  instance, shared by the next call, the call beside it and every `scoped` variant — as in
  sincpro_framework. What belongs to one request goes in its arguments or its context.
- **A service's name is the framework's, taken at registration.** The registration may give it
  (`feature(dto, { name })`, `appService`, `handler` — a string literal, so a minifier never
  touches it); else a standard decorator hands it the class's name as the code wrote it
  (`context.name`, untouched by a minifier); otherwise the class's `name` — so a production build
  keeps class names (`keep_classnames`, `keepNames`) or names each service (Next.js: legacy
  decorators, no `keepNames`). `class Cancel` gives `project/Cancel`, identity `project.Cancel`.
  Nothing on a service declares it, and `{ name }` stays optional: without it every form —
  standard decorator, legacy decorator, a call — behaves as before. Commands and events route by
  exact constructor identity — a generated one by its identity or wire name.
- **An event's name is declared; a Command's identity is the framework's.** `static eventName` is
  required and dotted (`<context>.<aggregate>.vN.<fact>`); `name` is reserved for it. A Command's
  identity is given when a bounded context registers it — `<context>.<Command>`, the backend's
  `registered_name`, the key a generated contract carries —; `static commandName` fixes another.
- **A replacement names what it replaces.** `feature(dto, { replaces: Service })` is refused
  unless `Service` is registered now for each DTO listed — all of them or none; its spans carry
  `sincpro.replaces`.
- **A service takes N DTOs; a DTO has one service.** `feature([CommandX, EventY], Service)`, as
  the backend's `DTORegistration`; one instance per service and generation. Without a decorator
  the service goes beside its DTO, in one call: `feature`, `appService`, `handler`, `interceptor`.
- **Dependencies are the context's.** `servicesWith<Dependencies>()` gives the bases every
  dependency typed — the backend's `class Feature(_Feature, DependencyContextType)` —; a service
  never declares one. A scaffold writes `dependencies.ts` and `framework.ts`; the instance lives in
  `framework.ts` because ES modules run their imports first.
- **How events are carried is here; where they are kept is the platform's.** An event's
  consumers are acknowledged apart: a bounded context's use case for it (one per bounded context,
  keyed by its name), its event handlers and a subscriber's (`<owner>/<Handler>`). `storedQueue`
  holds the rules — store first, deliver in order, decide by the verdict (`verdictOf`), never
  run one consumer twice — over a `MessageStore` the platform plugs (SQLite,
  IndexedDB, memory). A store only keeps records; it never decides.
- **The Subscriber is the queue's entrypoint, and it is composite.** One per queue — never one
  per handler —, created once like a bounded context (`new Subscriber<D>("app")`,
  `handlersWith<D>()`). It pulls what the queue delivers, rebuilds it (an event by name, a Command
  by identity) and hands it to every consumer subscribed to it: its own event handlers, and the
  buses added to it — each with its use case for the event and its own handlers. Two levels, never
  mixed: `addDependency("x", value)` is what its handlers find on `this` (a bus they call is a
  dependency); `addBus(bus)` — no name, the bus's namespace — is a bus it delivers to. The same
  bus added again changes nothing; another bus of the same name is delivered to as well
  (`sales#2`). A Command from a queue runs only when declared (`commands`), in the one bus that
  registered it; `CommandNotConsumed` otherwise.
- **An event has three kinds of consumers, one API.** Its use case on a bus
  (`@bus.feature([CommandX, Event])`, the event is its input); an event handler of a bus
  (`@bus.handler([EventA, EventB])`, a layer above its use cases: the bus's dependencies and
  `this.boundedContext`); an event handler of a subscriber (`@subscriber.handler([...])`, its
  explicit dependencies). A handler decides nothing — it executes Commands —; it runs in the
  pipeline of a use case, in its own layer (`event_handler`), and is registered with or without a
  decorator.
- **Messages are the backend's: CloudEvents 1.0.** One shape for Commands and events — `type` is
  the event's name or the Command's identity —; the route differs (N buses, or the one that
  registered it, when declared). `readMessage` reads structured and binary mode (`ce_` headers),
  as `Envelope.of`. A delivered message's `correlationid`, `causationid` and `traceparent` become
  the run's `Cause`: its flow and its trace continue. Written and read only through
  `eventMessageOf`/`commandMessageOf`, `readMessage` and `eventFrom`/`commandFrom`.
- **A cron is a platform's, and not every platform has one.** Mobile's scheduler wakes a closed
  app (`CronWorker`, its job a Command); a browser runs nothing in a closed tab, so on the web a
  refresh is a screen's and scheduled work is the backend's. No cron piece lives here until web
  needs one — then a registry and a `Scheduler` port.
- **A bounded context injected into a run is bound to it** (`BIND`): what it executes is a child
  of the caller — span, flow, cause, signal, one report — with its own dependencies, context and
  handlers. A failure keeps the outcome where it first failed, so a caller does not report what
  the callee expected.
- **A bounded context is named for what it is.** `salesBoundedContext`, never `sales` (an
  entity?) and never `ctx` or `bc`: `context` is already the run's. The scaffold writes it so.
- **A circuit belongs where the dependency is.** `CircuitBreaker` (in the process's memory, the
  backend's semantics: `COUNTED_KINDS`, half-open with one probe) guards a transport
  (`guardedTransport`) or an adapter; its `CircuitOpen` declares `unavailable` and a wait, so
  nothing else needs to know a circuit exists.
- **Delivery is at least once.** A stored message may run twice after a crash. The use case keys
  its effect by `this.execution.causationId` (the message's id) or by the entity the event names.
  A message is sent once (`retries: 0`) and a failure is set aside; what goes over the network
  (`requiresNetwork`) waits while the other side is not there (`WAITING_KINDS`), until
  `maxAttempts`. A platform extends the rules by wrapping `verdictOf`, never in the queue.
- **A Command can travel too.** `publisher.send(command)` stores an intention; the bus that
  consumes it (the subscriber's `commands`) runs it when it can, and its answer is kept. Its
  envelope id is its key: the use case sends it as the `Idempotency-Key`. One process drains a store. `execution` is
  reserved.
- **A failure says its kind, whatever the wire.** `failureOf` reads a declared `failureKind`, the
  `Problem` (the same over REST, JSON-RPC and gRPC), then a REST status. A transport of another
  wire, or another backend's adapter, declares the kind with `kindOfGrpcCode` /
  `kindOfJsonRpcCode` / `kindOfHttpStatus` — never a table of its own. Retrying, setting aside,
  reporting and the outcome all follow from it.
- **A run can be cancelled.** `execute(…, { signal })`: it ends `aborted` at once, its Features
  inherit the signal, `this.signal` reads it, and a bound transport sends it with every request.
  `signal` is reserved, like `context` and `logger`.
- **No variable named `process`.** `make doctor` reads `process.` as Node outside `domains/codegen/`.
- **A run belongs to a flow.** `correlationId` is shared by every run and event of one flow;
  `causationId` names what directly caused it. A dependency carrying `BIND` (the `Publisher`)
  is bound to the run, so what it publishes joins that flow with nothing passed by hand.
- **The pipeline is closed for modification, open for extension.** Change the flow in
  `executeService` only for every run; what one application needs goes through an interceptor
  (control, inside the run, keeps the class), a listener (observation, never changes the
  answer, its failure ignored) or `extend`.
- **Dependency declarations do not register anything.** Service bases declare typed attributes
  from a shared dependency interface. Only `addDependency` supplies runtime values; a missing
  dependency fails explicitly.
- **Decorators are optional.** Function registration must work without any decorator
  transform. Standard and legacy (`experimentalDecorators`) fixtures are compiled explicitly in
  tests; do not claim Metro (Babel) or web bundler support without testing those configurations.
- **A run binds what says it can be bound, never what looks like a transport.** A dependency is
  bound only when it carries `BIND`: a generated client, `restOperations`, `jsonRpcOperations`,
  `restTransport`, `memoryTransport`, `guardedTransport`, `screensOperations`, and what a
  platform marks with `bindableOperations(…)` / `bindableTransport(…)`. Nothing else — not an
  object with `list`/`one`/`send`, not one with a `call` — is ever wrapped: an application's
  abstraction reaches its use cases as it is.
  An object is never taken for an `OperationTransport` because it has a `call`: an Odoo client's
  is `call(service, method, args)`, and binding it hid `setServer` and rewrote its `args` — only
  with a trace to carry, so never in a test without a tracer. Binding wraps only the wire's
  methods; the dependency's state, methods and getters stay its own (`keeping`).
- **The trace reaches the wire through the dependencies.** A dependency is bound to the run when it
  carries `BIND` (every generated client does, through `bindable`; the framework's transports do);
  anything else is handed as it is. A client built elsewhere and closed over sends no trace.
- **The process is read on every call, never at import.** `project` is defined when its module
  loads, before `main` runs `configureProcess`; nothing may capture the tracer, the reporter or the
  store at definition time. `configureProcess` replaces everything at once — a test calls it in
  `beforeEach` and starts with an empty context.
- **A store's `load` may answer a new object each time** (one that parses JSON does): `Context`
  keeps one object per `version`, so a screen can hand `values` to `useSyncExternalStore`. A store
  that changes without moving the version is a broken store.
- **The generated client never names a wire, and is written by nobody.** `operations` is typed
  data (`operation<I, O>({…})`) and `api` groups it by entity; `apiOf` implements it — no method
  body is generated or written. The contract's bindings (`rest`, `rpc`, `grpc`, `mcp`) are data;
  an `OperationTransport` adapter reads the one of its wire (`restOperations`,
  `jsonRpcOperations`, a platform's gRPC) and throws `OperationNotPublished` for the rest. A run
  binds an `OperationTransport` as it binds a `Transport`: headers and signal. The REST
  `Transport` is that adapter's and files' (`uploadTo`); nothing above an adapter names a route.
- **Many and one are two things, and neither needs a name.** `defineCollection` says who answers for many,
  `defineRecord` for one; each has its own commands and its own session, and works alone. `defineEntity` joins them
  under a name, for what is found, linked or told of. `collections`, `records` and `conversations` do not know it
  exists: a piece of them that asks for an entity only works for who has one.
- **What a definition lacks, its screen does not offer.** Every member is optional but the structure. A member is
  a function — `(asked, call) => …`, that calls a use case — or an operation of a contract; both are asked through
  `askOperation` and its siblings (`records/services/asking.ts`, `collections/services/reads.ts`).
- **The words of a contract are written in one place.** `origin_version`, `dry_run`, a draft's version and its
  envelope are `records/services/asking.ts`'s; a session, a hook or a screen that writes one of them only works over
  that service.
- **Nobody writes a string to say which.** A command, a list or a field's widget of ours is a value that is imported,
  not its name: a name misspelt is found by whoever opens the screen.
  `readCollection` / `readRecord` read any wire's answer (`pageFrom`, `recordOf`). Over
  `boundedContextOperations(…)` each call is a use case of its bounded context; what no bounded
  context was given is one Feature (`screensOperations`, span `sincpro.operation`), never one per
  verb.
- **Every operation is a use case, with one place for code.** `AnsweredByServer.of(operations)`
  registers a service per operation, `byDefault`: it stands while the application registers none
  for it, in any order. A service asks the operation of its run (`this.execution.operation`,
  taken from the registration), never one carried in the Command, so a changed copy of the input
  is enough. Nothing decides by itself who answers: an operation nobody answers, or two do, is an
  error that names them.
- **A run has one idempotency key** (`this.execution.idempotencyKey`): the gesture's it was
  executed with, the delivered message's id — with which consumer it is, for an event: two that
  ask for the same are two writes —, or its own. Whoever writes sends it. A run that another one
  began has that one's, its operation and a digest of what it was asked (`stepKey`): a use case
  repeated whole asks again with the same keys, and a step that is not there anymore leaves its
  key to nobody. It is told when it is read, so a query costs nothing.
- **A Command that creates a record is made with its id** (`commandOf`, the operation's `mints`):
  executed again, or stored and delivered twice, it is the same record.
  A generated entity carries its model (`meta`, what `metasOf` reads from the contract): a face
  that imports an entity has its model, and no answer ever carries one. Its fields keep the
  model's order — how a record is drawn —; every other map is written sorted.
- **A change is the contract's, announced by the operation adapters.** `restOperations` and
  `jsonRpcOperations` announce each Command — operation, entities, the keys its `targets` name
  — on `processChanges`, answered or refused; a Query, a `preview` and a `dry_run` never. A
  platform's adapter announces through `announced(feed, operation, input, call)`.
- **What is generated is types, never classes.** A generated DTO is the remote contract: a
  class extending `Command` could be registered on the local bus, which is what keeps a remote
  operation and a local use case apart. Runtime knowledge goes in data (`operations`, `events`);
  validating or converting what arrives would be a generated reader, not a class.
- **Events come only from the contract.** The generator writes event types and `DomainEvent`
  only when the backend exported its contract with `--events`; a contract without them writes
  the same bytes as before.
- **What the generator writes is compared byte for byte** (`tests/support/forge-contract/`, out
  of prettier and eslint). After changing the generator on purpose, run `make codegen-fixtures`
  and read the diff.
- **A module name the generator writes is built in parts** (`codegen/domain/names.ts`, `FRAMEWORK`): the
  build's `tsc-alias` rewrites this package's specifiers inside strings too.
- **An adapter wraps what the application built, never builds it.** `openTelemetryTracer` takes
  the app's tracer, `sentryReporter` the app's client: no `register()`, no `Sentry.init()`, no
  endpoint or DSN here, nothing read from the environment. A vendor's SDK is imported only in
  its optional entry, and nothing else imports one (`make doctor`).
- **A span nothing records claims no trace.** OpenTelemetry's API with no provider answers an
  all-zeros span: the adapter gives no ids, so no `traceparent` of zeros reaches the server.
- **A run with no parent may start under the application's active span — only when asked.**
  `openTelemetryTracer(tracer, { adoptActiveSpan: true })` reads `context.active()` for a span
  given no parent, and nowhere else: a span given one (the run above, a delivered message) keeps
  it, the framework never makes its own spans active (no `context.with`) and registers no context
  manager — that is the application's (Node: what `NodeSDK` or `@vercel/otel` register, or
  `AsyncLocalStorageContextManager`). Without one, as in a browser, it changes nothing.
- **Reported means unexpected.** A `TransportError` the server answered with a 4xx is `refused`,
  an `AbortError` is `aborted`; neither is reported (`outcomeOf`). A bounded context adds its own
  with `expectErrors(...)`; a process replaces the rule with `ProcessOptions.outcomeOf`. Never
  catch in a Feature to hide a failure.
- **An error handler answers; it does not observe.** The failure is recorded where it happened —
  span, log line, report — before the layer's handlers run, as in sincpro_framework. A handler
  returns the answer or throws to the next; the global chain wraps only `execute` and `scoped`.
- **The application layer imports no logger.** A bounded context has `projectBoundedContext.logger`; a run
  hands `this.logger`, bound to its execution. Only `logger` (infrastructure, the global one) and
  `loggerAdapter` are predefined; injected as a dependency they bind to the run (`BIND`), imported
  at module level they do not. No logger is predefined for an application layer. Which INFO and
  DEBUG lines speak is a `LogFilter` (level, layer, bounded context — `speaks`), the same rule
  for the console and any sink (`filteredLogger`); WARN and ERROR always speak, and spans are
  never filtered. Console is the default engine; `configureProcess({ logger })` and `configureLogger(...)` take the same
  `LoggerConfiguration`. The host chooses production explicitly. Never log DTOs, results or the
  full session context automatically.
- **A failure is described once, as sincpro_framework's failure line** (`PRD_03 §6`,
  `observability/failure.py`). The run where it was raised writes its type, kind, fault and —
  when nobody expected it — its message, the use case's own line (`at`) and its stack; a run it
  crosses says only `failedIn`. Its span records the exception; the spans it crosses take the
  error status. An expected failure is information: type and kind, never its message (it may
  carry the caller's data) nor a stack. `sincpro.outcome` is `ok` or the failure's kind, beside
  `sincpro.fault` and `error.type`, on the span and in GlitchTip.
- **Who is running is on every signal** (`configureProcess({ identity })`, `PRD_03 §4.10`):
  `release`, the run's `tenant` and `user_id`. Tenant and user are optional, and so are their
  keys — `identity.keys` names the context keys an application uses (`company_id`, `tenant_ids`);
  nothing is sent when its context says none. Nothing else of the context is copied.
- **Observability never fails a use case.** Every tracer, logger and reporter call is shielded:
  a collector down, Loki unreachable or no network leave the run's own answer — or its own error —
  untouched.

- **A file never travels inside a Command** (sincpro_framework #364): a Command asks for an upload
  id, the raw bytes go to it (`Transport.upload`, `uploadTo` — `PUT /files/uploads/{id}` or a
  bucket's presigned URL), and the next Command names it. No multipart body and no `File` type in
  the generator until the backend publishes one. A path link is the service's and gets its
  headers; a full URL of another origin gets none of them. Progress needs `XMLHttpRequest`
  (`RestOptions.xmlHttpRequest`); without it, `fetch` and one report at the end.

- **Only what is transversal comes here.** A value's wire form (a decimal as text, a day never
  an instant, a money with its currency) is the backend's contract, the same on every platform,
  so it lives in `src/domains/common/`. How a value is shown to a person, typed in an input, or kept in
  SQLite or IndexedDB is the platform's — @sincpro/web-framework's or @sincpro/mobile's.
- **Far apart is not joined.** A port is for what the platforms do near enough the same: the use case
  would be written with the same words on both. A local database, its replica and its conflicts are
  SQLite's and the phone's; a printer is a device to a phone and the page to a browser. Each stays in its
  repository ([where a new piece goes](docs/architecture.md#where-a-new-piece-goes)).
- **A decimal never becomes a `number`.** It travels as text and is computed with `Decimal` or
  `Money` (exact, on `BigInt`); `Number(...)` or `parseFloat` on an amount is the float the
  backend sends text to avoid. And a day is never a `Date`: a `Date` is an instant.
- **The in-memory server copies by the wire's rules** (`valuesOf` → `readValues`): what it receives
  and answers is what a real server would — a `Money` as `{ amount, currency }`, a `Date` as text.

## Known traps of a record and a list

- **Built for millions.** Never filter, order, count or group on the page; never grow a page without a
  ceiling (`pages` is the default paging); never fetch a whole table to search it. A pivot is folded by
  the server too.
- **Each level of a grouping is its own question** (`levelQuestion`, sincpro_framework#391): a page of
  groups of ONE level, `groups_count` beside it, no record (`pagination: { limit: 0 }`). The level below is
  asked when its group opens, with the group's criteria. An open group is kept by the values of its path,
  never its criteria: the criteria carries the search.
- **The model definition is the contract's, never a read's.** An answer carries only `model_version`. A
  screen reads `knownModelOf(metas, entity)` — the store's, else the entity's —, never `metas.get(entity.key)`
  alone. No reading asks the server for one.
- **A relation to one and its key are ONE field with two names** (`fieldAliasesOf`): the model asks for
  `customer_id`, a screen writes `customer`, the server refuses either. Never compare names with `===`:
  `isPlaceOf(meta, name, place)` answers it. A field's word is `fieldLabelOf`, never criteria's `labelOf`,
  which knows no paths.
- **A server's word points with a JSON pointer, `#/values/lines/1/qty`**: read it with `errorsByField` and
  place it with `errorAt` / `adviceAt`. A fake server speaks the real contract, or its tests prove nothing.
- **Lines travel whole and in order, and a new line has NO id.** Its key lives apart (`lineKey`, carried with
  `sameLine`, matched by position with `linesAnswered`). A page of lines is never editable: written back
  whole, it deletes what it did not bring (`editableLines`).
- **A stored record's `Edit` carries what changed, never the record whole** (`editedOf`); a new one, keyed by
  `id`, gets its id here (`newEntityId`), and its draft and its save go under it.
- **An archived record is out of every reading but the trash** (`trashOf`), which is the entity's own list
  asking `archived: "only"`; a read by identity finds it.
- **A change of context reads again, never starts over.** The operations a screen is given stay the same
  ones: another object starts every reading over, and a record being edited loses what was typed.
- **`reload()` may be answered from a cache; the change feed never is.** A new hook that reads calls
  `useWrites(entity)`: that is also how it joins the `ReadingsBoundary` around it.
- **`useAggregates` saves each one by itself, in order.** All or nothing is one Command of the backend. What it
  awaits, it asks after it whether the opening is still the same.
- **An answer never erases what was typed while it was on its way** (`records/domain/typed-over.ts`). ANY
  Command that names the record reads it again, and a person writes meanwhile. After the caller's OWN save it
  is never a conflict: what was typed since goes over the answer, and a new line takes the id the server gave
  it. No preview is asked while a save travels; `isSaving` lasts until the record is read back.
- **A record's editing is `RecordSession`, a list `CollectionSession` and its groups `GroupsSession`.** Another
  record, or another scope, is another session, made from the one before. Other `operations` are given to the
  same one, which reads again: never a new source. A save that waits or travels is the ONE save there is.
- **A failure does not say whether it was a reading; who asked does.** The provider marks what a Query fails
  with (`withRepeatableReadings`), so with the network down a reading offers «Retry» and a write does not.
- **A change to them goes through hundreds of sequences**, drawn by lot: `record-at-random`,
  `collection-at-random`, `groups-at-random` and `tree-at-random` in `tests/domains/screens/services/`. After one,
  run many more — `RECORD_SEQUENCES=2000 npx vitest run record-at-random` —; one that fails alone is
  `RECORD_SEED=<its number> RECORD_SEQUENCES=1`. The collections' are `COLLECTION_…`. What must hold is worked out from
  the rows and the gestures, never from the hook.
- **`collection.text` is what is typed; `narrowing.text` is what was asked.** Whatever derives a
  question — groups, stages, a pivot — reads the second, or it asks once per letter.
- **A cursor belongs to one question.** What `useGroups` holds of a group remembers the bucket it was
  read `of`: with another bucket there is nothing to add to it, it is read whole. And a reading asked
  «again» takes the place of the one on its way (`awaited`): skipped because «one is already being
  read», the group stayed with the search of before. A closed group forgets what was on its way too.
- **`collection.question` is what the rows on screen answer; `collection.searched` is the set.** Of a tree
  the first is one level of it, and a figure, a stage or an export of it speaks of every level:
  they read `searched`. A new piece that counts or adds up over a collection does the same.
- **A branch is read by its own question and its answer may come late**: another order, another
  scope, a write. `useTree` drops an answer nobody waits for and closes what is no longer on screen;
  a branch left open with nothing in hand is «reading» for ever. `tree-at-random` is where that
  shows.
- **A record's collection may be `{ items, … }` in `edit.values`** until somebody edits it: read it
  with `relatedOf`, never as an array.
- **Reading the same record again keeps it on screen** (`useRecord`): after a save or a
  `reload()` the record stays until the answer; only another id starts as «loading». A record
  that blinked through a skeleton lost its focus and the click that landed then.
- **One word for each thing, in every hook** ([the table](docs/react.md#the-same-words-in-every-one)): a reading
  says `status`, `error` and `reload`; a run `isRunning`, `answer`, `error`, `run` and `reset`; an edit
  `isSaving`, `save` and `discard`. A new hook joins `tests/domains/screens/services/readings.test.tsx`.
- **`reload()` never drops what was typed.** Settling a conflict with the other person's version is
  `takeTheirs()`, and only a person's gesture calls it.
- **Every answer asks whether its session is still open** (`isOpen()`) before it touches the state. A new
  `await` without that check is a save of one record landing on the next one.
- **A hook holds no rule.** It opens a session, follows it (`useSyncExternalStore`) and closes it; the rule is
  tested with no React, in `records/` and `collections/`. A file with hooks or a context starts with
  `"use client";`, and what is plain logic stays without it: a server that renders imports it.

## Before you hand it back

```bash
make verify-format   # eslint --fix + prettier + typecheck + doctor
make test
make build
```

Never bump `version` in `package.json` — the release pipeline does. Commit on a working branch,
never on `main`: a change reaches `main` through a pull request, and further changes of the same
work go into that one pull request.
