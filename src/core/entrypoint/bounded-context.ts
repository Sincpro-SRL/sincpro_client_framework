import type {
  Operation,
  RemoteOperation,
} from "@sincpro/client-framework/client/domain/operation";
import { BIND } from "@sincpro/client-framework/context/domain/run";
import type { ContextValues } from "@sincpro/client-framework/context/domain/store";
import {
  type Context,
  contextAt,
} from "@sincpro/client-framework/context/entrypoint/context";
import {
  processContext,
  processStore,
} from "@sincpro/client-framework/context/infrastructure/process";
import {
  type CommandBus,
  FeatureBus,
  optionsOf,
} from "@sincpro/client-framework/core/domain/bus";
import type {
  EventConsumer,
  EventKey,
} from "@sincpro/client-framework/core/domain/consumers";
import {
  type Answer,
  type AnyCommand,
  type Command,
  type CommandClass,
  type CommandDescriptor,
  type DomainEvent,
  type DtoKey,
  EVENT_NAME,
  type EventClass,
  type EventDescriptor,
  type Executable,
  type ExecutableOf,
  type ExecutableOfAny,
  type RemoteCommand,
  type RemoteEvent,
  type ResponseClass,
} from "@sincpro/client-framework/core/domain/dto";
import type { ErrorClass, ErrorHandler } from "@sincpro/client-framework/core/domain/errors";
import type { Execution } from "@sincpro/client-framework/core/domain/execution";
import type {
  Cause,
  ExecuteOptions,
  ExecutionCompleted,
  ExecutionFailed,
  ExecutionStarted,
  Extension,
  Interceptor,
  Listener,
} from "@sincpro/client-framework/core/domain/pipeline";
import {
  ApplicationService,
  Feature,
  givenNameOf,
  type HandledEvent,
  type RegistrationOptions,
  RESERVED_MEMBERS,
} from "@sincpro/client-framework/core/domain/services";
import { processHearing } from "@sincpro/client-framework/core/infrastructure/listeners";
import { bindDependency } from "@sincpro/client-framework/core/services/binding";
import {
  type DtoIdentity,
  identityOf,
  instanceOf,
  isCommandClass,
  isCommandDescriptor,
  isDtoKey,
  isOperation,
  keyIdentity,
  noExecutorFor,
} from "@sincpro/client-framework/core/services/dto-keys";
import { handled } from "@sincpro/client-framework/core/services/error-handlers";
import {
  eventKeysOf,
  type HandlerClass,
  type HandlerFor,
  type HandlerOptions,
  type HandlerRegistrar,
  handlerRegistrar,
  type HandlerRegistration,
  handles,
  isHandlerClass,
  runHandler,
} from "@sincpro/client-framework/core/services/event-handlers";
import { executeService, failedAt } from "@sincpro/client-framework/core/services/execution";
import {
  announceTo,
  concerns,
  type Hearing,
  listenIn,
} from "@sincpro/client-framework/core/services/listening";
import type { LayerLogger } from "@sincpro/client-framework/observability/domain/logging";
import type {
  Attributes,
  Outcome,
} from "@sincpro/client-framework/observability/domain/tracing";
import { observabilityNow } from "@sincpro/client-framework/observability/infrastructure/registry";
import {
  boundedContextLogger,
  logHandled,
} from "@sincpro/client-framework/observability/services/logging";

type Layer = "feature" | "application_service";

interface Executor<C extends Executable, R> {
  execute(executable: C): R | Promise<R>;
}

type ServiceClass<C extends Executable, R> = new () => Executor<C, R>;

/** What a registration is for when it names none: everything; else the DTOs it names. */
type Of<K> = [K] extends [never] ? Executable : ExecutableOf<K>;

/** How something is registered, told from a class given in its place: a class has a `name` too. */
type Options<How> = How & { readonly prototype?: never };

/** One DTO or a list of them: what a registration is for. */
type DtoKeys = DtoKey | readonly DtoKey[];

/** A service that executes `K` and answers what it answers. */
type ServiceFor<K extends DtoKeys> = ServiceClass<
  ExecutableOfAny<NoInfer<K>>,
  Answer<ExecutableOfAny<NoInfer<K>>>
>;

/** What `feature(...)` and `appService(...)` answer: the function that registers the service. */
export type Registrar<T extends Executable> = <
  S extends ServiceClass<NoInfer<T>, Answer<NoInfer<T>>>,
>(
  Service: S,
  decorator?: ClassDecoratorContext<S>,
) => S;

interface Registration {
  readonly name: string;
  readonly layer: Layer;
  readonly Service: ServiceClass<Executable, unknown>;
  /** The service it took the place of: said on its spans. */
  readonly replaces?: string;
  /** It leaves its place to whoever is registered for its DTO. */
  readonly byDefault?: true;
  /** The operation of a server it is registered for, when its DTO is a contract's entry. */
  readonly operation?: RemoteOperation;
}

/** The error handlers of a bounded context, by where they answer. */
type Handlers = Readonly<Record<"global" | Layer, readonly ErrorHandler[]>>;

/** How a root run is executed: its options, and — from outside, through `BIND` — who called it. */
type RootOptions = ExecuteOptions & { readonly caller?: Execution };

type GenerationDispatch = (
  executable: Executable,
  parent?: Execution,
  featureOnly?: boolean,
  scope?: Readonly<object>,
  options?: RootOptions,
) => Promise<unknown>;

