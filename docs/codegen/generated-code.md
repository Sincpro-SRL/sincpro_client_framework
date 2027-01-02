# Generated code

`sincpro-client generate` reads the contract a `sincpro_framework` service exports
(`export-client-contract`) and writes, for one bounded context, the types of its models,
Commands, Responses and events, what each entity is, and the typed client over its operations. The
generated code is **types and data, never classes**, and it is written again whole on every run:
nobody edits it.

## The problem: the client's types are a copy

The web team writes `interface Issue` by hand from the backend's DTO. The backend adds a required
field and renames another; the web app compiles and fails at runtime. The mobile app has a third
copy. A new operation needs a new method in each client, written by whoever remembers.

## The engineering concept

- **Schema-first / contract-first code generation** (OpenAPI Generator, `protoc`, GraphQL Code
  Generator): types and clients are produced from the published schema, so they cannot drift.
- **Published Language** (Evans, context mapping): the bounded context publishes the language its
  consumers use; the consumer translates at its boundary instead of sharing the server's model.
- **Generated code is never edited** ([the generation gap pattern](https://martinfowler.com/dslCatalog/generationGap.html)):
  hand-written code sits beside it, so regeneration never loses work.

## How the industry solves it, and the alternatives

| Approach                  | What is generated                               | Trade-off                                                                                  |
| ------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------ |
| OpenAPI Generator         | A class per tag, models as classes              | REST only; one SDK per wire; classes to instantiate                                        |
| tRPC                      | Nothing: types inferred from the server code    | Zero codegen; server and client in one TypeScript monorepo                                 |
| GraphQL Code Generator    | Types per query                                 | Strong; GraphQL only                                                                       |
| `sincpro-client generate` | Types + typed operation data + entities by role | Any wire behind one port; the backend's identities and roles; layered by the app's folders |

## How Sincpro does it, and why

- **Types, not classes.** A model, a Command and a Response are TypeScript types; an operation is
  typed data (`operation<CommandSendIssue, ResponseSendIssue>({…})`). Nothing is instantiated, so
  nothing is shipped twice and a minifier changes nothing.
- **Each file in its layer.** Models, Commands, events and entities go to `domain/generated/`; the
  client, the entities and the contract snapshot go to `adapters/generated/`, mirroring the backend's
  layers so an application's folders stay the same as the server's.
- **What a datum is, apart from who has it.** `domain/generated/metas.ts` says the fields of each one
  (`dueMeta`, [its structure](../records/structures.md)), and no word of a server: a rule of the domain
  names it, and an application with its data on the device uses it with no client in its bundle.
- **Who answers, by what it is for.** `adapters/generated/entities.ts` says which operation answers each
  thing asked of many (`collection`), of one (`record`) and of what is said about it (`conversation`), so a
  screen builds a list or a form from that, not from a route. A command is of what its input names: one
  record, several at once, or none yet.
- **The bus recognizes generated entries.** A Feature registered for `operations.X` or
  `events.X` is dispatched by identity, so generated Commands and events need no class.

```mermaid
flowchart LR
    BE["sincpro_framework<br/>export-client-contract"] --> C["project.contract.json"]
    C --> G["sincpro-client generate"]
    G --> D["domain/generated: models, commands, events, metas"]
    G --> A["adapters/generated: client, entities, contract"]
    D --> A
    A --> App["clientOf(transport) · useCollection(dueEntity.collection)"]
```

## Executable example

The generator is also a library: `generatedFilesOf` answers each file by its path. Here it runs
over a contract the backend exported (a fixture of this repository):

```ts runnable
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { generatedFilesOf } from "@sincpro/client-framework/codegen";

const contract = JSON.parse(
  readFileSync("tests/support/forge-contract/project.contract.json", "utf8"),
);
const files = generatedFilesOf(contract, { domain: "project", base: "/v1" });

assert.deepEqual(Object.keys(files).sort(), [
  "adapters/generated/client.ts",
  "adapters/generated/contract.ts",
  "adapters/generated/entities.ts",
  "domain/generated/commands.ts",
  "domain/generated/index.ts",
  "domain/generated/metas.ts",
  "domain/generated/models.ts",
]);
assert.match(
  String(files["adapters/generated/client.ts"]),
  /CommandCancelIssue: operation<dto\.CommandCancelIssue, dto\.ResponseCancelIssue>\(\{/,
);
```

What it writes of an entity reads as what it is:

```ts
export const issueEntity = defineEntity({
  name: "Issue",
  boundedContext: "project",
  meta: issueMeta,
  collection: {
    search: operations.CommandListIssues,
    commands: { open: operations.CommandOpenIssue },
  },
  record: {
    get: operations.CommandGetIssue,
    history: operations.CommandListIssueEvents,
    commands: { send: operations.CommandSendIssue, cancel: operations.CommandCancelIssue },
  },
});
```

## Reference: the commands and the files

```bash
python -m sincpro_framework.entrypoints export-client-contract app.http:gateways contracts [--events]
sincpro-client generate contracts/project.contract.json --out src/domains/project --domain project
sincpro-client scaffold contracts/project.contract.json --out src/domains/project
sincpro-client check --root src
```

`generate` writes, from the contract the backend exports — never edited, written again whole —,
each file in the layer it belongs to, under the bounded context's folder (`--out`):

| File                             | What                                                                                                                    |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `domain/generated/models.ts`     | the entities and value objects: a type per model, and the definitions they hold                                         |
| `domain/generated/commands.ts`   | every operation's Command and Response, and the `<Name>Input` a caller sends                                            |
| `domain/generated/events.ts`     | the domain events and `DomainEvent`, their union — when the contract carries them                                       |
| `domain/generated/index.ts`      | the three, re-exported, types alone: `import type * as remote from "../domain/generated"`                               |
| `domain/generated/metas.ts`      | what each datum is: a `MetaOf<T>` per model with an identity — `dueMeta`                                                |
| `adapters/generated/client.ts`   | `operations` (typed data), `api` (by entity), `Api`, `clientOf(transport, overrides?)`, `events`                        |
| `adapters/generated/entities.ts` | a `defineEntity` per model — `dueEntity` —: which operation answers for many, for one and for its conversation          |
| `adapters/generated/contract.ts` | the contract snapshot (`domain/generated/contract.json`), typed as a `ClientContract`, for `metasOf` and `eventMetasOf` |

The backend keeps them apart — the domain's words, the application layer's DTOs, the facts, the
adapters to another system —, and so does the application: each beside its own code of that layer.
A shared definition goes with the first kind that names it (the models, then the operations, then
the events), and a file that names one written elsewhere imports it from there.

Each method takes the operation's input and answers its answer, as `commands.ts` types them — a
search answers its `Response…` with its records and cursor, as the backend's callers get it, on
every wire. `scaffold` writes, once, the application's own files: its dependencies (the client
over the `operations` the application exports — `--operations <module>` — and the server that
answers), its `framework.ts` (the service bases with every dependency typed, and the instance),
`services/client.ts` (the typed client over the bounded context: its own services, and the
server for every other operation — [the service layer](../core/service-layer.md)) and the two indexes — `services/index.ts` and
`entrypoints/index.ts`, the context's door. `check` enforces the application's layers, the
bounded-context boundaries (a context is entered by its `entrypoints/` only; its root holds no
file) and that an index only exports.

**An operation the contract places.** An operation may carry its `group` and its `member`: it goes
there whatever entity it works on, its name in camel case, and one with an empty group goes at the
top. A service's testing contract (sincpro_framework's `TestingProxy`) places every operation, so an
end-to-end test in TypeScript prepares and checks a service with names the editor completes:

