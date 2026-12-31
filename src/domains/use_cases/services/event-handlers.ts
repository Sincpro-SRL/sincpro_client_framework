import type { ContextValues } from "@sincpro/client-framework/domains/context/entrypoints";
import type { Outcome } from "@sincpro/client-framework/domains/observability/entrypoints";
import { observabilityNow } from "@sincpro/client-framework/domains/observability/entrypoints/internal";
import type { EventKey } from "@sincpro/client-framework/domains/use_cases/domain/consumers";
import {
  EVENT_NAME,
  type EventDescriptor,
  type Executable,
  type ExecutableOf,
} from "@sincpro/client-framework/domains/use_cases/domain/dto";
import type { Execution } from "@sincpro/client-framework/domains/use_cases/domain/execution";
import type {
  Cause,
  ExecutionFailed,
  Interceptor,
} from "@sincpro/client-framework/domains/use_cases/domain/pipeline";
import {
  EventHandler,
  givenNameOf,
  type HandledEvent,
} from "@sincpro/client-framework/domains/use_cases/domain/services";
import {
  type DtoIdentity,
  isEventClass,
  isEventDescriptor,
  keyIdentity,
} from "@sincpro/client-framework/domains/use_cases/services/dto-keys";
import {
  type Announcer,
  executeService,
  failedAt,
} from "@sincpro/client-framework/domains/use_cases/services/execution";

/** An event handler's class, as it is registered: whichever events it handles. */
export type HandlerClass = new () => { handle(event: HandledEvent): unknown };

/** A registered event handler: its name, its class, the events it handles. */
export type HandlerRegistration = {
  readonly name: string;
  readonly Handler: HandlerClass;
  readonly events: readonly EventKey[];
};

/** The events of `K` that say their type: a generated one's entry is only its name, and its
 *  handler says what it receives. */
type TypedEventOf<K> = K extends readonly EventKey[]
  ? TypedEventOf<K[number]>
  : K extends EventDescriptor
    ? never
    : ExecutableOf<K> & HandledEvent;

/** An event handler's class that handles every event of `K`: one, or a list. */
export type HandlerFor<K> = new () => {
  // A property, not a method: TypeScript then checks that `handle` takes every event listed.
  handle: (event: TypedEventOf<NoInfer<K>>) => unknown;
};

/**
 * What `handler(...)` answers when it is not given the class: the function that registers an
 * event handler — called with the class, or applied as a decorator (standard or legacy).
 */
export type HandlerRegistrar<E extends HandledEvent> = <
  // A property, not a method: TypeScript then checks that `handle` takes every event listed.
  S extends new () => { handle: (event: NoInfer<E>) => unknown },
>(
  Handler: S,
  decorator?: ClassDecoratorContext<S>,
) => S;

/**
 * The events a handler is registered for — one or N —, each an event's class or a generated
 * event's entry, with a valid wire name, none twice.
 */
export function eventKeysOf(events: EventKey | readonly EventKey[]): readonly EventKey[] {
  const keys: readonly EventKey[] = Array.isArray(events) ? events : [events as EventKey];
  if (keys.length === 0) throw new TypeError("An event handler handles one event at least");
  const wires = new Set<string>();
  for (const key of keys) {
    if (!isEventClass(key) && !isEventDescriptor(key)) {
      throw new TypeError(
        "An event handler is registered for events: a DomainEvent's class, or a generated event's entry",
      );
    }
    const wire = keyIdentity(key).wire ?? "";
    if (!EVENT_NAME.test(wire)) {
      throw new Error(
        `${wire || "An event"} is not an event's name: <context>.<aggregate>.vN.<fact>`,
      );
    }
    if (wires.has(wire)) throw new Error(`The handler lists ${wire} twice`);
    wires.add(wire);
  }
  return keys;
}

/** How an event handler is registered: what it is called. */
export type HandlerOptions = {
  /**
   * Its name — `<owner>/<Name>` on its spans and logs, and the consumer a stored queue
   * acknowledges —, given as a string literal so no minifier rewrites it: an identifier, as its
   * class would be called (`"OnSaleChanged"`). Without it, a standard decorator's
   * `context.name`, else the class's `name`, as always.
   */
  name?: string;
};

