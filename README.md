# @sincpro/client-framework

The client side of [sincpro_framework](https://github.com/Sincpro-SRL/sincpro_framework), for
the web, React Native, scripts and tests: the same application layer as the backend —
Commands, Features, ApplicationServices and a bounded context that is their bus —, observed
the same way, a typed client generated from a service's contract, and what a screen holds of a
record and of a list, with nobody drawing it. No DOM, no platform storage: what a platform must
give, it gives through a port. React is optional, in an entry of its own.

## What it is for

What every platform needs is written here once: a use case, how it runs and is traced, how an event travels,
what a failure is, the client of a service, a record being edited, a list with its groups. Where the
platforms do the same with a technology each — a
message kept in SQLite on a phone and in IndexedDB in a browser —, there is a **port** here, with its
rules, and each gives its adapter. Where they are far apart, each has its own.

| It is…                                                                                        | It is not…                                                           |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| The transversal pieces of a client, and the ports of what is not                              | A UI: the web's and the phone's frameworks draw                      |
| Hexagonal, with DDD's application layer, event-driven, and MVVM where a screen holds a record | Tied to a browser, to Expo or to a database; React is an entry apart |

[Architecture](docs/architecture.md) says what each domain is and who implements each port, and
[the levels](docs/levels.md) how a frontend is built over it, from a contract to a product — with where
MVC and MVVM are in it.

## Documentation

Start at [docs/README.md](docs/README.md): where to start for what you came to do, and every
page with the question it answers. Each component page goes from the problem to its industry
roots, explains how this package does it and why, and carries an example that runs as a test.

| Component                                             | Page                                                                     |
| ----------------------------------------------------- | ------------------------------------------------------------------------ |
| Bounded context, Features, ApplicationServices        | [docs/core/bounded-context.md](docs/core/bounded-context.md)             |
| The service layer: what the server answers, and yours | [docs/core/service-layer.md](docs/core/service-layer.md)                 |
| Commands and events on the wire                       | [docs/core/messages.md](docs/core/messages.md)                           |
| Domain events, Publisher, Subscriber, stored queues   | [docs/event-driven/domain-events.md](docs/event-driven/domain-events.md) |
| Interceptors and listeners                            | [docs/core/pipeline.md](docs/core/pipeline.md)                           |
| Failures, error handlers, cancelling, circuit breaker | [docs/core/failures.md](docs/core/failures.md)                           |
| Observability                                         | [docs/observability.md](docs/observability.md)                           |
| Execution context and time zone                       | [docs/context.md](docs/context.md)                                       |
| Talking to a server                                   | [docs/client/server.md](docs/client/server.md)                           |
| Values on the wire                                    | [docs/client/values-on-the-wire.md](docs/client/values-on-the-wire.md)   |
| Generated code                                        | [docs/codegen/generated-code.md](docs/codegen/generated-code.md)         |
| One record, many, and questions that are kept         | [docs/records/records.md](docs/records/records.md)                       |
| Modules, places and actions                           | [docs/records/composition.md](docs/records/composition.md)               |
| What a screen holds, in React                         | [docs/react.md](docs/react.md)                                           |
| Architecture and package layout                       | [docs/architecture.md](docs/architecture.md)                             |

## Where each thing is imported from

```ts
import { defineCollection, defineMeta, field } from "@sincpro/client-framework"; // what is written every day
import { useCollection } from "@sincpro/client-framework/react"; // the hooks of a screen
import { readPivot, shareOf } from "@sincpro/client-framework/collections"; // a whole part, by its door
```

The first two are short on purpose. Each part has a door with everything it gives: `/values`, `/contracts`, `/fields`,
`/sources`; `/core`, `/context`, `/server`, `/events`, `/queries`, `/observability`, `/device`; `/collections`, `/records`,
`/conversations`, `/files`, `/screens`; `/entities`; `/composition`. [What each one has](docs/architecture.md#the-domains).

## Development

Node 26 (`nvm use`):

```bash
make init
make typecheck
make test
make verify-format      # eslint --fix + prettier + typecheck + doctor; fails on a dirty tree
make build
make codegen-fixtures   # after changing the generator on purpose; read the diff
```

`make doctor` enforces what the compiler does not: self-imports, no platform (DOM, Node
outside `codegen/`), React only in `screens/`, a vendor's SDK only in its optional entry. `tests/architecture.test.ts` holds the
layout: which domain and which layer may know which. Tests run in Node, each beside what it tests
(`tests/domains/<domain>/<layer>/`); `tests/support/forge-contract/` holds real
contracts and what the generator writes from them, compared byte for byte.

The runtime uses `fetch`, `AbortSignal`, `URL`, `crypto.getRandomValues`, `Proxy`, `WeakMap` and
`BigInt`; React Native must provide URL and random values before ids or transports are used.

Read [`MANIFESTO.md`](MANIFESTO.md) (what this package is and is not), [`AGENTS.md`](AGENTS.md)
(how to change it), [`CONTRIBUTING.md`](CONTRIBUTING.md),
[`docs/UBIQUITOUS_LANGUAGE.md`](docs/UBIQUITOUS_LANGUAGE.md),
[`docs/WEB.md`](docs/WEB.md) and [`docs/MOBILE.md`](docs/MOBILE.md). Versions are written by the release pipeline.

## For consumers: the skill

[`.claude/skills/sincpro-client-framework/SKILL.md`](.claude/skills/sincpro-client-framework/SKILL.md)
is the guide for whoever builds on this package — an application, @sincpro/web-framework,
@sincpro/mobile — and for the agents that help them: the rule for what goes here, in a platform's
framework or in an application; the vocabulary; how an application is laid out; how to start the
process, reach the services over any wire, write a use case, decide what a screen does with a
failure, publish and subscribe to events, extend the pipeline, write a platform's adapter for each
port, and test; and the mistakes to avoid. It follows the format of sincpro_framework's skills, so
the shared knowledge base can carry it beside them.

## License

[MIT](LICENSE)
