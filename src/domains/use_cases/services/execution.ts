import { digestOf } from "@sincpro/client-framework/domains/common/domain/digest";
import { newEntityId } from "@sincpro/client-framework/domains/common/domain/ids";
import { markRepeatable } from "@sincpro/client-framework/domains/common/domain/repeatable";
import type { ContextValues } from "@sincpro/client-framework/domains/context/entrypoints";
import type { RemoteOperation } from "@sincpro/client-framework/domains/contracts/entrypoints";
import { writes } from "@sincpro/client-framework/domains/contracts/entrypoints/internal";
import {
  type Attributes,
  describeFailure,
  NO_TRACER,
  type Outcome,
  type Span,
  tenantOf,
  userOf,
} from "@sincpro/client-framework/domains/observability/entrypoints";
import {
  executionLogger,
  firstReport,
  logExecution,
  logHandled,
  observabilityNow,
  remoteSpan,
} from "@sincpro/client-framework/domains/observability/entrypoints/internal";
import {
  type Executable,
  isQuery,
} from "@sincpro/client-framework/domains/use_cases/domain/dto";
import type { ErrorHandler } from "@sincpro/client-framework/domains/use_cases/domain/errors";
import {
  type Execution,
  writeInside,
} from "@sincpro/client-framework/domains/use_cases/domain/execution";
import type {
  Cause,
  ExecutionCompleted,
  ExecutionStarted,
  Interceptor,
  PipelineLayer,
} from "@sincpro/client-framework/domains/use_cases/domain/pipeline";
import { bindDependency } from "@sincpro/client-framework/domains/use_cases/services/binding";
import { identityOf } from "@sincpro/client-framework/domains/use_cases/services/dto-keys";
import { handled } from "@sincpro/client-framework/domains/use_cases/services/error-handlers";
import { runAround } from "@sincpro/client-framework/domains/use_cases/services/interceptors";

type Layer = PipelineLayer;

/** Where a failure first happened: the run, its executable, its layer and how it ended. */
export type FailedAt = {
  readonly execution: Execution;
  readonly executable: Executable;
  readonly layer: Layer;
  readonly outcome: Outcome;
};

const FAILED_AT = new WeakMap<object, FailedAt>();

/** Where `error` first failed, when it is an object a run threw; `undefined` otherwise. */
export function failedAt(error: unknown): FailedAt | undefined {
  return error !== null && typeof error === "object" ? FAILED_AT.get(error) : undefined;
}

/** Who hears the moments of a run: read when they happen, so a listener added later hears. */
export interface Announcer {
  started(heard: ExecutionStarted): void;
  completed(heard: ExecutionCompleted): void;
}

export interface ExecutionOptions {
  readonly boundedContext: string;
  readonly name: string;
  readonly layer: Layer;
  /** What else its span says: the event it executes, the service it replaced. */
  readonly attributes?: Attributes;
  readonly dependencies: ReadonlyMap<string, unknown>;
  readonly context: () => ContextValues;
  readonly parent?: Execution;
  /**
   * The run that called this root from outside its bounded context — a Feature of another
   * bounded context — through a bounded context bound to it (`BIND`): its span
   * is the parent, its flow continues, it is the cause and its signal cancels this one; the
   * context, dependencies and handlers stay this bounded context's.
   */
  readonly caller?: Execution;
  /** What caused a root run from outside: a delivered event's envelope continues its chain. */
  readonly cause?: Cause;
  /** What cancels a root run; a child inherits its parent's. */
  readonly signal?: AbortSignal;
  /** The operation of a server its service is registered for, when it is a generated Command's. */
  readonly operation?: RemoteOperation;
  /** The gesture's key it was executed with. */
  readonly idempotencyKey?: string;
  /** What its requests carry besides; a child inherits its parent's. */
  readonly headers?: Readonly<Record<string, string>>;
  readonly featureBus: (execution: Execution) => object;
  /**
   * The bounded context an event handler of it reaches as `this.boundedContext`, bound to the
   * handler's run; none for a Feature, nor for a `Subscriber`'s handler.
   */
  readonly boundedContextOf?: (execution: Execution) => object;
  /** What runs around the service, outermost first. */
  readonly interceptors: readonly Interceptor[];
  /** Who hears it start and answer. */
  readonly announce: Announcer;
  /** The bounded context's expected errors: they end `refused`, never reported. */
  readonly expected: (error: unknown) => boolean;
  /** The bounded context's handlers for this layer: what answers a failure instead of raising it. */
  readonly handlers: readonly ErrorHandler[];
}

