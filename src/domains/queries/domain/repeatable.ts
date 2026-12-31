import type {
  OperationOptions,
  OperationTransport,
  RemoteOperation,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import {
  bindableOperations,
  markedAs,
} from "@sincpro/client-framework/domains/server/entrypoints";

/**
 * The failures of what may be asked again whatever came of it.
 *
 * Context: a request that got no answer — the network down — may have run, so its failure says
 * «read it again before repeating it» and offers no retry (client-framework's
 * `unknown_outcome`). That is right for a write and wrong for a reading, which changes nothing: a
 * record or a list opened without network stayed there, with a sentence about something nobody
 * had done and nothing to press. The error does not say what was asked; who asked does.
 */
const repeatable = new WeakSet<object>();

/** Says of a failure that asking the same again is safe: it was a reading, or a write that
 *  repeated is the same one (joining a process by its id). */
export function markRepeatable(error: unknown): void {
  if (typeof error === "object" && error !== null) repeatable.add(error);
}

/** Whether asking the same again is safe, whatever came of it (`markRepeatable`). */
export function isRepeatable(error: unknown): boolean {
  return typeof error === "object" && error !== null && repeatable.has(error);
}

/** `operations` whose readings fail as what may be asked again; a write fails as it did. */
export function withRepeatableReadings(operations: OperationTransport): OperationTransport {
  const own: OperationTransport = {
    async call<T>(operation: RemoteOperation, input: unknown, options?: OperationOptions) {
      try {
        return await operations.call<T>(operation, input, options);
      } catch (error) {
        if (operation.query) markRepeatable(error);
        throw error;
      }
    },
  };
  return bindableOperations(markedAs(own, operations));
}