/** One generation: the root (through the global handlers) and the dispatch its runs share. */
type Generation = {
  root: (
    executable: Executable,
    scope: Readonly<object>,
    options: RootOptions,
  ) => Promise<unknown>;
  /** Who consumes an event here: its use case, then its event handlers, in registration order. */
  consumersOf: (event: DomainEvent | RemoteEvent) => readonly EventConsumer[];
};

function isExecutor(value: unknown): value is Executor<Executable, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    "execute" in value &&
    typeof value.execute === "function"
  );
}

function nameOf(Service: unknown): string {
  const named = Service as { name?: unknown } | undefined;
  return String(named?.name ?? Service);
}

/**
 * A bounded context: the bus of its Commands and domain events, as sincpro_framework's
 * `UseFramework`.
 *
 *     const projectBoundedContext = new BoundedContext<ProjectDependencies>("project");
 *     projectBoundedContext.addDependency("client", clientOf(operations));
 *     projectBoundedContext.feature(CommandCancelIssue, CancelIssue);   // or a decorator
 *     projectBoundedContext.feature(IssueClosed, ArchiveIssue);         // a use case of an event
 *     projectBoundedContext.feature(CommandCancelIssue, CancelAndArchive, { replaces: CancelIssue });
 *     projectBoundedContext.extend(AnsweredByServer.of(operations));    // the rest, the server's
 *     projectBoundedContext.addFeatureErrorHandler(toEmptyWhenMissing);
 *     projectBoundedContext.expectErrors(IssueLocked);                  // refused, never reported
 *     await projectBoundedContext.execute(new CommandCancelIssue("x")); // ResponseCancelIssue
 *     await projectBoundedContext.execute(new IssueClosed("x"));        // what its use case returns
 *     projectBoundedContext.logger.info("Catalog preloaded");
 *
 * Context: registrations, dependencies, handlers and expected errors are snapshotted per
 * generation; a call keeps the generation it started with, and what is added later answers from
 * the next call — as the backend's `build_root_bus`. A service takes one DTO or N — Commands,
 * domain events, generated ones —; registering it for an event is the subscription, and the
 * queue's `Subscriber` executes the event here when it arrives. Injected into another run — a
 * Feature of another bounded context — it is bound to that run (`BIND`).
 */
export class BoundedContext<
  D extends object = Record<never, never>,
  C extends object = ContextValues,