const REPORTED_BY_EXECUTION = new WeakMap<Execution, Set<unknown>>();

/** What each run has asked of others, and how many times. */
const STEPS = new WeakMap<Execution, Map<string, number>>();

/**
 * The idempotency key of a run a delivered message began. A Command has one consumer, and the
 * message's id is its key; each consumer of an event adds which one it is.
 *
 *     deliveredKey("message-1", "payments.ChargeDue", <a Command>)  ->  "message-1"
 *     deliveredKey("message-1", "payments.OnSalePaid", <an event>)  ->  "message-1/payments.OnSalePaid"
 */
function deliveredKey(message: string, useCase: string, executable: Executable): string {
  return identityOf(executable)?.kind === "event"
    ? `${message}/${encodeURIComponent(useCase)}`
    : message;
}

/**
 * The idempotency key of a run that another one began: that run's, the operation it executes — or
 * its use case —, and what it is asked.
 *
 *     stepKey(above, "payments.CommandChargeDue", command)
 *       ->  "gesture-1/payments.CommandChargeDue/2cgj4vaffah"
 *     the same, asked once more by that run
 *       ->  "gesture-1/payments.CommandChargeDue/2cgj4vaffah#2"
 *
 * Context: a use case of several writes is repeated whole — a person tries again, a message is
 * delivered again —, and part of it may be done. A step that asks the same has the key it had, so
 * the server answers what it already did; one that asks for something else never takes that key,
 * even when the steps before it are not there anymore.
 */
function stepKey(above: Execution, name: string, executable: Executable): string {
  // A header is ASCII, and a class may be called in any language.
  const step = `${encodeURIComponent(name)}/${digestOf(executable)}`;
  const steps = STEPS.get(above) ?? new Map<string, number>();
  const time = (steps.get(step) ?? 0) + 1;
  STEPS.set(above, steps.set(step, time));
  return `${above.idempotencyKey}/${step}${time === 1 ? "" : `#${time}`}`;
}

/** What a cancelled run fails with: an `AbortError`, whatever the signal was aborted with. */
function abortedBy(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  if (reason instanceof Error && reason.name === "AbortError") return reason;
  return Object.assign(new Error("The run was cancelled"), {
    name: "AbortError",
    cause: reason,
  });
}

/**
 * What `running` answers — or the cancellation, the moment `signal` aborts: the caller stops
 * waiting even when the service does not look at its signal.
 */
function untilAborted<T>(running: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(abortedBy(signal));
    signal.addEventListener("abort", abort, { once: true });
    running.then(
      (answer) => {
        signal.removeEventListener("abort", abort);
        resolve(answer);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", abort);
        reject(error);
      },
    );
  });
}

/** Observability adapters are best-effort; their failures must not replace a business result. */
function observe<T>(work: () => T, fallback: T): T {
  try {
    return work();
  } catch {
    return fallback;
  }
}

function serviceView(target: object, options: ExecutionOptions, execution: Execution) {
  const dependencies = new Map<string, unknown>();
  const logger = executionLogger(options.layer, execution);
  let features: object | undefined;
  let own: object | undefined;
  return new Proxy(target, {
    get(held, property, receiver) {
      if (property === "context") return execution.context;
      if (property === "span") return execution.span;
      if (property === "logger") return logger;
      if (property === "signal") return execution.signal;
      if (property === "execution") return execution;
      if (property === "featureBus" && options.layer === "application_service") {
        return (features ??= options.featureBus(execution));
      }
      if (property === "boundedContext" && options.boundedContextOf) {
        return (own ??= options.boundedContextOf(execution));
      }
      if (typeof property === "string" && options.dependencies.has(property)) {
        if (!dependencies.has(property)) {
          dependencies.set(
            property,
            bindDependency(options.dependencies.get(property), execution),
          );
        }
        return dependencies.get(property);
      }
      if (Reflect.has(held, property))
        return Reflect.get(held, property, receiver) as unknown;
      if (typeof property === "string") {
        throw new Error(
          `${options.boundedContext}: dependency or member is not registered: ${property}`,
        );
      }
      return undefined;
    },
    set(held, property, value) {
      if (
        property === "context" ||
        property === "span" ||
        property === "logger" ||
        property === "signal" ||
        property === "execution" ||
        property === "featureBus" ||
        property === "boundedContext" ||
        (typeof property === "string" && options.dependencies.has(property))
      ) {
        throw new Error(
          `Execution dependencies and context are read-only: ${String(property)}`,
        );
      }
      return Reflect.set(held, property, value);
    },
  });
}

