import type { ContextValues } from "@sincpro/client-framework/domains/context/entrypoints";
import type {
  OperationTransport,
  RemoteOperation,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import { mintedInput } from "@sincpro/client-framework/domains/contracts/entrypoints/internal";
import type {
  LayerLogger,
  Span,
} from "@sincpro/client-framework/domains/observability/entrypoints";
import type {
  CommandBus,
  FeatureBus,
} from "@sincpro/client-framework/domains/use_cases/domain/bus";
import type {
  Command,
  CommandDescriptor,
  DomainEvent,
  RemoteCommand,
  RemoteEvent,
} from "@sincpro/client-framework/domains/use_cases/domain/dto";
import type { Execution } from "@sincpro/client-framework/domains/use_cases/domain/execution";
import type { Extension } from "@sincpro/client-framework/domains/use_cases/domain/pipeline";

/** What a service executes: a Command, a domain event, or a generated one. */
export type ServiceInput<R> = Command<R> | DomainEvent | RemoteEvent | RemoteCommand;

/**
 * The services of the application layer, as sincpro_framework's: a Feature executes the DTOs it
 * is registered for — Commands, domain events, generated ones —; an ApplicationService composes
 * its context's Features.
 *
 *     @projectBoundedContext.feature(CommandCancelIssue)
 *     class CancelIssue extends Feature<CommandCancelIssue, ResponseCancelIssue> {
 *       async execute(command: CommandCancelIssue) {
 *         this.logger.info("Cancelling");                 // bound to this run
 *         return new ResponseCancelIssue(await this.client.issue.cancel(command));
 *       }
 *     }
 *
 * Context: while a method runs, `this.context`, `this.span`, `this.logger`, `this.featureBus` and
 * every dependency are that run's (`executeService`). An event's use case is one way to handle it;
 * an `EventHandler`, a layer above, is the other. Its name — its use case in spans and
 * logs — is the framework's to take when it is registered: nothing on the class declares it.
 */
export abstract class Feature<
  C extends ServiceInput<R>,
  R,
  Context extends object = ContextValues,
> {
  /** What this run reads: the process's context, its bounded context's, its scope's. */
  declare readonly context: Readonly<Partial<Context>>;
  /** This run's span: `this.span.set({...})` says more about the use case. */
  declare readonly span: Span;
  /** This run's logger: every line carries its use case, execution and trace. */
  declare readonly logger: LayerLogger;
  /** What cancels this run, when it was executed with one: check it in a long loop. */
  declare readonly signal: AbortSignal | undefined;
  /**
   * This run: its id, use case, flow (`correlationId`) and cause. A delivered event or Command
   * finds its message's id as `causationId` — the key that makes executing it twice harmless.
   */
  declare readonly execution: Execution;
  abstract execute(command: C): R | Promise<R>;
}

export abstract class ApplicationService<
  C extends ServiceInput<R>,
  R,
  Context extends object = ContextValues,
> extends Feature<C, R, Context> {
  /** The context's Features, run as children of this execution. */
  declare protected readonly featureBus: FeatureBus;
}

/** How a service is registered: what it takes the place of, and what it is called. */
export type RegistrationOptions = {
  /** The service registered now that this one takes the place of, as the backend's `replaces=`. */
  replaces?: abstract new (...args: never[]) => object;
  /**
   * Its name — what its spans, logs and reports say, and what this bounded context keys it by
   * —, given as a string literal so no minifier rewrites it: an identifier, as its class would be
   * called (`"LeerCursos"`). Without it, a standard decorator's `context.name`, else the class's
   * `name`, as always. A build that renames classes and registers with legacy decorators
   * (`experimentalDecorators`) or a call — Next.js, which has no `keepNames` — gives it.
   */
  name?: string;
  /**
   * It answers only while nobody else does: a service registered for the same DTO, before it or
   * after it, takes its place and says no `replaces`. What a component brings for an application
   * to write its own over (`AnsweredByServer.of`), whichever module loads first.
   */
  byDefault?: boolean;
};

/** Where `AnsweredByServer.of` registers: a bounded context, as `extend` hands it. */
type AnswersOperations = {
  feature(
    operation: CommandDescriptor,
    Service: new () => Feature<RemoteCommand, unknown>,
    options?: RegistrationOptions,
  ): unknown;
};

/**
 * A use case the server answers: the Feature that asks it, already written. One line gives a
 * bounded context every operation of its contract — no Command and no Feature repeats the client:
 *
 *     paymentsBoundedContext.addDependency("server", restOperations(restTransport({ base })));
 *     paymentsBoundedContext.extend(AnsweredByServer.of(operations));
 *
 * and an operation with something of its own to say is a Feature like any other, that asks the
 * server when it decides:
 *
 *     @paymentsBoundedContext.feature(operations.CommandChargeDue)
 *     export class ChargeDue extends AnsweredByServer<CommandChargeDue, ResponseChargeDue> {
 *       async execute(command: RemoteCommand<CommandChargeDue>) {
 *         if (!this.cash.isOpen) throw new CashIsClosed();
 *         const answer = await super.execute({ ...command, cashier: this.session.user });
 *         this.printer.receipt(answer);
 *         return answer;
 *       }
 *     }
 *
 * Context: most use cases of a client only ask its server, and each one written by hand repeated
 * the contract — a Command class with every field, a Feature of one line. Skipping them left the
 * application with nowhere to add code: what a screen asked went past its bounded context. Here
 * the use case always exists, with its span, its context, its interceptors and its error
 * handlers, and writing one's own is adding code in the place it already has.
 *
 * It asks the operation it was registered for (`this.execution.operation`) of the dependency
 * `server`, so what it is given may be a changed copy of its Command. A write carries the run's
 * idempotency key (`this.execution.idempotencyKey`).
 */
export class AnsweredByServer<
  I = unknown,
  R = unknown,
  Context extends object = ContextValues,
> extends Feature<RemoteCommand<I, R>, R, Context> {
  /** Who answers: the wire the application chose (`restOperations`, `jsonRpcOperations`). */
  declare readonly server: OperationTransport;

  execute(command: RemoteCommand<I>): Promise<R> {
    const { operation, idempotencyKey } = this.execution;
    if (operation === undefined) {
      throw new TypeError(
        `${this.execution.useCase} asks the server for an operation: register it for one of the contract's (operations.X)`,
      );
    }
    return this.server.call<R>(
      operation,
      mintedInput(operation, command),
      operation.query ? {} : { idempotencyKey },
    );
  }

  /**
   * Every operation of a contract answered by the server, each a use case named as the contract
   * names it (`payments/CommandChargeDue`) — unless the application registers its own for it, in
   * any order. Called on a subclass, it is the subclass that answers: a cache, an audit, for all
   * of them.
   */
  static of(
    operations: Readonly<Record<string, RemoteOperation>>,
  ): Extension<AnswersOperations> {
    return (boundedContext) => {
      for (const [name, operation] of Object.entries(operations))
        boundedContext.feature(operation, this, { name, byDefault: true });
    };
  }
}

/** What an event handler handles: a domain event, or a generated one's data. */
export type HandledEvent = DomainEvent | RemoteEvent;

/**
 * An event handler: the entrypoint an event reaches — it decides nothing, it executes Commands
 * on the buses it reaches —, registered for one event or N, on a bounded context or on a
 * `Subscriber`:
 *
 *     @salesBoundedContext.handler([SalePaid, SaleCancelled])
 *     export class OnSaleChanged extends EventHandler<SalePaid | SaleCancelled> {
 *       async handle(event: SalePaid | SaleCancelled) {
 *         await this.boundedContext.execute(new CommandCloseSale(event.saleId));
 *       }
 *     }
 *
 * Context: a handler runs in the same pipeline as a Feature — its span
 * (`<owner>/<Handler>`), `this.logger`, `this.execution` (its `causationId` is the message's id)
 * and `this.signal` —, a layer above the use cases (`event_handler`). On a bounded context it
 * finds that context's dependencies and the context itself (`this.boundedContext`), bound to the
 * run; on a `Subscriber`, the dependencies the subscriber was given. Its name is its class's,
 * taken at registration.
 */
export abstract class EventHandler<
  E extends HandledEvent,
  Context extends object = ContextValues,
> {
  /** What this run reads: the process's context, and its bounded context's when it has one. */
  declare readonly context: Readonly<Partial<Context>>;
  /** This run's span. */
  declare readonly span: Span;
  /** This run's logger: every line carries its handler, execution and trace. */
  declare readonly logger: LayerLogger;
  /** What cancels this run, when it has one. */
  declare readonly signal: AbortSignal | undefined;
  /** This run: its `causationId` is the id of the message it handles. */
  declare readonly execution: Execution;
  abstract handle(event: E): void | Promise<void>;
}

/** An event handler base of a `Subscriber`: every dependency of `D` on `this`, typed. */
export type EventHandlerWith<
  D extends object,
  Context extends object = ContextValues,
> = abstract new <E extends HandledEvent>() => EventHandler<E, Context> & Readonly<D>;

/**
 * An event handler base of a bounded context: its dependencies, and the context itself
 * (`this.boundedContext`) — its Features and ApplicationServices, executed as children of the
 * handler's run.
 */
export type BoundedContextHandlerWith<
  D extends object,
  Context extends object = ContextValues,
> = abstract new <E extends HandledEvent>() => EventHandler<E, Context> &
  Readonly<D> & { readonly boundedContext: CommandBus };

/** A Feature base whose instances find every dependency of `D` on `this`, typed. */
export type FeatureWith<
  D extends object,
  Context extends object = ContextValues,
> = abstract new <C extends ServiceInput<R>, R>() => Feature<C, R, Context> & Readonly<D>;

/** An ApplicationService base whose instances find every dependency of `D` on `this`, typed. */
export type ApplicationServiceWith<
  D extends object,
  Context extends object = ContextValues,
> = abstract new <C extends ServiceInput<R>, R>() => ApplicationService<C, R, Context> &
  Readonly<D>;

/** An `AnsweredByServer` whose instances find every dependency of `D` on `this`, typed. */
export type AnsweredByServerWith<
  D extends object,
  Context extends object = ContextValues,
> = Pick<typeof AnsweredByServer, "of"> &
  (new <I = unknown, R = unknown>() => AnsweredByServer<I, R, Context> & Readonly<D>);

/**
 * The Feature and ApplicationService of a bounded context, typed with its dependencies — the
 * backend's `class Feature(_Feature, DependencyContextType)`, in its `infrastructure/framework.py`:
 *
 *     // infrastructure/framework.ts
 *     export const { Feature, ApplicationService } = servicesWith<HelpdeskDependencies>();
 *
 *     // services/ticket/update_stage.feature.ts
 *     @helpdeskBoundedContext.feature(CommandUpdateStage)
 *     export class UpdateStage extends Feature<CommandUpdateStage, ResponseUpdateStage> {
 *       async execute(command: CommandUpdateStage) {
 *         return this.odooWrite.stage(command);        // typed, declared nowhere else
 *       }
 *     }
 *
 * Context: a service never declares its dependencies again: they are the bounded context's, and
 * `addDependency` supplies them at runtime (a missing one fails explicitly). This is the same
 * class, typed — no other runtime behaviour.
 */
export function servicesWith<D extends object, Context extends object = ContextValues>(): {
  Feature: FeatureWith<D, Context>;
  ApplicationService: ApplicationServiceWith<D, Context>;
  AnsweredByServer: AnsweredByServerWith<D, Context>;
  EventHandler: BoundedContextHandlerWith<D, Context>;
} {
  /* eslint-disable no-restricted-syntax -- the same classes: their dependencies arrive as they run */
  return {
    Feature: Feature as unknown as FeatureWith<D, Context>,
    ApplicationService: ApplicationService as unknown as ApplicationServiceWith<D, Context>,
    AnsweredByServer: AnsweredByServer as unknown as AnsweredByServerWith<D, Context>,
    EventHandler: EventHandler as unknown as BoundedContextHandlerWith<D, Context>,
  };
  /* eslint-enable no-restricted-syntax */
}

/**
 * The event handler base of a `Subscriber`, typed with what it was given (`addDependency`):
 *
 *     // entrypoints/queue/framework.ts
 *     export const { EventHandler } = handlersWith<AppSubscriberDependencies>();
 *
 * The same class, typed — no other runtime behaviour.
 */
export function handlersWith<D extends object, Context extends object = ContextValues>(): {
  EventHandler: EventHandlerWith<D, Context>;
} {
  // eslint-disable-next-line no-restricted-syntax -- the same class: its dependencies arrive as it runs
  return { EventHandler: EventHandler as unknown as EventHandlerWith<D, Context> };
}

/** @internal — what a run finds on `this` that no dependency may take. */
export const RESERVED_MEMBERS: ReadonlySet<string> = new Set([
  "featureBus",
  "boundedContext",
  "context",
  "span",
  "logger",
  "signal",
  "execution",
]);

/**
 * A name given at registration (`{ name }`): it stands where a class's name would, so it is one —
 * an identifier, as `LeerCursos` —, with no `/` or `.` inside the span's `<context>/<Name>`, the
 * use case's `<context>.<Name>` or the consumer a stored queue acknowledges (`<owner>/<Name>`).
 */
const SERVICE_NAME = /^[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*$/u;

/**
 * @internal — the name a registration gives its service or event handler, or `undefined` when
 * it gives none (the framework then takes the class's). A string literal: no minifier rewrites
 * it, and every realm that evaluates the module — a browser, a server rendering it — reads the
 * same one.
 */
export function givenNameOf(
  options: { readonly name?: unknown } | undefined,
): string | undefined {
  const name = options?.name;
  if (name === undefined) return undefined;
  if (typeof name !== "string" || !SERVICE_NAME.test(name)) {
    const shown = typeof name === "string" ? JSON.stringify(name) : String(name);
    throw new TypeError(
      `${shown} is not a service's name: an identifier, as its class would be called (LeerCursos)`,
    );
  }
  return name;
}
