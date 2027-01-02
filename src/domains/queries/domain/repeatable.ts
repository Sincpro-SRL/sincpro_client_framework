import { markRepeatable } from "@sincpro/client-framework/domains/common/domain/repeatable";
import type {
  OperationOptions,
  OperationTransport,
  RemoteOperation,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import {
  bindableOperations,
  markedAs,
} from "@sincpro/client-framework/domains/server/entrypoints";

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
