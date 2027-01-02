import { BIND } from "@sincpro/client-framework/domains/context/entrypoints";
import {
  type OperationOptions,
  type OperationTransport,
  type RemoteOperation,
  SCREENS,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import type { CommandBus } from "@sincpro/client-framework/domains/use_cases/domain/bus";
import { commandOf } from "@sincpro/client-framework/domains/use_cases/domain/dto";
import type { Execution } from "@sincpro/client-framework/domains/use_cases/domain/execution";

/** What answers operations: a bounded context, whatever it depends on. */
export type AnsweringContext = CommandBus & {
  readonly name: string;
  commandTypeOf(identity: string): unknown;
  [BIND](execution: Execution): AnsweringContext;
};

/** What a call says when no bounded context, or more than one, has a service for its operation. */
function unclear(identity: string, answering: readonly string[], given: readonly string[]) {
  return new Error(
    answering.length === 0
      ? `No bounded context answers ${identity} (${given.join(", ")}): register its service, or let the server answer it — extend(AnsweredByServer.of(operations))`
      : `${identity} is answered by ${answering.join(" and ")}: give each its own boundedContextOperations`,
  );
}

/**
 * Bounded contexts as the operations of a server: each call is one of their use cases — the one
 * the application wrote for it, or the one the server answers (`AnsweredByServer`) —, so whatever
 * speaks operations goes through the service layer: a generated client, an entity's list and
 * its form, an interaction.
 *
 *     export const paymentsClient = clientOf(boundedContextOperations(paymentsBoundedContext));
 *     await paymentsClient.due.charge({ due_id: "c-7" });   // the use case payments/ChargeDue
 *
 * 1. The bounded context with a service for the operation, among those given. None, or more than
 *    one, is an error that says which: a call never goes around the service layer, nor to a
 *    server nobody chose.
 * 2. Its Command executed there with the call's signal, idempotency key and headers.
 * Final: the use case's answer.
 *
 * Context: a screen and a use case ask for the same operations, but the screen's went to the
 * server by themselves (`screensOperations`): the rule an application wrote for a write — an
 * interceptor, a Feature — was not there when a built-in form saved. Over this, both are the
 * same use case, traced once and written once. Injected in a run it continues it, as an injected
 * bounded context does: its span, its flow, its signal.
 */
export function boundedContextOperations(
  ...boundedContexts: readonly AnsweringContext[]
): OperationTransport {
  if (boundedContexts.length === 0)
    throw new TypeError("boundedContextOperations needs one bounded context at least");
  const through: OperationTransport = {
    name: boundedContexts.map((one) => one.name).join("+"),
    call: async <T>(
      operation: RemoteOperation,
      input: unknown,
      options: OperationOptions = {},
    ) => {
      const answering = boundedContexts.filter(
        (one) => one.commandTypeOf(operation.identity) !== undefined,
      );
      const [boundedContext, another] = answering;
      if (boundedContext === undefined || another !== undefined)
        throw unclear(
          operation.identity,
          answering.map((one) => one.name),
          boundedContexts.map((one) => one.name),
        );
      return (await boundedContext.execute(commandOf(operation, input ?? {}), options)) as T;
    },
    // Each call is already a use case: `screensOperations` leaves it as it is.
    [SCREENS]: true,
  };
  Object.defineProperty(through, BIND, {
    value: (execution: Execution) =>
      boundedContextOperations(...boundedContexts.map((one) => one[BIND](execution))),
    enumerable: false,
    configurable: true,
  });
  return through;
}
