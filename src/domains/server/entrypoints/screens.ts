import {
  type OperationOptions,
  type OperationTransport,
  type RemoteOperation,
  SCREENS,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import { writes } from "@sincpro/client-framework/domains/contracts/entrypoints/internal";
import { bindableOperations } from "@sincpro/client-framework/domains/server/infrastructure/propagation";
import {
  BoundedContext,
  Command,
  Feature,
} from "@sincpro/client-framework/domains/use_cases/entrypoints";
import { ONLY_READS } from "@sincpro/client-framework/domains/use_cases/entrypoints/internal";

/** One operation a screen calls — a search, a record, an edit, a Command —, as it is. */
class CallOperation extends Command<unknown> {
  constructor(
    readonly operation: RemoteOperation,
    readonly input: unknown,
    readonly options: Omit<OperationOptions, "signal">,
  ) {
    super();
  }

  /** Its run only reads when its operation does, asked with this. */
  get [ONLY_READS](): boolean {
    return !writes(this.operation, this.input);
  }
}

class OperationCalled extends Feature<CallOperation, unknown> {
  declare readonly transport: OperationTransport;
  execute(dto: CallOperation): Promise<unknown> {
    this.span.set({ "sincpro.operation": dto.operation.identity });
    return this.transport.call(dto.operation, dto.input, dto.options);
  }
}

/**
 * The operations a screen calls, each a use case of `screens`: traced and reported as any other
 * — its span says which operation (`sincpro.operation`) —, its request carrying the run's trace,
 * context and signal, over whatever wire `transport` speaks.
 *
 *     const operations = screensOperations(restOperations(restTransport({ base: "/v1" })), "web");
 *     await readPage(operations, issues, criteria);
 *
 * Context: one pipeline for screens and Features — what a screen reads and writes are the same
 * operations a use case calls through its generated client, so one Feature runs them all, never
 * one per route or per verb. A use case's client is not made over this: injected into a Feature,
 * it continues that run instead. Given a screens transport again — or one a wrapper marked
 * (`markedAs`) —, it answers it as it is: one use case per call, however many wrappers.
 */
export function screensOperations(
  transport: OperationTransport,
  name = "screens",
): OperationTransport {
  if (transport[SCREENS] === true) return transport;
  const screens = new BoundedContext<{ transport: OperationTransport }>(name);
  screens.addDependency("transport", transport);
  screens.feature(CallOperation, OperationCalled);
  const through: OperationTransport = {
    call: <T>(operation: RemoteOperation, input: unknown, options: OperationOptions = {}) => {
      const { signal, ...rest } = options;
      return screens.execute(
        new CallOperation(operation, input, rest),
        signal === undefined ? {} : { signal },
      ) as Promise<T>;
    },
    [SCREENS]: true,
  };
  return bindableOperations(through);
}
