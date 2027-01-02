import { BIND } from "@sincpro/client-framework/domains/context/entrypoints";
import type {
  CallOptions,
  OperationOptions,
  OperationTransport,
  RemoteOperation,
  SendOptions,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import { isOperationTransport } from "@sincpro/client-framework/domains/contracts/entrypoints/internal";
import {
  markedAs,
  type Transport,
  type UploadOptions,
} from "@sincpro/client-framework/domains/server/domain/transport";
import {
  bindableTransport,
  bound,
} from "@sincpro/client-framework/domains/server/infrastructure/propagation";
import type { CircuitBreaker } from "@sincpro/client-framework/domains/server/services/circuit-breaker";
import type { Execution } from "@sincpro/client-framework/domains/use_cases/entrypoints";
import type { Criteria } from "@sincpro/criteria";

/**
 * `transport`, every call through `breaker` — an `OperationTransport` of any wire, or REST's
 * `Transport`:
 *
 *     const operations = guardedTransport(jsonRpcOperations({ endpoint }), new CircuitBreaker("forge"));
 *     projectBoundedContext.addDependency("client", clientOf(operations));
 *
 * Context: the circuit belongs where the dependency is — the transport —, not in each Feature. A
 * run binds it as it binds any transport, so the trace and the context still travel; an open
 * circuit fails at once with `CircuitOpen` (`unavailable`, with its wait), which the outcome, a
 * stored queue and a screen already read.
 */
export function guardedTransport(
  transport: OperationTransport,
  breaker: CircuitBreaker,
): OperationTransport;
export function guardedTransport(transport: Transport, breaker: CircuitBreaker): Transport;
export function guardedTransport(
  transport: Transport | OperationTransport,
  breaker: CircuitBreaker,
): Transport | OperationTransport {
  if (isOperationTransport(transport)) {
    const guardedOperations = markedAs<OperationTransport>(
      {
        call: <T>(operation: RemoteOperation, input: unknown, options?: OperationOptions) =>
          breaker.call(() => transport.call<T>(operation, input, options)),
      },
      transport,
    );
    // Bound as what it guards is — a bounded context continues the run —, under the same breaker.
    return Object.defineProperty(guardedOperations, BIND, {
      value: (execution: Execution) => guardedTransport(bound(transport, execution), breaker),
      enumerable: false,
      configurable: true,
    });
  }
  const guarded: Transport = {
    list: <T>(
      route: string,
      criteria: Criteria<T>,
      signal?: AbortSignal,
      options?: CallOptions,
    ) => breaker.call(() => transport.list<T>(route, criteria, signal, options)),
    one: <T>(route: string, signal?: AbortSignal, options?: CallOptions) =>
      breaker.call(() => transport.one<T>(route, signal, options)),
    send: <T>(
      method: Parameters<Transport["send"]>[0],
      route: string,
      body: unknown,
      signal?: AbortSignal,
      options?: SendOptions,
    ) => breaker.call(() => transport.send<T>(method, route, body, signal, options)),
  };
  const read = transport.read;
  if (read !== undefined)
    guarded.read = <T>(route: string, signal?: AbortSignal, options?: CallOptions) =>
      breaker.call(() => read.call(transport, route, signal, options) as Promise<T>);
  const download = transport.download;
  if (download !== undefined)
    guarded.download = (route: string, signal?: AbortSignal, options?: CallOptions) =>
      breaker.call(() => download.call(transport, route, signal, options));
  const upload = transport.upload;
  if (upload !== undefined)
    guarded.upload = (
      link: string,
      file: Blob,
      signal?: AbortSignal,
      options?: UploadOptions,
    ) => breaker.call(() => upload.call(transport, link, file, signal, options));
  return bindableTransport(guarded);
}
