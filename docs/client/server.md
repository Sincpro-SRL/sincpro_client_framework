# Talking to a server

A remote service is reached through one port, `OperationTransport`: `call(operation, input)`, where
the operation is the contract's data (identity, role, and how each wire reaches it). The generated
client never names a wire; the application picks REST, JSON-RPC or a platform's gRPC adapter where
the client is made, and the Features, screens and tests stay the same.

## The problem: the screen knows the URL

A screen calls `fetch("/v1/issues/acme-3/send")` with a hand-written body type. The mobile app
copies the URL and the type. The backend adds JSON-RPC for an integration and the URL is useless
there. A retry after a timeout sends the message twice, and the trace stops at the browser.

## The engineering concept

- **Remote Facade / Gateway** ([Fowler, Gateway](https://martinfowler.com/eaaCatalog/gateway.html)):
  one object hides how a remote system is reached; callers ask for what they need.
- **Ports and Adapters** ([Cockburn](https://alistair.cockburn.us/hexagonal-architecture/)): the
  transport is an adapter behind a port the application owns.
- **Contract-generated clients** (OpenAPI generators, gRPC stubs, tRPC): the client's types come
  from the server's published contract, not from copies.
- **Idempotency keys** ([IETF draft, the `Idempotency-Key` header](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/)):
  one key per user gesture, so a retried write is applied once.

## How the industry solves it, and the alternatives

| Approach                                              | How                                                | Trade-off                                                                  |
| ----------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------- |
| `fetch` / Axios in components                         | URLs and bodies at the call site                   | Simple; one wire, types copied by hand                                     |
| OpenAPI-generated SDK                                 | A class per tag, methods per route                 | Typed; REST only, one SDK per wire                                         |
| tRPC / GraphQL clients                                | Typed calls over their own protocol                | Strong typing; the server must speak that protocol                         |
| Sincpro `OperationTransport` + generated `operations` | Operations as typed data, any wire behind the port | One client for REST, JSON-RPC and gRPC; the backend's operation identities |

## How Sincpro does it, and why

- **The operation is data.** A generated entry carries the identity (`billing.CommandIssueInvoice`,
  the same on every wire), its role, and each wire's binding (`rest`, `rpc`, `grpc`). `apiOf`
  turns a description of operations into typed methods, with no class per endpoint.
- **The wire is chosen once.** `restOperations(restTransport({ base }))`,
  `jsonRpcOperations({ endpoint })`, or a platform's adapter implement the same port.
- **The run travels with the call.** Inside a Feature the client is bound to the run, so each
  request carries `traceparent`, `sincpro-context` and the run's abort signal.
- **Writes are safe to retry.** A write goes with the `Idempotency-Key` it is given — a
  gesture's (`retryKeys()`), its run's (`AnsweredByServer`) —, and the server's `Problem` is read
  so `failureOf` classifies the failure.

```mermaid
flowchart LR
    Feature["Feature / screen"] --> Api["clientOf(transport)<br/>typed methods from operations"]
    Api --> Port["OperationTransport.call(operation, input)"]
    Port --> Rest["restOperations → POST /billing/invoices"]
    Port --> Rpc["jsonRpcOperations → billing.issue_invoice"]
    Port --> Grpc["platform adapter → /billing.v1.BillingService/IssueInvoice"]
```

## Executable example

One operation of the contract, called over JSON-RPC with a stand-in `fetch` that answers as the
server would. Swapping `jsonRpcOperations` for `restOperations(restTransport({ base }))` changes
nothing else.

```ts runnable
import assert from "node:assert/strict";

import { apiOf, jsonRpcOperations, operation } from "@sincpro/client-framework";

type CommandIssueInvoice = { customer: string; amount: number };
type ResponseInvoice = { number: string };

const operations = {
  CommandIssueInvoice: operation<CommandIssueInvoice, ResponseInvoice>({
    identity: "billing.CommandIssueInvoice",
    role: "command",
    query: false,
    entities: ["Invoice"],
    targets: {},
    rest: { method: "POST", path: "/billing/invoices" },
    rpc: { method: "billing.issue_invoice" },
  }),
};

const sent: { method: string; params: unknown }[] = [];
const server: typeof fetch = async (_url, init) => {
  const request = JSON.parse(String(init?.body));
  sent.push({ method: request.method, params: request.params });
  return new Response(
    JSON.stringify({ jsonrpc: "2.0", id: request.id, result: { number: "F-1" } }),
    { headers: { "content-type": "application/json" } },
  );
};

const billing = apiOf(
  { invoice: { issue: operations.CommandIssueInvoice } },
  jsonRpcOperations({ endpoint: "/rpc", fetch: server }),
);

const answer = await billing.invoice.issue({ customer: "ACME", amount: 60 });
assert.deepEqual(answer, { number: "F-1" });
assert.equal(sent[0].method, "billing.issue_invoice");
assert.deepEqual(sent[0].params, { customer: "ACME", amount: 60 });
```

## Reference: transports, entities and writes

A remote service is reached through a port. The generated client never names a wire: it says
which operation, with what input, and the adapter the application injects decides how it
travels.

```ts
import { clientOf } from "./adapters/generated/client";

// pick the wire; the client, the Features and the tests stay the same
const forge = clientOf(restOperations(restTransport({ base: "/v1", headers: session })));
// or clientOf(jsonRpcOperations({ endpoint: "/rpc", headers: session }))
// or clientOf(grpcOperations(channel)) — a platform's adapter, the same port

await forge.issue.send({ issue_id: "acme-3", message: "hola" }); // ResponseSendIssue
await forge.project.list({ criteria }); // a group per entity; the context's own at the top
```

The generated file holds no method: `operations` is the contract as typed data
(`operation<CommandSendIssue, ResponseSendIssue>({…})`), `api` groups them by the entity they work
on — named by the operation without the entity's name, `CommandSendIssue` → `issue.send` —, and
`apiOf` implements that description. A method is changed where the client is made, keeping its
signature; the original carries the run like any other call:

```ts
const forge = clientOf(transport, {
  issue: { get: (original) => (input, options) => kept(input) ?? original(input, options) },
});
```

| Piece                             | What it does                                                                                                                             |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `OperationTransport` port         | `call(operation, input, options)`: an operation by who it is, over any wire                                                              |
| `apiOf(description, transport)`   | a description of operations, implemented: each a typed method; `overrides` replace one                                                   |
| `restOperations(transport)`       | over REST: the path from the input, a Query's and a DELETE's query, a Command's body                                                     |
| `jsonRpcOperations({ endpoint })` | over JSON-RPC 2.0: one `POST`, the operation's method, its input as named params                                                         |
| `restTransport({ base })`         | REST over `fetch`: `Idempotency-Key`, the server's `Problem`, model versions, Parquet                                                    |
| `memoryTransport(tables)`         | the same REST server in memory, copying by the wire's rules — for tests and demos                                                        |
| `assignableValues(route, values)` | an `Edit`'s values as the server reads them, for a memory `handle`                                                                       |
| `entity(key, definition)`         | A model defined independently of its operations                                                                                          |
| `records(model, operations)`      | The operations a consumer uses for that model                                                                                            |
| `readPage(t, entity, criteria)`   | a page of an entity through its `search`, grouped or not, over any wire                                                                  |
| `readRecord(t, entity, id)`       | one record through its `get`, with the caller's draft when the entity keeps them                                                         |
| `retryKeys()`                     | one `Idempotency-Key` per gesture, kept while a retry may repeat it                                                                      |
| `guardedTransport(t, breaker)`    | every call of a transport through a circuit breaker                                                                                      |
| `boundedContextOperations(…)`     | bounded contexts as a transport: each call one of their use cases, one's own or the server's ([service layer](../core/service-layer.md)) |
| `screensOperations(transport)`    | every operation a screen calls runs as a use case of `screens`: traced and reported                                                      |
| `markedAs(wrapper, inner)`        | a wrapper of the screens' operations keeps their mark: one `screens` context, not two                                                    |
| `parquetDecoder` (`./parquet`)    | large pages read as Parquet through the same transport                                                                                   |

Inside a Feature, inject the generated client as it is: the run binds it, so every call carries
its trace (`traceparent`), its context (`sincpro-context`) and its signal — as headers over HTTP,
as metadata where a platform's adapter puts them.

A screen reads and writes through the same operations, never through a route. An entity is an
index over them — which is its `search`, its `get`, its `edit`, its trash, its history, its
export, and its Commands by name — read off the contract by the generator, so an entity exists
over JSON-RPC as over REST. `readPage` asks its `search` with the criteria as plain JSON (REST
writes it in `?criteria=`, JSON-RPC as its params) and reads the answer as `pageFrom` reads any
page; `readRecord` asks its `get` with the id in the field the operation names, and reads the
one field of its own beside the envelope (`recordOf`). The definition of the model is the
contract's (`metasOf`) or one a platform keeps, given as `meta`: an answer says only its version.

```ts
const operations = screensOperations(restOperations(restTransport({ base: "/v1" })), "web");
const page = await readPage(operations, issues, criteria<Issue>().limit(20), { meta });
const { record, draft } = await readRecord(operations, projects, "acme");
await operations.call(
  issues.operations.commands.send,
  targeted(issues, send, "acme-3", { message }),
);
```

An edit — the backend's `Edit`, role `edit` — creates a record under the key its caller names.
Its generated method mints one when the input names none (`newEntityId`, a UUID v7, as the
server would), so `forge.project.edit({ values, action: "save" })` creates a project over any
wire, REST's `PUT /projects/{id}/edit` included. A screen that keeps a draft of a new record
names its key once, so every save of the draft reaches the same record. A Command that answers
nothing — a `DELETE`'s 204 — resolves `null`, never `undefined`, over REST and in memory alike.

A `DELETE` — the backend's `Delete`, role `delete`, an entity's `delete` — is read from its
URL, never from a body. `restTransport` sends its fields in the query string, as the server decodes
them (plain values as text, anything else as JSON): `DELETE /projects/acme?dry_run=true` answers
the `Preview` of what would go, and `origin_version` refuses a delete of a record that moved on.
Sent in a body they are dropped, and a rehearsal would run the real delete.

Each write says whether it can be run dry (`dryRunnable`). One that cannot is a write even when it
is asked with `dry_run: true`: its server does not know the word, and would do the whole thing. So
it is announced as a change, and refused inside what only reads.

A record's conversation — the backend's `EntityConversation` — is eight more roles of its entity,
each on one record: `timeline` (its messages, and its events when asked, newest first; `after=`
what is newer), `post_message`, `edit_message`, `change_message` (delete, restore, redact, pin,
unpin), `react_to_message`, `message_revisions`, `follow` (at a `level` — `all`, `mentions`,
`nothing` —, or stop) and `mark_read` (which clears the caller's badge of it); `receive_message` is
what a provider's webhook calls, never a screen. A `timeline` with `thread_id` reads one thread and
answers its `root`; each message of the main timeline says its `replies`.

A chat — sincpro_framework's `Chat`, a direct message, a group or a channel — is an entity like any:
its conversation is the same roles, and its own are `open_chat`, `open_direct_chat` (the one chat
with a person), `change_chat_members`, `edit_chat` and `chat_list` (the caller's chats, newest
activity first, each with `unread`, `notified` — the badge — and `level`).

A trash — the backend's `Archive`, `Restore` and `Purge`, roles `archive`, `restore` and `purge` —
is three more operations of an entity: `archive` and `restore` by the record's key, `purge` over the
whole collection (`older_than`, a duration as the contract writes it: `"P30D"`). Each answers
nothing — `null` — or, with `dry_run: true`, the `Preview` of what it would do; a purge's says how
many would go (`data: { count }`). The trash itself is the entity's list asked for what is
archived (`archived: "only"`, @sincpro/criteria 2.8): every other search leaves an archived record
out (`excluded` by default; `included` brings both), and a read by the record's key finds it.
`memoryTransport` reads an archivable table — one with `archived_at` — by the same rule: only a
condition on the record's own `archived_at` turns the default off, never one inside a `through`.
A day, «today» and a month are the call's: of the `timezone` its context header names, else of the
zone the screen reads in.
A chooser over such a list carries its `archived` apart from its cut —
`chooserRef(query, scope, archived)`, read back by `archivedOfRef` —, as a criteria keeps it apart
from its selection.

Made over `boundedContextOperations(…)` instead of a wire, the same calls are use cases of their
bounded contexts, where an application adds its own code: [the service layer](../core/service-layer.md).

A wrapper over the screens' operations — a cache, a guard — keeps their mark, so the screens are
not made twice: `guardedTransport` does it, and a platform's own wrapper calls
`markedAs(wrapper, inner)`. One span then answers each screen call, whether the wrapper answered
it from its own memory or not.

### What a write changed

A client keeps what it read — a cache, a list on screen, a record — and every one of them goes
stale when a write lands, whoever wrote it. So every write says so: `restOperations` and
`jsonRpcOperations` announce each Command on the process's change feed (`processChanges`),
whether it came from a screen or from a use case's generated client, answered or refused. A
Query, a preview and a dry run announce nothing. A change is said in the contract's words — the
operation, its entities, the keys of the records it named —, the same over every wire. A reader
follows the feed, never the writer's transport:

```ts
import { processChanges } from "@sincpro/client-framework";

// { operation: "shop.CommandPayOrder", entities: ["Order"], keys: { Order: ["O-7"] } }
const stop = processChanges.follow((change) => forget(change.entities, change.keys));
stop();
```

What a change touches is each reader's to decide: the records it named, or every reading of an
entity when it named none (a Command that creates). An adapter given `changes` announces there
instead (a test, one that must not be heard), and a platform's own adapter (gRPC) wraps its call
in `announced(feed, operation, input, call)`.

### How an operation reaches the server

A screen calls an operation; it never writes a route. The contract says, per operation, how each
wire reaches it (`bindings`), and the REST adapter reads it:

| The binding says              | What is sent                                                                                 |
| ----------------------------- | -------------------------------------------------------------------------------------------- |
| `GET /pedidos/{id}`           | `{id}` taken from the input, every other field in the query string (a non-plain one as JSON) |
| `POST /pedidos/{id}/mensajes` | `{id}` from the input, the rest as the JSON body                                             |
| `DELETE /pedidos/{id}`        | `{id}` from the input, the rest in the query string                                          |

A field the path names is required: a missing one fails before anything travels. When the server
moves a route, the client is generated again from the new contract and no screen changes.

### An interaction, member by member

An interaction (sincpro_framework's `Interaction`) is one process several calls build — a
wizard, a cart two devices share. Its generated group holds every operation: the ones its class
wrote and the ones the framework adds (`start`, `read`, `list`, `heartbeat`, `presence`,
`history`, `release`). `interactionSession` makes each one a function of what it takes:

```ts
import { interactionSession } from "@sincpro/client-framework";

const asistente = interactionSession(operations, api.asistenteDeCuotasInteraction, redraw);
await asistente.start({ id: "generar-cuotas" }); // opens it, or joins it when it is open
await asistente.responder({ respuestas }); // the id and the version go by themselves
asistente.snapshot(); // { id, version, topic, state, allowed, present }
await asistente.beat("tab-1", "cuotas"); // who is here, and what each is doing
```

A wrong member or a wrong input does not compile. A write another client won first (409) reads
the interaction again before the refusal is thrown, so the screen shows what won. The envelope's
`topic` is what a screen listens to (`noticeHub`) to read again when someone else writes.

### What changed on the server

What another person, another device or the server itself wrote reaches a screen as a notice —
sincpro_framework's `ChangeNotice`: a topic and where it stands now, never the data. The read
answers its topic (an interaction's envelope, a timeline's `topic` and `position`, the inbox's);
the screen holds the position it read and, when a notice tells another, reads again through the
same operation. Every topic of a screen travels on one line (`noticeHub`) over the platform's
`EventSource` (`serverSentNotices`, `GET /changes`):

```ts
import { noticeHub, serverSentNotices } from "@sincpro/client-framework";

const hub = noticeHub(
  serverSentNotices({ url: "/api/changes", EventSource: globalThis.EventSource }),
);
// { topic: "conversation:shop.Order:0192…", position: "0193…" }
const stop = hub.watch(page.topic, page.position, () => readTheTimelineAgain());
stop();
```

A notice at the position held says nothing; another is told once. The line is opened again when
the topics change — settled for a moment, so a screen that mounts five panels opens one —, ends
every five minutes and reconnects (each topic is authorized again). One the server refused — a
session that ended — is opened again after a few seconds, longer each time, and at once on
`hub.reconnect()`, which an application calls once it renewed its session. Not the change feed: that is this process's writes, heard by its own readers;
a notice is anyone's write, told by the server. A phone gives its `EventSource` polyfill.

### Sending a file

A file never travels inside a Command — sincpro_framework takes none (#364). A Command asks the
backend for an upload id, the file's bytes go to it, and the next Command names the id: the same
request whether the bytes land on the service (`PUT /files/uploads/{id}`) or on a bucket's
presigned URL. `uploadTo` sends them raw — never a form, never base64 — with the progress a screen
draws and the signal that cancels it:

```ts
import { uploadTo } from "@sincpro/client-framework";

const kept = await uploadTo(transport, `/files/uploads/${id}`, file, signal, {
  onProgress: ({ loaded, total }) => setProgress(loaded / total),
}); // { key, size, content_type } — null from a bucket
```

`restTransport` sends it over `XMLHttpRequest` where the platform has one (a browser, React
Native), the only way to watch a body leave, and over `fetch` elsewhere, telling the progress once
at the end. A link that is a path is the service's, at the origin of `base`, and gets its headers
— the token, the trace —; a full URL of another origin (a bucket) gets none of them. Inside a use
case the bound transport carries the run's trace and signal, as every other call.

A refusal is a `TransportError` whose problem says why by `reason`: `FILE_TOO_LARGE` (413,
`max_bytes`), `FILE_TYPE_NOT_ALLOWED` (422, `allowed`, `found`), `FILE_EMPTY` (422),
`PUBLICATION_EXPIRED` / `PUBLICATION_USED_UP` (410: ask for a new id), `PUBLICATION_FORGED` /
`PUBLICATION_WRONG_ACCESS` (403), `PUBLICATION_UNKNOWN` (404). What a file may be is read from
`problem.extensions`, never written in a screen.

### Acting on many records

What a person chose — or a script found — is a `Selection`: a value, plain data, never a store.
THESE records by their keys (`chosen(keys)`), or EVERY ONE a question matches but some
(`allMatching(question, total)`, then `toggled` unticks one). `criteriaOf` is the one question
that asks for exactly them; `keysOf` reads their keys when someone needs them, as one page of
references, and refuses past a ceiling (`SelectionTooLarge`) instead of answering a part.

```ts
const recipients = toggled(
  allMatching({ field: "company", operator: "=", value: "SINCPRO" }, 37),
  "C-9",
);
sizeOf(recipients); // 36
const keys = await keysOf(recipients, {
  transport: operations,
  entity: contacts,
  identity: "id",
  limit: 200,
});
```

`runBatch` is `for rec in self:` — a step once per item, one outcome per item, a failure that
item's and never the batch's. The step is any work for one item; through a bounded context each
item is its own use case (span, context, error handling):

```ts
const result = await runBatch(
  keys,
  (key, { signal }) =>
    billingBoundedContext.execute(new CommandConfirmInvoice(key), { signal }),
  {
    concurrency: 1,
    signal,
    onOutcome: (outcome, { settled, total }) => progress(settled, total),
  },
);
result.outcomes; // [done F-1, failed F-7 (conflict: ALREADY_CANCELLED), done F-9]
```

In order by default; `concurrency` runs more at once, the outcomes still in the items' order.
`stopOnFailure` starts nothing after a failure; a cancelled batch skips what had not started and
hands its signal to what runs. `BatchResult` is sincpro_framework's (#185, «per index, the answer
or the problem»): a batch the server runs at once, when the backend has one, answers the same.

### Writing an adapter for another wire

An adapter is one function: read the operation's binding for its wire, send the input, answer the
answer, and fail with errors `failureOf` reads.

```ts
function grpcOperations(channel: Channel): OperationTransport {
  // bindable: a run it is injected in gives each call its trace, its context and its signal
  return bindableOperations({
    async call(operation, input, options) {
      const method = operation.grpc?.method;
      if (!method) throw new OperationNotPublished(operation.identity, "gRPC");
      try {
        return await channel.unary(method, input, {
          metadata: options?.headers, // traceparent, sincpro-context
          signal: options?.signal,
        });
      } catch (error) {
        const code = (error as { code: number }).code;
        throw Object.assign(error as Error, { failureKind: kindOfGrpcCode(code) });
      }
    },
  });
}
```

Every operation in `operations` carries its identity and each wire's binding (`rest`, `rpc`,
`grpc`, `mcp`); an operation the adapter's wire does not publish is `OperationNotPublished`
(`not_found`), never guessed.