/** What a run calls on its service: `handle` for an event handler, `execute` for a use case. */
function entryOf(layer: Layer): "handle" | "execute" {
  return layer === "event_handler" ? "handle" : "execute";
}

/**
 * One pipeline for every registered Feature, ApplicationService and event handler.
 *
 * 1. A span `<bounded context>/<Service>`, a child of the run above it when there is one (its
 *    parent, or the caller from outside), and the execution every dependency, `this.logger` and
 *    child Feature are bound to. Its chain: the run above's correlation (or the cause's, or its
 *    own id for a root), caused by the run above or the delivered event.
 * 2. Its start is announced; the interceptors run around the service, which sees the
 *    execution through its own view of the instance. A write inside a run that only reads is
 *    refused before any of them.
 * 3. A failure is observed where it happened: its outcome (expected by the bounded context →
 *    `refused`; else the outcome it already had where it first failed — another bounded
 *    context's rules —; else the process's `outcomeOf`), the span closed with it, its log line,
 *    where it first failed and — when `failed`, and only once per error along the flow — its
 *    report.
 * 4. Then the layer's error handlers answer it, in order; with none, or when the last throws,
 *    the error reaches the caller.
 * Final: the service's answer — announced —, or its handlers'.
 */
export async function executeService(
  target: object,
  command: Executable,
  options: ExecutionOptions,
): Promise<unknown> {
  const ports = observabilityNow();
  const startedAt = Date.now();
  const useCase = `${options.boundedContext}.${options.name}`;
  const context = options.parent?.context ?? options.context();
  const id = newEntityId();
  // The run above this one: its parent in the bounded context, or the caller from outside.
  const above = options.parent ?? options.caller;
  const correlationId = above?.correlationId ?? options.cause?.correlationId ?? id;
  const causationId = above?.id ?? options.cause?.id;
  const layer = options.layer;
  // Who is running, on the span as on its lines and its report.
  const release = ports.identity?.release;
  const tenant = tenantOf(context, ports.identity);
  const userId = userOf(context, ports.identity);
  const attributes: Attributes = {
    ...(release ? { release } : {}),
    ...(tenant ? { tenant } : {}),
    ...(userId ? { user_id: userId } : {}),
    "sincpro.use_case": useCase,
    "sincpro.layer": options.layer,
    "sincpro.context": options.boundedContext,
    "sincpro.execution_id": id,
    "sincpro.correlation_id": correlationId,
    ...(causationId ? { "sincpro.causation_id": causationId } : {}),
    ...options.attributes,
  };
  // A delivered message from another process continues its trace: its span is the parent.
  const parentSpan =
    above?.span ??
    (options.cause?.traceparent
      ? remoteSpan(options.cause.traceparent, options.cause.tracestate)
      : undefined);
  const span: Span = observe(
    () =>
      ports.tracer.start(`${options.boundedContext}/${options.name}`, {
        ...(parentSpan ? { parent: parentSpan } : {}),
        attributes,
      }),
    NO_TRACER.start(useCase, {}),
  );
  let idempotencyKey: string | undefined;
  // What its service was given last: an interceptor passes on another — a real run made dry.
  let given = command;
  const execution: Execution = {
    id,
    useCase,
    boundedContext: options.boundedContext,
    parent: above,
    correlationId,
    causationId,
    signal: options.signal ?? above?.signal,
    operation: options.operation,
    get onlyReads() {
      return (
        above?.onlyReads === true ||
        isQuery(given) ||
        (options.operation !== undefined && !writes(options.operation, given))
      );
    },
    // Told when it is asked for: a run that writes nothing never needs one.
    get idempotencyKey() {
      return (idempotencyKey ??=
        options.idempotencyKey ??
        (options.cause
          ? deliveredKey(options.cause.id, useCase, command)
          : above
            ? stepKey(above, options.operation?.identity ?? useCase, command)
            : id));
    },
    headers: options.headers ?? options.parent?.headers,
    span,
    context,
  };
  const reported = above
    ? (REPORTED_BY_EXECUTION.get(above) ?? new Set<unknown>())
    : new Set<unknown>();
  REPORTED_BY_EXECUTION.set(execution, reported);
  logExecution(layer, execution);
  observe(
    () => options.announce.started({ executable: command, execution, layer }),
    undefined,
  );

  const finish = (error?: { value: unknown }): Outcome => {
    const outcome: Outcome = error
      ? observe(
          () =>
            options.expected(error.value)
              ? "refused"
              : (failedAt(error.value)?.outcome ?? ports.outcomeOf(error.value)),
          "failed",
        )
      : "ok";
    // A failure is described once, by the run where it was raised; a run it crosses on the way
    // out says only where it failed, and its span takes the error status, not the exception.
    const origin = error ? failedAt(error.value) : undefined;
    const failure = error
      ? observe(
          () => describeFailure(error.value, outcome, origin?.execution.useCase),
          undefined,
        )
      : undefined;
    observe(
      () =>
        span.set({
          "sincpro.outcome": failure ? failure.kind : "ok",
          ...(failure ? { "sincpro.fault": failure.fault, "error.type": failure.type } : {}),
        }),
      undefined,
    );
    observe(() => span.end(outcome, origin ? undefined : error?.value), undefined);
    logExecution(layer, execution, {
      outcome,
      durationMs: Math.max(0, Date.now() - startedAt),
      ...(failure ? { failure } : {}),
    });
    if (outcome === "failed" && error && ports.reporter && !reported.has(error.value)) {
      reported.add(error.value);
      // Mark for reportError outside the call; a different root may report the same Error.
      firstReport(error.value);
      observe(
        () =>
          ports.reporter?.report(error.value, {
            useCase,
            traceId: span.traceId,
            executionId: id,
            context,
            ...(release ? { release } : {}),
            ...(ports.identity
              ? {
                  serviceName: ports.identity.serviceName,
                  serviceVersion: ports.identity.serviceVersion,
                }
              : {}),
            ...(tenant ? { tenant } : {}),
            ...(userId ? { userId } : {}),
            boundedContext: options.boundedContext,
            layer,
            ...(span.spanId ? { spanId: span.spanId } : {}),
            ...(failure ? { errorType: failure.type, kind: failure.kind } : {}),
          }),
        undefined,
      );
    }
    if (
      error?.value !== null &&
      typeof error?.value === "object" &&
      !FAILED_AT.has(error.value)
    )
      FAILED_AT.set(error.value, {
        execution,
        executable: command,
        layer,
        outcome,
      });
    return outcome;
  };

  const view = serviceView(target, options, execution);
  const execute = Reflect.get(target, entryOf(options.layer)) as (
    executable: Executable,
  ) => unknown;
  const service = (current: Executable) => {
    // Run again by an interceptor, it takes the same steps.
    STEPS.delete(execution);
    given = current;
    return Promise.resolve(Reflect.apply(execute, view, [current]));
  };
  let answer: unknown;
  try {
    const signal = execution.signal;
    if (signal?.aborted) throw abortedBy(signal);
    const refused =
      above && options.operation && writeInside(above, options.operation, command);
    if (refused) throw refused;
    const running = runAround(options.interceptors, service, command, {
      boundedContext: options.boundedContext,
      useCase,
      layer,
      execution,
      logger: executionLogger(layer, execution),
    });
    answer = signal === undefined ? await running : await untilAborted(running, signal);
  } catch (error) {
    // Nothing was written from the first run to the last: whoever asked may ask the same again. A
    // reading that fails inside a write leaves the write to be checked.
    if (above === undefined && execution.onlyReads) markRepeatable(error);
    finish({ value: error });
    if (options.handlers.length === 0) throw error;
    const recovered = await handled(options.handlers, error);
    logHandled(layer, { execution });
    return recovered;
  }
  finish();
  observe(
    () =>
      options.announce.completed({
        executable: command,
        execution,
        layer,
        answer,
        durationMs: Math.max(0, Date.now() - startedAt),
      }),
    undefined,
  );
  return answer;
}
