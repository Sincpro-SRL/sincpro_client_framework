import type {
  OperationOptions,
  OperationTransport,
  RemoteOperation,
} from "@sincpro/client-framework/client/domain/operation";
import type {
  CallOptions,
  SendOptions,
} from "@sincpro/client-framework/client/domain/operation";
import type {
  Transport,
  UploadOptions,
} from "@sincpro/client-framework/client/domain/transport";
import { timeZoneNow } from "@sincpro/client-framework/common/time";
import { plainCodec } from "@sincpro/client-framework/context/adapters/plain-codec";
import { CONTEXT_HEADER, travels } from "@sincpro/client-framework/context/domain/codec";
import { BIND } from "@sincpro/client-framework/context/domain/run";
import {
  type Execution,
  isBindable,
  writeInside,
} from "@sincpro/client-framework/core/domain/execution";
import { traceparentOf } from "@sincpro/client-framework/observability/services/trace-context";
import type { Criteria } from "@sincpro/criteria";

/** Whether a value is a `Transport`: what a run binds to itself even without `BIND`. */
export function isTransport(value: unknown): value is Transport {
  if (value === null || typeof value !== "object") return false;
  const one = value as Partial<Transport>;
  return (
    typeof one.list === "function" &&
    typeof one.one === "function" &&
    typeof one.send === "function"
  );
}

/**
 * `over` on top of `base`, a header's name being one whatever its case.
 *
 *     withHeaders({ Traceparent: "a", accept: "b" }, { traceparent: "c" })
 *       ->  { accept: "b", traceparent: "c" }
 */
function withHeaders(
  base: Readonly<Record<string, string>> | undefined,
  over: Readonly<Record<string, string>> | undefined,
): Record<string, string> {
  const written = new Set(Object.keys(over ?? {}).map((name) => name.toLowerCase()));
  const kept = Object.entries(base ?? {}).filter(
    ([name]) => !written.has(name.toLowerCase()),
  );
  return { ...Object.fromEntries(kept), ...over };
}

/**
 * What every request of an execution carries: its trace (`traceparent`, W3C), its context
 * (`sincpro-context`, the header sincpro_framework's entrances read, written with `plainCodec`)
 * and the headers it was executed with. Nothing when it has none of them.
 *
 * The server cuts months, weeks, days, hours and `today` on `timezone`. A run whose context
 * names one keeps it (a user in La Paz looking at Madrid). A run that names none still sends
 * the zone the screen reads in — `timeZoneNow()`, the zone installed for the process, else the
 * platform's — so the server does not cut in UTC while the screen reads another clock. The
 * stored context is not changed: only the header's copy gains the key.
 */
export function headersOf(execution: Execution): Record<string, string> {
  const headers: Record<string, string> = {};
  const { span, context } = execution;
  const traceparent = traceparentOf(span);
  if (traceparent !== undefined) {
    headers["traceparent"] = traceparent;
    if (span.state) headers["tracestate"] = span.state;
  }
  const sent = contextSent(context);
  // Only what travels: an object or a function held in the context stays in this process.
  if (Object.values(sent).some(travels)) headers[CONTEXT_HEADER] = plainCodec.dumps(sent);
  return withHeaders(execution.headers, headers);
}

/** The context the header carries. A named `timezone` is kept; any other run gets the screen's. */
function contextSent(context: Execution["context"]): Execution["context"] {
  const named = context["timezone"];
  if (typeof named === "string" && named.trim() !== "") return context;
  return { ...context, timezone: timeZoneNow() };
}

/**
 * The transport, writing the execution's headers on every call — the caller's own headers of a
 * call still win.
 *
 * Context: the transport's own headers (`restTransport({ headers })`) are the session's — the
 * token, the tenant — the same for every call; these are the use case's, different for two use
 * cases running at once, so they travel per call (`CallOptions`). A call that gives no signal of
 * its own is cancelled with the run.
 */
/**
 * The dependency as it is — its state, its own methods, its getters —, with only its wire's
 * methods carrying the run. Binding a transport never takes away what the dependency is: an
 * Odoo client that happens to have a `call` is still the Odoo client, and `setServer` still sets
 * the server of the one the app holds.
 *
 * Context: it used to answer a new object with only the wire's methods, and only when the run had
 * something to carry (a trace, a context, a signal): with tracing on, every other method vanished
 * — `this.odoo.setServer is not a function` on a phone, never in a test without a tracer.
 */
