# Execution context

The context is the set of values every use case runs with (the tenant, the company, the time
zone) without passing them through every Command. It has levels: the process's, the bounded
context's and a scope's. A root execution reads them once; its Features inherit that snapshot; and
what travels goes to the server in the `sincpro-context` header, where `sincpro_framework` reads
it as its own execution context.

## The problem: the company id in every signature

A multi-company app passes `company_id` through every screen, hook, Command and request. One call
forgets it and the server answers with the default company's data. Two tabs open on two companies
overwrite a global variable, and a background sync runs with whatever company the last screen set.

## The engineering concept

- **Context propagation** ([OpenTelemetry context](https://opentelemetry.io/docs/concepts/context-propagation/),
  [W3C Baggage](https://www.w3.org/TR/baggage/)): values bound to the current execution, carried
  across process boundaries in a header.
- **Ambient context with explicit scopes**: a nested scope adds or overrides values for one call
  without changing what others see, like React's context providers or .NET's `AsyncLocal`.

## How the industry solves it, and the alternatives

| Approach                          | How                                                  | Trade-off                                                              |
| --------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------- |
| Pass ids as arguments             | Every function takes them                            | Explicit; noisy and easy to forget                                     |
| Global variable / singleton store | One current value                                    | Two tabs or concurrent jobs overwrite each other                       |
| React context                     | Values down the component tree                       | UI only; a use case or a script cannot read it                         |
| Sincpro levels + scopes           | Process, bounded context and scope, snapshot per run | Reachable from any use case; travels to the backend as its own context |

## How Sincpro does it, and why

- **Snapshot per root run.** A run reads the levels once; its Features see the same snapshot, so
  a value changed mid-run never splits one action across two companies.
- **Scopes for one call.** `scoped({ company_id: 2 }).execute(...)` runs with more context and the
  same service instances.
- **The store is a port.** `memoryContexts()` is the default; a browser, a phone or a server render
  plugs its own `ContextStore`. `values` is the same object until it changes, so React's
  `useSyncExternalStore` can read it.
- **The time zone is context.** «Today» is the company's, not the device's: the run reads
  `timezone` from its context, as the backend does to cut `today` and `period`.

```mermaid
flowchart LR
    P["processContext<br/>tenant_id: acme"] --> Run
    B["sales.context<br/>warehouse_id: 4"] --> Run
    S["scoped({ company_id: 2 })"] --> Run["one root run: snapshot"]
    Run --> F["Features read this.context"]
    Run -->|"sincpro-context header"| BE["backend execution context"]
```

## Executable example

Three levels, merged into one snapshot a Feature reads:

```ts runnable
import assert from "node:assert/strict";

import { BoundedContext, Command, servicesWith } from "@sincpro/client-framework";
import { processContext } from "@sincpro/client-framework/context";
import { TENANT_ID } from "@sincpro/client-framework/observability";

class CommandWhere extends Command<string> {}

const { Feature } = servicesWith<object>();
const sales = new BoundedContext<object>("sales");

class Where extends Feature<CommandWhere, string> {
  execute(): string {
    const { tenant_id, warehouse_id, company_id } = this.context as Record<string, unknown>;
    return `${String(tenant_id)}/${String(warehouse_id)}/${String(company_id)}`;
  }
}
sales.feature(CommandWhere, Where, { name: "Where" });

processContext.set({ [TENANT_ID]: "acme" });
sales.context.set({ warehouse_id: 4 });

assert.equal(await sales.scoped({ company_id: 2 }).execute(new CommandWhere()), "acme/4/2");
assert.equal(await sales.execute(new CommandWhere()), "acme/4/undefined");

processContext.set({ [TENANT_ID]: undefined });
```

## Reference: levels, store and time zone

From `@sincpro/client-framework/context`.

The values every use case runs with — the tenant, the company —, in levels: the process's, the
bounded context's, a scope's. A root execution reads them once; its Features inherit that
snapshot, and what travels goes to the server in `sincpro-context`.

```ts
processContext.set({ [TENANT_ID]: "acme" });
salesBoundedContext.context.set({ warehouse_id: 4 });
await salesBoundedContext.scoped({ company_id: 2 }).execute(new CommandQuote(1));
```

Where the values live is a port (`ContextStore`): synchronous reads, a version per change and an
optional `watch`. `memoryContexts()` is the default; a browser, a phone or a server render plugs
its own. `values` is the same object until it changes, so a screen can hand it to React's
`useSyncExternalStore`.

### Whom it runs for

The tenant and the user are said under the same keys here and on the server, and each key has its name:

| Name        | Key         | Where it is said                                                               |
| ----------- | ----------- | ------------------------------------------------------------------------------ |
| `TENANT_ID` | `tenant_id` | The context, and the header it travels in: the server's `ContextKey.TENANT_ID` |
| `USER_ID`   | `user_id`   | The context (`ContextKey.USER_ID`), and every span, log line and report        |
| `TENANT`    | `tenant`    | Every span, log line and report                                                |

```ts
processContext.set({ [TENANT_ID]: session.tenant, [USER_ID]: session.user });

tenantOf(this.context, processIdentity()); //  "acme": whatever key the application keeps it under
userOf(this.context, processIdentity()); //  "ana"
```

An application that calls its tenant otherwise (`company_id`) names it once, in
`configureProcess({ identity: { release, keys: { tenant: "company_id" } } })`, and its lines and reports
say it. The server reads `tenant_id`.

### The time zone of a run

A run reads days and times in the zone its context says, not in the device's: a user in La Paz
looking at a company in Madrid sees «today» as Madrid's. The zone is the context's `timezone` —
the key sincpro_framework reads to cut `today` and `period` —; with none, the process's zone
(`installTimeZone`, else the platform's).

```ts
await salesBoundedContext.scoped({ timezone: "Europe/Madrid" }).execute(new CommandQuote(1));

const zone = timeZoneOf(this.execution); // or timeZoneOf(context)
dayOf(instant, zone); // «today» for that company
```

The context travels to the server in `sincpro-context`. When the context names no `timezone`, the
header carries the zone the screen reads in (`timeZoneNow()`: the one `installTimeZone` set, else
the platform's), so the server cuts months, weeks, days and hours on that clock. A context that
names one keeps it. An application that keeps the zone under another key names it —
`configureProcess({ timeZone: { keys: ["company_zone", "timezone"] } })`, the first found wins —,
but the backend reads only `timezone`: a zone under another key is the client's alone.
