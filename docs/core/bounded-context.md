# Bounded context

A `BoundedContext` is the bus of one part of the business on the client: it holds the Commands
that part answers, the Features and ApplicationServices that answer them, and the dependencies
they count on. A screen, a script or a test asks it `execute(command)` and gets a typed Response,
whether the work runs in the browser, in React Native or on the server.

## The problem: business logic scattered across screens

A sales app computes a quote's total in the cart screen, again in the checkout screen, and again in
the offline sync job, each with the tax rate read from somewhere else. When the tax changes, two of
the three are updated. The web and mobile apps each have their own copy. Nothing traces which
screen computed what, and a test of the rule needs a rendered screen.

## The engineering concept

- **Command Bus / Mediator** ([GoF Mediator](https://refactoring.guru/design-patterns/mediator);
  [MediatR](https://github.com/jbogard/MediatR) in .NET): the caller sends a message and one handler
  answers it, so callers do not know handlers.
- **Application service / use case** ([Evans, DDD](https://www.domainlanguage.com/ddd/);
  [Clean Architecture](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html)):
  each user intention is one class with one `execute`, independent of UI and transport.
- **Bounded context** (Evans): the boundary inside which a model and its language are consistent.
  Here it is also the unit of registration and dependency injection.

## How the industry solves it, and the alternatives

| Approach                                       | How                                                            | Trade-off                                                               |
| ---------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Logic in components / hooks                    | Each screen computes what it needs                             | Fast to start; duplicated, untestable without rendering                 |
| State managers (Redux thunks, Zustand actions) | Actions mutate a store                                         | Good for UI state; business rules mixed with view state                 |
| DI containers (InversifyJS, NestJS)            | Classes resolved by a container, often with `reflect-metadata` | Powerful; heavy for a client bundle, decorators metadata at runtime     |
| Sincpro `BoundedContext`                       | Commands dispatched to Features, dependencies per context      | The backend's model on the client; no DI library, no `reflect-metadata` |

## How Sincpro does it, and why

The client mirrors `sincpro_framework`'s application layer on purpose: a developer reads the same
Command, Feature and ApplicationService on both sides, and a generated client speaks the backend's
operation identities. The details below (dependencies per context, one singleton per generation,
names that survive a minifier, composition through `featureBus`) are the client's answers to the
constraints of bundlers and of running in a browser.

```mermaid
flowchart LR
    Screen["screen / script / test"] -->|"execute(CommandQuote)"| BC["BoundedContext sales"]
    BC --> AS["ApplicationService Quote"]
    AS -->|"featureBus.execute(CommandTotal)"| F["Feature Total"]
    F --> Deps["dependencies: prices, taxRate"]
    F -->|"ResponseTotal"| AS --> Screen
```

## Executable example

A quote total computed by a Feature, composed by an ApplicationService, with its dependencies
supplied once to the context:

```ts runnable
import assert from "node:assert/strict";

import { BoundedContext, Command, servicesWith } from "@sincpro/client-framework";

class PriceList {
  of(sku: string): number {
    return sku === "a1" ? 100 : 0;
  }
}

interface SalesDependencies {
  prices: PriceList;
  taxRate: number;
}

const { Feature, ApplicationService } = servicesWith<SalesDependencies>();
const sales = new BoundedContext<SalesDependencies>("sales");
sales.addDependency("prices", new PriceList());
sales.addDependency("taxRate", 0.13);

class ResponseTotal {
  constructor(readonly total: number) {}
}

class CommandTotal extends Command<ResponseTotal> {
  constructor(
    readonly sku: string,
    readonly quantity: number,
  ) {
    super();
  }
}

class CommandQuote extends Command<ResponseTotal> {
  constructor(
    readonly sku: string,
    readonly quantity: number,
  ) {
    super();
  }
}

class Total extends Feature<CommandTotal, ResponseTotal> {
  execute(command: CommandTotal): ResponseTotal {
    const unit = this.prices.of(command.sku) * (1 + this.taxRate);
    return new ResponseTotal(Math.round(unit * command.quantity * 100) / 100);
  }
}
sales.feature(CommandTotal, Total, { name: "Total" });

class Quote extends ApplicationService<CommandQuote, ResponseTotal> {
  execute(command: CommandQuote): Promise<ResponseTotal> {
    return this.featureBus.execute(new CommandTotal(command.sku, command.quantity));
  }
}
sales.appService(CommandQuote, Quote, { name: "Quote" });

const answer = await sales.execute(new CommandQuote("a1", 3));
assert.ok(answer instanceof ResponseTotal);
assert.equal(answer.total, 339);
```

## Reference and details

From `@sincpro/client-framework/core`.

The rest of this page is the reference: how a context is laid out, registered and replaced.

### Layout of a context

Laid out as a backend's context (`sincpro_mcp_odoo/domains/helpdesk`): what its services count on
(`dependencies.ts`), its bases and its instance (`framework.ts`), and one file per use case.

```ts
// domains/sales/infrastructure/dependencies.ts — the backend's DependencyContextType
export interface SalesDependencies {
  prices: PriceList;
  taxRate: number;
}
export function registerDependencies(boundedContext: BoundedContext<SalesDependencies>) {
  boundedContext.addDependency("prices", new PriceList());
  boundedContext.addDependency("taxRate", 0.13);
  return boundedContext;
}

// domains/sales/infrastructure/framework.ts — the bases inherit every dependency, typed
export const { Feature, ApplicationService } = servicesWith<SalesDependencies>();
export const salesBoundedContext = registerDependencies(
  new BoundedContext<SalesDependencies>("sales"),
);

// domains/sales/services/quote/total.feature.ts
export class CommandTotal extends Command<ResponseTotal> {
  constructor(
    readonly sku: string,
    readonly quantity: number,
  ) {
    super();
  }
}

@salesBoundedContext.feature(CommandTotal)
export class Total extends Feature<CommandTotal, ResponseTotal> {
  execute(command: CommandTotal): ResponseTotal {
    this.logger.info("Totalling", { quantity: command.quantity });
    const unit = this.prices.of(command.sku) * (1 + this.taxRate); // declared nowhere else
    return new ResponseTotal(unit * command.quantity);
  }
}

// domains/sales/services/quote/quote.app-service.ts
@salesBoundedContext.appService(CommandQuote)
export class Quote extends ApplicationService<CommandQuote, ResponseTotal> {
  execute(command: CommandQuote): Promise<ResponseTotal> {
    return this.featureBus.execute(new CommandTotal(command.sku, command.quantity));
  }
}

const answer = await salesBoundedContext.execute(new CommandQuote("a1", 3)); // ResponseTotal
```

A Command names, by its type, the Response it answers: `execute` infers it, with no second
argument (the backend's `bus(dto, ResponseType)` is accepted too, and checked in TypeScript
only). A Response may be a class, a plain object, a page, a primitive or `void`.

- **Dependencies are the context's, never a service's.** `servicesWith<SalesDependencies>()` gives
  the bases every dependency typed on `this` — the backend's `class Feature(_Feature,
DependencyContextType)` —; `addDependency` supplies them, and reading one never supplied fails.
  A replacement names what it replaces: `addDependency(name, next, { replaces: previous })`.
- **The framework names a service when it registers it**: the name the registration gives
  (`{ name: "Total" }`), else its class, as the code wrote it — a standard decorator hands the
  name over before any minifier runs —, else the class's `name`. A production build keeps class
  names (`keep_classnames` in Metro's minifier, `keepNames` in esbuild and Vite) or names each
  service ([Names that survive a minifier](#names-that-survive-a-minifier)). Nothing on the class
  declares it.
- **One service, N DTOs.** `feature([CommandX, EventY])` registers one service for each, as the
  backend's `DTORegistration`; a DTO still has one service, across both layers, dispatched by
  its exact class — or, generated, by its identity.
- **A service is a singleton of its generation**, one instance whatever the number of DTOs it
  takes. What belongs to one request goes in the Command or the context, never on `this`. Use
  TypeScript `private`, not `#private`: a run sees the instance through a view of its own.
- **Generations.** The first call (or `buildRootBus()`) builds one; what is registered later
  answers from the next call, and a running call keeps its own. `fresh()` copies the
  registrations; `scoped({ company_id: 2 })` runs with more context and the same instances.
- **Composition.** An ApplicationService runs its context's Features through `this.featureBus`,
  as children of its own execution; never another ApplicationService. A bounded context injected
  into another's services (the backend's `common_mcp`) is bound to the run: what it executes is
  a child of it.

### Registering: a decorator, or a call

The same functions work as standard decorators, as legacy ones (`experimentalDecorators`), and
called: `salesBoundedContext.feature(CommandTotal, Total)`. No DI library and no
`reflect-metadata`. The tests compile both decorator forms with TypeScript; a bundler's transform
(Vite, Metro/Babel) is each application's to configure and test. A service registers itself
where it is written; `services/index.ts` exports each one's Command and Response, as a Python
`__init__.py` names them — whoever uses a Command loads its module, which registers it. An index
only exports: never a declaration, never an import for its effect (`sincpro-client check`).

### Names that survive a minifier

A service's name is what its spans, logs and reports say (`cursos/LeerCursos`), and what its
bounded context keys it by; an event handler's is also the consumer a stored queue acknowledges
(`app/OnCursoCreado`). Taken from the class, it is only as stable as the build: a production
minifier renames classes, so the same service reads `cursos/c5`, and two services renamed alike
collide — `Service name already registered: l` — and the application does not start.

A standard decorator hands over the name as written (`context.name`), and Vite and Metro can keep
class names. Next.js can do neither: its compiler lowers standard decorators in a version this
package does not read, so an application on Next uses legacy decorators
(`experimentalDecorators`), which hand over no name, and it has no `keepNames`. There — or
anywhere a build renames classes — the registration gives the name, a string literal no minifier
touches:

```ts
@salesBoundedContext.feature(CommandReadPrices, { name: "ReadPrices" })
class ReadPrices extends Feature<CommandReadPrices, ResponsePrices> { … }

@salesBoundedContext.appService(CommandCheckout, { name: "Checkout" })
class Checkout extends ApplicationService<CommandCheckout, ResponseCheckout> { … }

@appSubscriber.handler([SalePaid], { name: "NotifySalePaid" })
class NotifySalePaid extends EventHandler<SalePaid> { … }

class CommandReadPrices extends Command<ResponsePrices> {
  static readonly commandName = "sales.CommandReadPrices"; // its identity, likewise
}
```

- **Precedence:** `{ name }`, then a standard decorator's `context.name`, then the class's
  `name`. Without `{ name }` nothing changes, in any of the three forms (standard decorator,
  legacy decorator, a call).
- **It is a class's name:** an identifier (`ReadPrices`, in any language: `AñadirPrecio`) — never
  `prices/read` or `read prices` —, unique in its bounded context or subscriber, as a class's is; refused where the
  registration is written otherwise. With `replaces`, the replacement says the name it replaced.
- **The same in every realm.** It is a string in the module, nothing read from the platform: a
  browser and a server rendering the same modules (SSR, React server components) name the
  service alike.
- **A Command's identity comes from its class's name too** (`<context>.<Command>`): a Command
  that must keep it under a minifier — two renamed alike collide as
  `Command identity already registered` — declares `static commandName`. An event's wire name is
  always declared (`eventName`).
- **A hot reload re-declares, it does not collide.** A bundler that evaluates a module again
  (Next, Vite) declares its classes again: the same DTO or one of the same identity, the same
  service name and class name, the same layer. That re-declaration takes the place of the one before — the next
  call answers with the new code —, and so does an event handler of the same name for the same
  events. Anything else under a name or an identity already taken is still refused.

The tests lower legacy decorators with TypeScript and minify with Vite's own minifier, and read
the names back from the spans.

### Replacing a service

An application takes the place of a service a module registered, as the backend's `replaces=`:

```ts
@printingBoundedContext.feature(CommandPrint, { replaces: Print })
class PrintOnBixolon extends Print {
  override execute(command: CommandPrint) { … }
}
printingBoundedContext.handlerOf(CommandPrint); // PrintOnBixolon
```

`replaces` names the service registered now for each DTO listed, or the registration is
refused — all of them or none. The next call answers with the new one; its spans say which it
replaced (`sincpro.replaces`). A dependency is replaced the same way.

A service registered `{ byDefault: true }` needs no `replaces`: it stands only while nobody else is
registered for its DTO, whichever module loads first. It is how a component brings what an
application may write its own over, as the server's answers do ([the service layer](service-layer.md)).