> {
  /** Its level of the context: what every use case of it runs with, under the process's. */
  readonly context: Context<C>;
  /** Its own logger, named after it: for what it does outside a use case. */
  readonly logger: LayerLogger;
  private readonly registrations = new Map<DtoKey, Registration>();
  private readonly eventHandlers: HandlerRegistration[] = [];
  private readonly dependencyValues = new Map<string, unknown>();
  private readonly handlers: Record<"global" | Layer, ErrorHandler[]> = {
    global: [],
    feature: [],
    application_service: [],
  };
  private readonly expected: ErrorClass[] = [];
  /** The identities a service `byDefault` has already answered. */
  private readonly answeredByDefault = new Set<string>();
  private readonly interceptors: Hearing<Interceptor>[] = [];
  private readonly listeners = {
    started: new Set<Hearing<Listener<ExecutionStarted>>>(),
    completed: new Set<Hearing<Listener<ExecutionCompleted>>>(),
    failed: new Set<Hearing<Listener<ExecutionFailed>>>(),
  };
  private revision = 0;
  private builtRevision = -1;
  private built: Generation | undefined;

  constructor(readonly name: string) {
    if (name.trim() === "" || name.includes("/")) {
      throw new TypeError("A bounded context needs a nonempty name without '/'");
    }
    this.context = contextAt<C>(`bounded_context:${name}`, processStore);
    this.logger = boundedContextLogger(name);
  }

  get deps(): Readonly<D> {
    // The dependency interface is erased; the locator checks real registrations.
    return new Proxy(
      {},
      {
        get: (_target, key) => {
          if (typeof key !== "string" || !this.dependencyValues.has(key)) {
            throw new Error(`Dependency is not registered: ${String(key)}`);
          }
          return this.dependencyValues.get(key);
        },
        set: () => {
          throw new Error("Dependencies are read-only; use addDependency");
        },
        deleteProperty: () => {
          throw new Error("Dependencies cannot be deleted");
        },
        defineProperty: () => {
          throw new Error("Dependencies are read-only");
        },
        setPrototypeOf: () => {
          throw new Error("Dependencies are read-only");
        },
      },
    ) as Readonly<D>;
  }

  addDependency<K extends keyof D & string>(
    name: K,
    dependency: D[K],
    options?: { replaces: D[K] },
  ): this {
    if (RESERVED_MEMBERS.has(name)) {
      throw new Error(`Reserved dependency name: ${name}`);
    }
    const registered = this.dependencyValues.has(name);
    if (registered && options === undefined) {
      throw new Error(`Dependency already registered: ${name}`);
    }
    if (options && (!registered || this.dependencyValues.get(name) !== options.replaces)) {
      throw new Error(`Dependency replacement does not match the registration: ${name}`);
    }
    this.dependencyValues.set(name, dependency);
    this.revision++;
    return this;
  }

  /**
   * Registers the Feature that executes a DTO — or each DTO listed, as the backend's
   * `feature([CommandX, EventY])`: a Command's class, a domain event's (the use case of the event:
   * registering it is the subscription), or a generated one's entry (`operations.X`, `events.X`).
   * With `replaces`, it takes the place of the service registered now for each; with `name`, it
   * is called that instead of its class's name — which a minifier rewrites.
   *
   *     @billingBoundedContext.feature([CommandIssueInvoice, OrderPaid])
   *     class IssueInvoice extends Feature<CommandIssueInvoice | OrderPaid, ResponseInvoice> { … }
   *
   *     @cursosBoundedContext.feature(CommandLeerCursos, { name: "LeerCursos" })
   *     class LeerCursos extends Feature<CommandLeerCursos, ResponseCursos> { … }
   *
   * Without a decorator, the service goes beside its DTO:
   *
   *     billingBoundedContext.feature(CommandIssueInvoice, IssueInvoice);
   */
  feature<const K extends readonly DtoKey[]>(
    dtos: K,
    options?: Options<RegistrationOptions>,
  ): Registrar<ExecutableOf<K[number]>>;
  feature<T extends AnyCommand>(
    command: CommandClass<T>,
    options?: Options<RegistrationOptions>,
  ): Registrar<T>;
  feature<E extends DomainEvent>(
    event: EventClass<E>,
    options?: Options<RegistrationOptions>,
  ): Registrar<E>;
  feature<I, R>(
    operation: Operation<I, R>,
    options?: Options<RegistrationOptions>,
  ): Registrar<RemoteCommand<Exclude<I, undefined>, R>>;
  feature<I = unknown, R = unknown>(
    command: CommandDescriptor,
    options?: Options<RegistrationOptions>,
  ): Registrar<RemoteCommand<I, R>>;
  feature<E extends RemoteEvent = RemoteEvent>(
    event: EventDescriptor,
    options?: Options<RegistrationOptions>,
  ): Registrar<E>;
  feature<const K extends DtoKeys, S extends ServiceFor<K>>(
    dto: K,
    Service: S,
    options?: RegistrationOptions,
  ): this;
  feature(
    dto: DtoKeys,
    given?: ServiceClass<Executable, unknown> | RegistrationOptions,
    options?: RegistrationOptions,
  ): Registrar<Executable> | this {
    return this.registering(dto, "feature", given, options);
  }

  /** Registers the ApplicationService of a DTO or of each DTO listed; as `feature`. */
  appService<const K extends readonly DtoKey[]>(
    dtos: K,
    options?: Options<RegistrationOptions>,
  ): Registrar<ExecutableOf<K[number]>>;
  appService<T extends AnyCommand>(
    command: CommandClass<T>,
    options?: Options<RegistrationOptions>,
  ): Registrar<T>;
  appService<E extends DomainEvent>(
    event: EventClass<E>,
    options?: Options<RegistrationOptions>,
  ): Registrar<E>;
  appService<I, R>(
    operation: Operation<I, R>,
    options?: Options<RegistrationOptions>,
  ): Registrar<RemoteCommand<Exclude<I, undefined>, R>>;
  appService<I = unknown, R = unknown>(
    command: CommandDescriptor,
    options?: Options<RegistrationOptions>,
  ): Registrar<RemoteCommand<I, R>>;
  appService<E extends RemoteEvent = RemoteEvent>(
    event: EventDescriptor,
    options?: Options<RegistrationOptions>,
  ): Registrar<E>;
  appService<const K extends DtoKeys, S extends ServiceFor<K>>(
    dto: K,
    Service: S,
    options?: RegistrationOptions,
  ): this;
  appService(
    dto: DtoKeys,
    given?: ServiceClass<Executable, unknown> | RegistrationOptions,
    options?: RegistrationOptions,
  ): Registrar<Executable> | this {
    return this.registering(dto, "application_service", given, options);
  }

  /**
   * Registers an event handler of this bounded context for one event or N — the layer above its
   * use cases: it finds this context's dependencies and the context itself
   * (`this.boundedContext`), whose Features and ApplicationServices it executes as children of
   * its run. As a decorator, or called with the class:
   *
   *     @salesBoundedContext.handler([SalePaid, SaleCancelled])
   *     export class OnSaleChanged extends EventHandler<SalePaid | SaleCancelled> { … }
   *
   *     salesBoundedContext.handler([SalePaid, SaleCancelled], OnSaleChanged);
   *
   * An event may have its use case and N handlers here; each is its own consumer
   * (`sales/OnSaleChanged`), acknowledged apart by the queue — by that name, so a build that
   * renames classes gives it one: `handler([SalePaid], { name: "OnSaleChanged" })`.
   */
  handler<const K extends readonly EventKey[]>(
    events: K,
    options?: Options<HandlerOptions>,
  ): HandlerRegistrar<ExecutableOf<K[number]> & HandledEvent>;
  handler<E extends DomainEvent>(
    event: EventClass<E>,
    options?: Options<HandlerOptions>,
  ): HandlerRegistrar<E>;
  handler<E extends RemoteEvent = RemoteEvent>(
    event: EventDescriptor,
    options?: Options<HandlerOptions>,
  ): HandlerRegistrar<E>;
  handler<const K extends EventKey | readonly EventKey[], S extends HandlerFor<K>>(
    events: K,
    Handler: S,
    options?: HandlerOptions,
  ): this;
  handler(
    events: EventKey | readonly EventKey[],
    given?: HandlerClass | HandlerOptions,
    options?: HandlerOptions,
  ): HandlerRegistrar<HandledEvent> | this {
    const keys = eventKeysOf(events);
    const registrar = handlerRegistrar(
      (Handler, name) => this.registerHandler(Handler, name, keys),
      isHandlerClass(given) ? options : given,
    );
    if (!isHandlerClass(given)) return registrar;
    registrar(given);
    return this;
  }

  /**
   * The service registered now for a DTO — what a `replaces` names —: who answers it. A
   * generated one is known by its identity, as when it is executed.
   */
  handlerOf(dto: DtoKey): (abstract new (...args: never[]) => object) | undefined {
    const known = keyIdentity(dto);
    const registered = known.type === undefined ? (this.declared(known) ?? dto) : dto;
    return this.registrations.get(registered)?.Service;
  }

  /**
   * What an event of that wire name is rebuilt as here — its class, or the generated entry it
   * was registered with —, or `undefined` when nothing here hears it: the backend's
   * `event_type(name)`.
   */
  eventTypeOf(name: string): EventClass<DomainEvent> | EventDescriptor | undefined {
    for (const dto of this.registrations.keys()) {
      const known = keyIdentity(dto);
      if (known.kind === "event" && known.wire === name)
        return dto as EventClass<DomainEvent> | EventDescriptor;
    }
    for (const registration of this.eventHandlers) {
      for (const key of registration.events) {
        if (keyIdentity(key).wire === name) return key;
      }
    }
    return undefined;
  }

  /**
   * @internal — who consumes `event` here, for the `Subscriber` that delivers it: its use case
   * (keyed by this context's name) and each of its event handlers (`<context>/<Handler>`).
   */
  consumersOf(event: DomainEvent | RemoteEvent): readonly EventConsumer[] {
    return this.generation().consumersOf(event);
  }

  /**
   * What a Command of that identity (`<context>.<Command>`) is rebuilt as here — its class, or
   * the generated entry it was registered with —, or `undefined` when nothing here executes it.
   */
  commandTypeOf(identity: string): CommandClass<AnyCommand> | CommandDescriptor | undefined {
    for (const dto of this.registrations.keys()) {
      const known = keyIdentity(dto);
      if (known.kind === "command" && known.wire === identity)
        return dto as CommandClass<AnyCommand> | CommandDescriptor;
    }
    return undefined;
  }

  /**
   * Runs `interceptor` around every execution of these DTOs — one, or a list; of every one when
   * none is named —, outermost first in the order registered. It may look, veto (throw), adjust
   * what it passes on (the same DTO, with other values) or answer by itself. Registered after a
   * call, it wraps from the next one.
   *
   *     paymentsBoundedContext.interceptor(operations.CommandChargeDue, async (command, next) => {
   *       if (!cash.isOpen) throw new CashIsClosed();
   *       return next(command);
   *     });
   *     paymentsBoundedContext.interceptor((command, next, run) => {     // every one
   *       if (run.execution.operation?.query === false) offlineOnly.refuse();
   *       return next(command);
   *     });
   */
  interceptor(interceptor: Interceptor): this;
  interceptor<const K extends DtoKeys>(
    dtos: K,
    interceptor: Interceptor<ExecutableOfAny<NoInfer<K>>>,
  ): this;
  interceptor<K extends DtoKey = never>(
    ...dtos: K[]
  ): <F extends Interceptor<Of<K>>>(interceptor: F) => F;
  interceptor(...given: readonly unknown[]): unknown {
    const last = given.at(-1);
    if (typeof last !== "function" || isDtoKey(last))
      return (interceptor: Interceptor) => this.intercept(interceptor, given);
    this.intercept(last, given.length === 1 ? [] : [given[0]].flat());
    return this;
  }

  /** Stops `interceptor` wherever it was registered; from the next call. */
  withoutInterceptor(interceptor: (...args: never[]) => unknown): this {
    const kept = this.interceptors.filter((one) => one.what !== (interceptor as unknown));
    this.interceptors.splice(0, this.interceptors.length, ...kept);
    this.revision++;
    return this;
  }

  /** Hears every run of these classes (every one when none is named) begin. Answers how to stop. */
  onStart(listener: Listener<ExecutionStarted>, ...dtos: DtoKey[]): () => void {
    return listenIn(this.listeners.started, listener, dtos);
  }

  /** Hears every run of these classes whose service answered — not an answer a handler gave. */
  onCompletion(listener: Listener<ExecutionCompleted>, ...dtos: DtoKey[]): () => void {
    return listenIn(this.listeners.completed, listener, dtos);
  }

  /** Hears every failure that escapes a call — after every handler —, once, where it failed. */
  onFailure(listener: Listener<ExecutionFailed>, ...dtos: DtoKey[]): () => void {
    return listenIn(this.listeners.failed, listener, dtos);
  }

  /**
   * Wires a component into this bounded context — its dependencies, services, interceptors,
   * listeners, handlers — in one place: a module of an application, a plugin. `fresh()` copies
   * all it registered.
   */
  extend(extension: Extension<this>): this {
    extension(this);
    return this;
  }

  /** Answers a failure that reaches `execute` (or a scope's): after every layer's handlers. */
  addGlobalErrorHandler(handler: ErrorHandler): this {
    return this.addErrorHandler("global", handler);
  }

  /** Answers a Feature's failure, wherever it was executed from. */
  addFeatureErrorHandler(handler: ErrorHandler): this {
    return this.addErrorHandler("feature", handler);
  }

  /** Answers an ApplicationService's failure. */
  addAppServiceErrorHandler(handler: ErrorHandler): this {
    return this.addErrorHandler("application_service", handler);
  }

  /**
   * Errors of these classes are the business answering, not a fault: the run ends `refused`,
   * its span is no error and nothing is reported. They are still thrown — or handled.
   */
  expectErrors(...types: ErrorClass[]): this {
    for (const type of types) {
      if (typeof type !== "function") throw new TypeError("An expected error is a class");
      if (!this.expected.includes(type)) this.expected.push(type);
    }
    this.revision++;
    return this;
  }

  /**
   * Executes a Command — its Response, inferred —, a domain event — what its use case answers —,
   * or a generated one (`commandOf(operations.X, input)`, an event's data). `{ signal }` cancels
   * the run (it ends `aborted`); `{ idempotencyKey }` is the gesture's, sent with its write; a
   * delivered message's cause continues its flow (`execute(event, envelope)`).
   */
  execute<R>(command: Command<R>, returnType?: ResponseClass<NoInfer<R>>): Promise<R>;
  execute<R>(command: Command<R>, options: ExecuteOptions): Promise<R>;
  execute<I, R>(command: RemoteCommand<I, R>, options?: ExecuteOptions): Promise<R>;
  execute(
    event: DomainEvent | RemoteEvent,
    options?: ExecuteOptions | Cause,
  ): Promise<unknown>;
  execute(executable: Executable, second?: unknown): Promise<unknown> {
    // As with Python's return_type, the answer is not validated at runtime.
    return this.generation().root(executable, {}, optionsOf(second));
  }

  scoped(context: Partial<C>): CommandBus {
    const scope = { ...context };
    return new FeatureBus((executable, options) =>
      this.generation().root(executable, scope, options),
    );
  }

  /**
   * This bounded context as `execution` calls it — what it is as a dependency of another run (a
   * Feature of another bounded context, as `common_mcp` is in the backend's helpdesk): what it
   * executes is a child of that run — its span under the caller's, the same flow (`correlationId`), caused by it,
   * cancelled with it, its errors reported once along it. It still runs with its own
   * dependencies, context, interceptors and handlers.
   */
  [BIND](execution: Execution): this {
    const caller = execution;
    const execute = (executable: Executable, second?: unknown) =>
      this.generation().root(executable, {}, { ...optionsOf(second), caller });
    const scoped = (context: Partial<C>) => {
      const scope = { ...context };
      return new FeatureBus((executable, options) =>
        this.generation().root(executable, scope, { ...options, caller }),
      );
    };
    return new Proxy(this, {
      get(target, property) {
        if (property === "execute") return execute;
        if (property === "scoped") return scoped;
        const value: unknown = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  }

  buildRootBus(): void {
    this.generation();
  }

  fresh(): BoundedContext<D, C> {
    const fresh = new BoundedContext<D, C>(this.name);
    for (const [dto, registration] of this.registrations) {
      fresh.registrations.set(dto, registration);
    }
    for (const [name, dependency] of this.dependencyValues) {
      fresh.dependencyValues.set(name, dependency);
    }
    fresh.eventHandlers.push(...this.eventHandlers);
    for (const where of ["global", "feature", "application_service"] as const) {
      fresh.handlers[where].push(...this.handlers[where]);
    }
    fresh.expected.push(...this.expected);
    fresh.interceptors.push(...this.interceptors);
    for (const moment of ["started", "completed", "failed"] as const) {
      for (const one of this.listeners[moment]) fresh.listeners[moment].add(one as never);
    }
    fresh.revision = this.revision;
    return fresh;
  }

  /** What escaped a call, told once, from where it first failed. */
  private escaped(executable: Executable, error: unknown, expected: (e: unknown) => boolean) {
    const at = failedAt(error);
    let outcome: Outcome = "failed";
    try {
      outcome =
        at?.outcome ?? (expected(error) ? "refused" : observabilityNow().outcomeOf(error));
    } catch {
      // An outcome that cannot be told is a failure.
    }
    const heard: ExecutionFailed = {
      executable: at?.executable ?? executable,
      execution: at?.execution,
      layer: at?.layer,
      error,
      outcome,
    };
    announceTo(this.listeners.failed, heard);
    announceTo(processHearing().failed, heard);
  }

  private intercept(interceptor: unknown, dtos: readonly unknown[]): unknown {
    if (typeof interceptor !== "function")
      throw new TypeError("An interceptor is a function");
    const other = dtos.findIndex((dto) => !isDtoKey(dto));
    if (other >= 0)
      throw new TypeError(
        `An interceptor is registered for Commands and events; ${nameOf(dtos[other])} is neither`,
      );
    // Registered for these DTOs only, it is called only with them.
    this.interceptors.push({
      what: interceptor as Interceptor,
      dtos: dtos as readonly DtoKey[],
    });
    this.revision++;
    return interceptor;
  }

  private addErrorHandler(where: keyof Handlers, handler: ErrorHandler): this {
    if (typeof handler !== "function") throw new TypeError("An error handler is a function");
    this.handlers[where].push(handler);
    this.revision++;
    return this;
  }

  /** A service given beside its DTO, registered; else the function that registers one. */
  private registering(
    dto: DtoKeys,
    layer: Layer,
    given: ServiceClass<Executable, unknown> | RegistrationOptions | undefined,
    options: RegistrationOptions | undefined,
  ): Registrar<Executable> | this {
    if (typeof given !== "function") return this.registrar(dto, layer, given);
    this.registrar(dto, layer, options)(given);
    return this;
  }

  private registrar(
    dto: DtoKeys,
    layer: Layer,
    options: RegistrationOptions = {},
  ): Registrar<Executable> {
    const dtos: readonly DtoKey[] = Array.isArray(dto) ? dto : [dto as DtoKey];
    if (dtos.length === 0)
      throw new TypeError("A service is registered for one DTO at least");
    const given = givenNameOf(options);
    return (Service, decorator) => {
      // All the DTOs listed, or none: a refused one leaves the registrations as they were.
      const register = () => {
        const before = [...this.registrations];
        const revision = this.revision;
        const written = given ?? decorator?.name;
        try {
          for (const one of dtos) this.registerService(one, Service, layer, options, written);
        } catch (error) {
          this.registrations.clear();
          for (const [dto, registration] of before) this.registrations.set(dto, registration);
          this.revision = revision;
          throw error;
        }
      };
      // Standard decorators run before static fields have initialized.
      if (decorator) decorator.addInitializer(register);
      else register();
      return Service;
    };
  }

  /**
   * 1. The service is of the layer it is registered in, for a DTO: a Command's or a domain event's
   *    class, or a generated one's entry.
   * 2. The DTO has no service yet — or, with `replaces`, the one it has is that one. A service
   *    registered `byDefault` leaves its place to the one the application registers, whichever
   *    came first.
   * 3. Its name is the one its registration gives (`{ name }`, a string no minifier touches); else
   *    the framework's to take, at registration: the class's name as the code wrote it (a standard
   *    decorator's `context.name`, which a minifier does not touch), else the class's `name` — a
   *    production build keeps class names (`keep_classnames`, `keepNames`) or names it. No other
   *    service here has it (`claimed`); the same service may take N DTOs.
   * 4. An event's wire name is given, and no other event here has it; a Command's identity, when
   *    it declares one, likewise: a name or an identity means one DTO.
   * 5. The same declaration evaluated again — a module the bundler re-runs on a hot reload: the
   *    same DTO, or one of the same identity, and a service of the same name, class name and layer
   *    — takes the place of the one it re-declares (`redeclares`) instead of colliding with it.
   *    Anything else that shares a name or an identity is still refused.
   * Final: registered, said on its spans when it replaced another; the next call answers with it.
   */
  private registerService(
    dto: DtoKey,
    Service: ServiceClass<Executable, unknown>,
    layer: Layer,
    { replaces, byDefault = false }: RegistrationOptions,
    written?: string,
  ): void {
    const Base = layer === "feature" ? Feature : ApplicationService;
    if (
      !(Service.prototype instanceof Base) ||
      (layer === "feature" && Service.prototype instanceof ApplicationService)
    ) {
      throw new TypeError(`The service is not an ${layer}`);
    }
    if (!isDtoKey(dto)) {
      throw new TypeError(
        "A service is registered for a Command or a DomainEvent: its class, or a generated one's entry",
      );
    }
    // A Command's identity is the framework's, as the backend's `registered_name`:
    // `<context>.<Command>` — the key a generated contract's `operations` carry too.
    if (isCommandClass(dto) && !Object.hasOwn(dto, "commandName") && dto.name !== "") {
      Object.defineProperty(dto, "commandName", {
        value: `${this.name}.${dto.name}`,
        configurable: true,
      });
    }
    const known = keyIdentity(dto);
    if (
      known.kind === "event" &&
      (typeof known.wire !== "string" || known.wire.trim() === "")
    ) {
      throw new Error("A domain event needs a nonempty eventName");
    }
    if (known.kind === "event" && !EVENT_NAME.test(known.wire ?? "")) {
      throw new Error(
        `${known.wire} is not an event's name: <context>.<aggregate>.vN.<fact>`,
      );
    }
    if (isCommandDescriptor(dto) && dto.identity.trim() === "") {
      throw new Error("A generated Command needs its identity");
    }
    if (isCommandClass(dto) && known.wire !== undefined && known.wire.trim() === "") {
      throw new Error("A Command's commandName, when declared, is nonempty");
    }
    const name = written ?? Service.name;
    if (typeof name !== "string" || name.trim() === "") {
      throw new Error(
        "A service is a named class: its name is its use case in spans and logs",
      );
    }
    // Who answers it now, under this declaration of the DTO or another of the same identity.
    const declared = this.declared(known) ?? dto;
    const current = this.registrations.get(declared);
    if (replaces !== undefined && current?.Service !== replaces) {
      throw new Error(`Replacement does not match the registration: ${nameOf(replaces)}`);
    }
    if (current !== undefined && replaces === undefined) {
      // What answers by default is there only while nobody else is.
      if (byDefault && current.byDefault === undefined) return;
      const isRedeclared =
        known.type?.name === keyIdentity(declared).type?.name &&
        this.redeclares(current, Service, layer, name);
      if (current.byDefault === undefined && !isRedeclared) {
        throw new Error(
          declared === dto
            ? "Command already registered: one executor across both layers"
            : known.kind === "event"
              ? `Event name already registered: ${known.wire}`
              : `Command identity already registered: ${known.wire}`,
        );
      }
    }
    const called = this.claimed(
      name,
      byDefault,
      (one) => one === current || one.Service === Service,
    );
    if (current?.byDefault && !byDefault && this.answeredByDefault.has(known.wire ?? "")) {
      // A rule that comes late was not there for who asked before: said, never in silence.
      this.logger.warn(
        `${name} was registered after ${known.wire} had been answered without it: load it with its bounded context (services/index)`,
      );
    }
    if (declared !== dto) this.registrations.delete(declared);
    this.registrations.set(dto, {
      name: called,
      layer,
      Service,
      ...(current && replaces ? { replaces: current.name } : {}),
      ...(byDefault ? { byDefault } : {}),
      ...(isOperation(dto) ? { operation: dto } : {}),
    });
    this.revision++;
  }

  /**
   * The name a service or a handler is registered with: no other here has it, since spans and logs
   * say `<context>/<Name>`. A default leaves its name as it leaves its place: the application's is
   * called what the application wrote, and the default `<Name>ByDefault`, whichever came first.
   *
   * Context: a contract may call an operation as the application calls a service of its own
   * (`ApprovePayment`, that opens the review and approves it), and neither can be renamed for the
   * other.
   */
  private claimed(
    name: string,
    byDefault: boolean,
    isItself: (one: Registration) => boolean = () => false,
  ): string {
    const isHandler = (one: string) => this.eventHandlers.some((other) => other.name === one);
    const another = () => {
      const isTaken = (one: string) =>
        isHandler(one) ||
        [...this.registrations.values()].some((other) => other.name === one);
      let free = `${name}ByDefault`;
      for (let time = 2; isTaken(free); time++) free = `${name}ByDefault${time}`;
      return free;
    };
    if (isHandler(name)) {
      if (byDefault) return another();
      throw new Error(`Service name already registered: ${name}`);
    }
    for (const [dto, registration] of this.registrations) {
      if (registration.name !== name || isItself(registration)) continue;
      if (byDefault) return another();
      if (registration.byDefault === undefined)
        throw new Error(`Service name already registered: ${name}`);
      this.registrations.set(dto, { ...registration, name: another() });
    }
    return name;
  }

  /** The DTO registered now under that identity: itself, or another declaration of it. */
  private declared(known: DtoIdentity): DtoKey | undefined {
    if (known.wire === undefined) return undefined;
    for (const dto of this.registrations.keys()) {
      const theirs = keyIdentity(dto);
      if (theirs.kind === known.kind && theirs.wire === known.wire) return dto;
    }
    return undefined;
  }

  /**
   * Whether a service is the same declaration as `before`, evaluated again — what a bundler does
   * to a module on a hot reload: another class object of the same name, class name and layer, for
   * the same DTO or another declaration of it. Anything else the checks after it refuse or accept
   * as they always did.
   *
   *     Send₂  after  Send₁, for CommandSend   ->  true: it takes its place
   *     Other  after  Send₁, for CommandSend   ->  false: still refused
   */
  private redeclares(
    before: Registration,
    Service: ServiceClass<Executable, unknown>,
    layer: Layer,
    name: string,
  ): boolean {
    return (
      before.name === name &&
      before.layer === layer &&
      before.Service !== Service &&
      before.Service.name === Service.name
    );
  }

  /**
   * 1. A class registered once, for the events listed: register it for N in one call.
   * 2. Its name is no other handler's or service's here: both are said `<context>/<Name>`.
   * Final: registered; the next delivery reaches it.
   */
  private registerHandler(
    Handler: HandlerClass,
    name: string,
    events: readonly EventKey[],
  ): void {
    if (this.eventHandlers.some((one) => one.Handler === Handler)) {
      throw new Error(`Event handler already registered: ${name} — list all its events once`);
    }
    // The same handler evaluated again (a hot reload): another class of the same name and class
    // name, for the same events — it takes the place of the one it re-declares.
    const again = this.eventHandlers.findIndex(
      (one) =>
        one.name === name &&
        one.Handler !== Handler &&
        one.Handler.name === Handler.name &&
        one.events.length === events.length &&
        one.events.every(
          (event, i) => keyIdentity(event).wire === keyIdentity(events[i]!).wire,
        ),
    );
    if (again >= 0) this.eventHandlers.splice(again, 1);
    this.eventHandlers.push({ name: this.claimed(name, false), Handler, events });
    this.revision++;
  }

  private generation(): Generation {
    if (this.built && this.builtRevision === this.revision) return this.built;
    const revision = this.revision;
    const built = this.buildGeneration();
    this.built = built;
    this.builtRevision = revision;
    return built;
  }

  private buildGeneration(): Generation {
    const registrations = new Map(this.registrations);
    const dependencies = new Map(this.dependencyValues);
    const handlers: Handlers = {
      global: [...this.handlers.global],
      feature: [...this.handlers.feature],
      application_service: [...this.handlers.application_service],
    };
    const expectedTypes = [...this.expected];
    const expected = (error: unknown) => expectedTypes.some((type) => error instanceof type);
    const interceptors = [...this.interceptors];
    const everyContext = processHearing();
    const announce = {
      started: (heard: ExecutionStarted) => {
        announceTo(this.listeners.started, heard);
        announceTo(everyContext.started, heard);
      },
      completed: (heard: ExecutionCompleted) => {
        announceTo(this.listeners.completed, heard);
        announceTo(everyContext.completed, heard);
      },
    };
    // One instance per service, whatever number of DTOs it takes: a singleton of its generation.
    const instances = new Map<
      ServiceClass<Executable, unknown>,
      Executor<Executable, unknown>
    >();
    // A generated DTO has no class: it is found by its kind and wire identity.
    const generated = new Map<string, Registration>();
    // One identity is one Command: a generated one of a class registered here is that class's.
    const commandClasses = new Map<string, CommandClass<AnyCommand>>();
    for (const [dto, registration] of registrations) {
      if (!instances.has(registration.Service)) {
        const instance = new registration.Service();
        if (!isExecutor(instance)) {
          throw new Error(`Registered service is unavailable: ${registration.name}`);
        }
        instances.set(registration.Service, instance);
      }
      const known = keyIdentity(dto);
      if (known.type === undefined)
        generated.set(`${known.kind}:${known.wire}`, registration);
      else if (isCommandClass(dto) && known.wire !== undefined)
        commandClasses.set(known.wire, dto);
    }
    const asRegistered = (given: Executable): Executable => {
      const known = identityOf(given);
      if (known?.kind !== "command" || known.type !== undefined) return given;
      const type = commandClasses.get(known.wire ?? "");
      return type === undefined ? given : instanceOf(type, given);
    };
    const dispatch: GenerationDispatch = async (
      given,
      parent,
      featureOnly = false,
      scope = {},
      options = {},
    ) => {
      const executable = asRegistered(given);
      // Exact constructor identity — a subclass of a registered class is another one —; a
      // generated DTO, by its kind and wire identity.
      const known = identityOf(executable);
      const target =
        known === undefined
          ? undefined
          : known.type !== undefined
            ? registrations.get(known.type as DtoKey)
            : generated.get(`${known.kind}:${known.wire}`);
      if (!target) throw new Error(noExecutorFor(executable, this.name));
      if (featureOnly && target.layer !== "feature") {
        throw new Error("An ApplicationService may compose only Features");
      }
      const service = instances.get(target.Service);
      if (!service) {
        throw new Error(`Registered service is unavailable: ${target.name}`);
      }
      if (target.byDefault) this.answeredByDefault.add(known?.wire ?? "");
      const attributes: Attributes = {
        ...(known?.kind === "event" && known.wire ? { "sincpro.event": known.wire } : {}),
        ...(known?.kind === "command" && known.wire ? { "sincpro.command": known.wire } : {}),
        ...(target.operation ? { "sincpro.operation": target.operation.identity } : {}),
        ...(target.replaces ? { "sincpro.replaces": target.replaces } : {}),
      };
      return executeService(service, executable, {
        boundedContext: this.name,
        name: target.name,
        layer: target.layer,
        attributes,
        dependencies,
        context: () => ({ ...processContext.values, ...this.context.values, ...scope }),
        ...(parent ? { parent } : {}),
        // A root called from another run continues it; a child continues its parent.
        ...(options.caller && !parent ? { caller: options.caller } : {}),
        // A delivered message — an event, a Command — continues the flow of what caused it.
        ...(options.cause && !parent ? { cause: options.cause } : {}),
        ...(options.signal ? { signal: options.signal } : {}),
        ...(target.operation ? { operation: target.operation } : {}),
        ...(options.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : {}),
        ...(options.headers ? { headers: options.headers } : {}),
        featureBus: (execution) =>
          new FeatureBus((child, options) => dispatch(child, execution, true, {}, options)),
        expected,
        handlers: handlers[target.layer],
        interceptors: interceptors
          .filter((one) => concerns(one.dtos, executable))
          .map((one) => one.what),
        announce,
      });
    };
    const root: Generation["root"] = async (executable, scope, options) => {
      try {
        return await dispatch(executable, undefined, false, scope, options);
      } catch (error) {
        let escaping = error;
        if (handlers.global.length > 0) {
          try {
            const answer = await handled(handlers.global, error);
            logHandled("bounded_context", { boundedContext: this.name });
            return answer;
          } catch (thrown) {
            escaping = thrown;
          }
        }
        this.escaped(executable, escaping, expected);
        throw escaping;
      }
    };
    // The event handlers of this generation: one instance each, a singleton like a service.
    const eventHandlers = this.eventHandlers.map((registration) => ({
      registration,
      instance: new registration.Handler(),
    }));
    const context = () => ({ ...processContext.values, ...this.context.values });
    const consumersOf = (event: DomainEvent | RemoteEvent): readonly EventConsumer[] => {
      const known = identityOf(event);
      if (known?.kind !== "event") return [];
      const consumers: EventConsumer[] = [];
      const useCase =
        known.type !== undefined
          ? registrations.get(known.type as DtoKey)
          : generated.get(`event:${known.wire}`);
      if (useCase) {
        consumers.push({
          key: this.name,
          consume: (heard, cause) => root(heard, {}, cause ? { cause } : {}),
        });
      }
      for (const { registration, instance } of eventHandlers) {
        if (!registration.events.some((key) => handles(key, known))) continue;
        consumers.push({
          key: `${this.name}/${registration.name}`,
          consume: (heard, cause) =>
            runHandler(instance, heard, {
              owner: this.name,
              name: registration.name,
              dependencies,
              context,
              ...(cause ? { cause } : {}),
              boundedContextOf: (execution) => bindDependency(this, execution) as object,
              expected,
              interceptors: interceptors
                .filter((one) => concerns(one.dtos, heard))
                .map((one) => one.what),
              announce,
              failed: (failure) => {
                announceTo(this.listeners.failed, failure);
                announceTo(everyContext.failed, failure);
              },
            }),
        });
      }
      return consumers;
    };
    return { root, consumersOf };
  }
}