function keeping<T extends object>(original: T, wire: Partial<T>): T {
  return new Proxy(original, {
    get(target, property) {
      if (Object.hasOwn(wire, property))
        return (wire as Record<PropertyKey, unknown>)[property];
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
    set: (target, property, value) => Reflect.set(target, property, value, target),
    has: (target, property) => Object.hasOwn(wire, property) || property in target,
  });
}

export function bindTransport(transport: Transport, execution: Execution): Transport {
  const own = headersOf(execution);
  const cancels = execution.signal;
  if (Object.keys(own).length === 0 && cancels === undefined) return transport;
  const call = <O extends CallOptions>(options?: O): O =>
    ({ ...options, headers: withHeaders(own, options?.headers) }) as O;
  const bound: Partial<Transport> = {
    list: <T>(
      route: string,
      criteria: Criteria<T>,
      signal?: AbortSignal,
      options?: CallOptions,
    ) => transport.list<T>(route, criteria, signal ?? cancels, call(options)),
    one: <T>(route: string, signal?: AbortSignal, options?: CallOptions) =>
      transport.one<T>(route, signal ?? cancels, call(options)),
    send: <T>(
      method: Parameters<Transport["send"]>[0],
      route: string,
      body: unknown,
      signal?: AbortSignal,
      options?: SendOptions,
    ) => transport.send<T>(method, route, body, signal ?? cancels, call(options)),
  };
  const read = transport.read;
  if (read !== undefined)
    bound.read = <T>(route: string, signal?: AbortSignal, options?: CallOptions) =>
      read.call(transport, route, signal ?? cancels, call(options)) as Promise<T>;
  const download = transport.download;
  if (download !== undefined)
    bound.download = (route: string, signal?: AbortSignal, options?: CallOptions) =>
      download.call(transport, route, signal ?? cancels, call(options));
  const upload = transport.upload;
  if (upload !== undefined)
    bound.upload = (
      link: string,
      file: Blob,
      signal?: AbortSignal,
      options?: UploadOptions,
    ) => upload.call(transport, link, file, signal ?? cancels, call(options));
  return keeping(transport, bound);
}

/**
 * The operation transport, calling as `execution`: every call carries the run's trace and
 * context as headers and is cancelled with the run — the caller's own headers and signal still
 * win. In a run that only reads, a write is refused before it is sent (`writeInside`).
 */
export function bindOperations(
  transport: OperationTransport,
  execution: Execution,
): OperationTransport {
  const own = headersOf(execution);
  const cancels = execution.signal;
  return keeping(transport, {
    call: <T>(operation: RemoteOperation, input: unknown, options?: OperationOptions) => {
      const refused = writeInside(execution, operation, input);
      if (refused !== undefined) return Promise.reject<T>(refused);
      return transport.call<T>(operation, input, {
        ...options,
        headers: withHeaders(own, options?.headers),
        ...((options?.signal ?? cancels) ? { signal: options?.signal ?? cancels } : {}),
      });
    },
  });
}

/**
 * A REST `Transport` a run binds to itself when it is a dependency: its requests carry the run's
 * trace, context and signal. `restTransport`, `memoryTransport` and `guardedTransport` answer
 * one; a platform's own marks itself with it.
 *
 * Context: a run binds only what says it can be bound — never an object because it has `list`,
 * `one` and `send`: an application's own object with those names is the application's.
 */
export function bindableTransport<T extends Transport>(transport: T): T {
  Object.defineProperty(transport, BIND, {
    value: (execution: Execution) => bindTransport(transport, execution),
    enumerable: false,
    configurable: true,
  });
  return transport;
}

/**
 * An `OperationTransport` a run binds to itself when it is a dependency: its `call` carries the
 * run's trace, context and signal. `restOperations`, `jsonRpcOperations`, `guardedTransport` and
 * `screensOperations` answer one; a platform's own (gRPC) marks itself with it.
 *
 *     boundedContext.addDependency("operations", bindableOperations(grpcOperations(channel)));
 *
 * Context: an object is not taken for a transport because it has a `call` — an Odoo client's is
 * `call(service, method, args)`, and binding it rewrote its arguments and hid its other methods.
 * A run binds what says it can be bound (`BIND`) and a REST `Transport`; nothing else.
 */
export function bindableOperations<T extends OperationTransport>(transport: T): T {
  Object.defineProperty(transport, BIND, {
    value: (execution: Execution) => bindOperations(transport, execution),
    enumerable: false,
    configurable: true,
  });
  return transport;
}

/** A transport of either kind, bound to `execution`: as it says it is bound (`BIND`), if it does. */
export function bound<W extends Transport | OperationTransport>(
  wire: W,
  execution: Execution,
): W {
  if (isBindable<W>(wire)) return wire[BIND](execution);
  return (
    isTransport(wire)
      ? bindTransport(wire, execution)
      : bindOperations(wire as OperationTransport, execution)
  ) as W;
}

/**
 * A client made over a transport, made again over the transport bound to each execution it is
 * used in. What `apiOf` — and so a generated `clientOf(operations)` — answers, so a Feature that
 * calls `this.client.issue.send(…)` sends that request with its own trace, context and signal.
 *
 *     bindable(operations, (operations) => ({
 *       send: (input) => operations.call(sendIssue, input),
 *     }));
 *
 * Context: it takes the function that makes the client, not the client — rebuilding through
 * `clientOf` itself would make TypeScript infer `clientOf` from its own return. A REST
 * `Transport` binds the same way, for a client written over it by hand.
 */
export function bindable<W extends Transport | OperationTransport, T extends object>(
  wire: W,
  make: (wire: W) => T,
): T {
  const client = make(wire);
  Object.defineProperty(client, BIND, {
    value: (execution: Execution) => bindable(bound(wire, execution), make),
    enumerable: false,
  });
  return client;
}
