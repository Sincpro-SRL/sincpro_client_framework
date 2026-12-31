# Architecture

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
  what a screen shows is the screen's (a query's refetch interval), not a cron, and work on a
  schedule is the backend's (`Crons`). This package has no cron: the day web needs one, its
  registry and a `Scheduler` port come here.
- **A bounded context is named for what it is**: `salesBoundedContext`, never `sales` (an
  entity?) or `ctx` — `context` is already the run's (`this.context`).

## Package layout

Each module is laid out as sincpro_framework's are, and says what it offers in its `index.ts`:

```text
src/
  common/          the values of the wire, and what kind of failure an error is
  circuit_breaker/ CircuitBreaker, CircuitOpen
  context/
    domain/          ContextStore and ContextCodec ports, what travels, Execution
    adapters/        memoryContexts, plainCodec
    entrypoint/      Context: one door over a level
    infrastructure/  the process's store and processContext
  observability/
    domain/          Tracer, ErrorReporter, Logger ports
    adapters/        console (default), memory, opentelemetry and sentry (optional entries)
    infrastructure/  the ports this process runs with
    services/        logger, loggerAdapter, reportError, outcomeOf
  client/
    domain/          OperationTransport, RemoteOperation, Transport, TransportError, entity(),
                     the client contract
    adapters/        restOperations, jsonRpcOperations, rest, memory, parquet (optional entry)
    services/        discovery, retry keys, propagation of trace, context and signal,
                     guardedTransport
  model/           defineMeta, metaFromSchema, metaStore
  core/
    domain/          Command, DomainEvent, Response, Feature, ApplicationService,
                     AnsweredByServer, FeatureBus, ErrorHandler, the pipeline's extension points
    services/        the execution pipeline, interceptors, dependency binding, the handler chain
    entrypoint/      BoundedContext, boundedContextOperations, screensOperations
    infrastructure/  configureProcess, configureLogger, processListeners
  event_driven/
    domain/          Envelope, the messages (an event's, a Command's), the MessageQueue,
                     Subscribes and MessageStore ports
    services/        writing and reading messages
    adapters/        syncQueue, storedQueue, memoryMessageStore
    entrypoint/      Publisher, Subscriber (the queue's composite entrypoint)
  codegen/         the generator and its CLI — the only place Node is allowed
  testing/         memoryTracer, memoryReporter, memoryLogger
```

| Entry                                                   | What                                        |
| ------------------------------------------------------- | ------------------------------------------- |
| `@sincpro/client-framework`                             | everything an application runs              |
| `@sincpro/client-framework/core`                        | the application layer alone                 |
| `@sincpro/client-framework/testing`                     | the observability ports in memory           |
| `@sincpro/client-framework/codegen`                     | the generator, as functions                 |
| `./console`, `./opentelemetry`, `./sentry`, `./parquet` | optional entries; a vendor's SDK only there |