/** Whether what was given beside the events is the handler's class, not how it is registered. */
export function isHandlerClass(
  given: HandlerClass | HandlerOptions | undefined,
): given is HandlerClass {
  return typeof given === "function";
}

/**
 * Registers `Handler` with `register`, at once or — applied as a standard decorator — once its
 * class is defined; its name is the one `options` gives (a string, untouched by a minifier),
 * else the class's as the code wrote it (a decorator's `context.name`, untouched too), else its
 * `name`.
 */
export function handlerRegistrar<E extends HandledEvent>(
  register: (Handler: HandlerClass, name: string) => void,
  options?: HandlerOptions,
): HandlerRegistrar<E> {
  const given = givenNameOf(options);
  return (Handler, decorator) => {
    const take = () => {
      if (!(Handler.prototype instanceof EventHandler)) {
        throw new TypeError("An event handler extends EventHandler");
      }
      const name = given ?? decorator?.name ?? Handler.name;
      if (typeof name !== "string" || name.trim() === "") {
        throw new Error(
          "An event handler is a named class: its name is said in spans and logs",
        );
      }
      register(Handler, name);
    };
    if (decorator) decorator.addInitializer(take);
    else take();
    return Handler;
  };
}

/** Whether a handler registered for `key` handles the event `known` identifies. */
export function handles(key: EventKey, known: DtoIdentity): boolean {
  if (known.type !== undefined) return key === known.type;
  return isEventDescriptor(key) && key.name === known.wire;
}

/** What a run of an event handler needs besides the handler and the event. */
export type HandlerRun = {
  readonly owner: string;
  readonly name: string;
  readonly dependencies: ReadonlyMap<string, unknown>;
  readonly context: () => ContextValues;
  readonly cause?: Cause;
  readonly boundedContextOf?: (execution: Execution) => object;
  readonly expected: (error: unknown) => boolean;
  readonly interceptors: readonly Interceptor[];
  readonly announce: Announcer;
  /** Told once when a failure escapes the handler. */
  readonly failed: (heard: ExecutionFailed) => void;
};

/**
 * Runs an event handler in the pipeline of every use case, in its own layer (`event_handler`):
 * its span `<owner>/<Handler>`, continuing the message's flow and trace; a failure is observed
 * there, told once (`failed`) and thrown — a handler has no error handlers: what it executes
 * answers in its own bounded context.
 */
export async function runHandler(
  instance: object,
  event: Executable,
  run: HandlerRun,
): Promise<unknown> {
  const wire = keyIdentityOf(event);
  try {
    return await executeService(instance, event, {
      boundedContext: run.owner,
      name: run.name,
      layer: "event_handler",
      attributes: wire ? { "sincpro.event": wire } : {},
      dependencies: run.dependencies,
      context: run.context,
      ...(run.cause ? { cause: run.cause } : {}),
      featureBus: () => ({}),
      ...(run.boundedContextOf ? { boundedContextOf: run.boundedContextOf } : {}),
      expected: run.expected,
      handlers: [],
      interceptors: run.interceptors,
      announce: run.announce,
    });
  } catch (error) {
    const at = failedAt(error);
    let outcome: Outcome = "failed";
    try {
      outcome =
        at?.outcome ??
        (run.expected(error) ? "refused" : observabilityNow().outcomeOf(error));
    } catch {
      // An outcome that cannot be told is a failure.
    }
    try {
      run.failed({
        executable: at?.executable ?? event,
        execution: at?.execution,
        layer: at?.layer,
        error,
        outcome,
      });
    } catch {
      // Telling a listener never changes the failure.
    }
    throw error;
  }
}

/** An event's wire name, for its span. */
function keyIdentityOf(event: Executable): string | undefined {
  const name = (event as { name?: unknown }).name;
  return typeof name === "string" ? name : undefined;
}