```ts
import { restOperations, restTransport } from "@sincpro/client-framework";
import { clientOf } from "./payments_testing/adapters/generated/client";

const payments = clientOf(restOperations(restTransport({ base: "http://127.0.0.1:9900" })));

await payments.reset();
const created = await payments.seeds.aPaymentWaiting({ member_name: "Juan" });
await payments.simulate.paymentGatewayCharge({ failure: "GatewayClosed", times: 1 });
// … the test acts on the application, in the browser …
const payment = await payments.records.payment({ id: created.payment });
```

On an environment others reach, the transport sends its token:
`restTransport({ base, headers: { "x-sincpro-test-token": token } })`.

**Domain events, on demand.** A backend leaves its events out of the contract unless it is
exported with `--events`. Then each event is a type as it is received — every field present,
`name` its wire name as a literal — and `DomainEvent`, their union, narrows by `name`:

```ts
import type * as remote from "./domain/generated";

function subjectOf(event: remote.DomainEvent): string {
  switch (event.name) {
    case "project.issue.v1.closed":
      return event.issue_id; // remote.IssueClosed
    // …
  }
}
```

`events` in `adapters/generated/client.ts` says, per event, its wire name and whether the bounded context records it
(its aggregates' own) or handles it (a Feature subscribes).

The words of each event's fields are in the contract too (sincpro_framework 3.37.1 or later):
`eventMetasOf(contract)` reads the snapshot — `contract` from `adapters/generated/contract.ts`,
the `domain/generated/contract.json` already typed — into one
definition per event, by its wire name, as `metasOf` does for the models. What one occurrence
says — what happened, the record, who — travels in the event itself (`label`, `entity_display`,
`actor`).

```ts
const metas = eventMetasOf(contract);
labelOf(metas["project.issue.v1.closed"], "reason", "es"); // "Motivo"
```

### Types, not classes

What is generated is the remote service's contract and an adapter over it, so it is written as
types; the application's own Commands are classes, written by hand.

- **The wire is JSON, and a type says it exactly.** A decimal is text, a day is text, a page is
  `{ items, count, cursor }`. A class around that JSON would claim more than it holds unless
  every field had a reader; a type claims nothing it does not hold.
- **The local bus routes by class, and the remote contract must not reach it.** A generated
  class extending `Command` could be registered and executed locally — the confusion between a
  remote operation and a local use case this package keeps apart. A remote call happens inside
  a local Feature, through the injected client.
- **Events read best as a union.** A stream of facts — a queue, a history page — is narrowed by
  `name`, with no registry of constructors to rebuild each one.
- **The types run nothing.** `domain/generated/index.ts` adds no byte to a bundle and no side effect; a
  contract of three hundred models costs nothing at runtime. What a datum is — `metas.ts` — is
  data, and a bundle has the ones its screens name.

A local class takes the contract's shape and stays checked against it:

```ts
import type * as remote from "../domain/generated";

class CommandCancelIssue
  extends Command<ResponseCancelIssue>
  implements remote.CommandCancelIssue
{
  constructor(readonly issue_id: string) {
    super();
  }
}
```

The generated name and the local one may be the same — the backend's —, so the generated ones
are imported under their own (`remote`). Validating and converting what arrives (a decimal into
`Decimal`) is a reader's job, not a class's: generated readers are the next step, when a use
needs them.
