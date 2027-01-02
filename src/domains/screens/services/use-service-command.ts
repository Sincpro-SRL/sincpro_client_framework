"use client";

import type {
  QueryBoundedContext,
  ResponseOf,
} from "@sincpro/client-framework/domains/queries/entrypoints";
import { asGesture } from "@sincpro/client-framework/domains/queries/entrypoints";
import { isMethod } from "@sincpro/client-framework/domains/queries/entrypoints/internal";
import { useRunning } from "@sincpro/client-framework/domains/screens/infrastructure/use-running";
import { type Call, retryKeys } from "@sincpro/client-framework/domains/server/entrypoints";
import type { Command } from "@sincpro/client-framework/domains/use_cases/entrypoints";
import { useCallback, useState } from "react";

/**
 * What a screen keeps of a Command, or an operation, run on a gesture.
 *
 * `run` answers what the use case answered, or `undefined` when it failed — the failure is in
 * `error`, for the screen to say (`explain`, `Refused`); it never throws at the screen. So a use
 * case that returns nothing returns `null`, never `undefined`: a `DELETE` the server answers
 * with 204 resolves `null` through the transport, and a Feature hands that on instead of typing
 * itself `void` — or «done» and «failed» look the same to the screen
 * (Sincpro-SRL/sincpro_client_framework#51).
 */
export type ServiceCommand<CommandType, Answer> = {
  /** With the Command, or with the operation's input — left out when nothing of it is required. */
  run: (
    ...given: undefined extends CommandType ? [command?: CommandType] : [command: CommandType]
  ) => Promise<Answer | undefined>;
  /** One is on its way. */
  isRunning: boolean;
  /** What the last one answered: it stays while another is on its way, until that one ends or
   *  `reset`. */
  answer: Answer | undefined;
  /** Why the last one failed; `null` when it did not. */
  error: unknown;
  reset: () => void;
};

/**
 * An operation or a Command of the application, run on a gesture — a press, a submit —,
 * never on mount. An operation is its method on the client, given its input; what the
 * application wrote itself is its bounded context and its Command.
 *
 *     const charge = useServiceCommand(paymentsClient.due.charge);
 *     <Button disabled={charge.isRunning} onPress={() => charge.run({ due_id, amount })}>Cobrar</Button>
 *     {charge.error ? <Refused error={charge.error} /> : null}
 *
 *     const order = useServiceCommand(shopBoundedContext, CommandOrder);
 *     order.run(new CommandOrder(id, quantity));
 *
 * Context: all of an application's logic lives in its services (client-framework's `Feature` and
 * `ApplicationService`, reached through their bounded context), traced and reported there; what a
 * screen adds is the state of running one — on its way, the answer, the failure. The class says
 * which Command this is, so the answer is typed by it and running another is refused; the
 * values are the ones of the moment it is run. What it changed every screen hears by itself
 * (the operations announce their writes): reading again is never this hook's.
 *
 * A gesture has one idempotency key, the same until its use case answers or what it is asked
 * changes: a payment of three dues that failed in the second one is pressed again, and the first
 * is not paid twice — each step asks with the key it had (`this.execution.idempotencyKey`).
 *
 * The last one wins: an answer that arrives after a newer one started is dropped, so a slow
 * first click never overwrites the second. None is aborted — the server may have done it — but
 * its answer does not land on a screen that left.
 */
export function useServiceCommand<Input, Answer>(
  method: Call<Input, Answer>,
): ServiceCommand<Input, Answer>;
export function useServiceCommand<CommandType extends Command<unknown>>(
  boundedContext: QueryBoundedContext,
  command: abstract new (...given: never[]) => CommandType,
): ServiceCommand<CommandType, ResponseOf<CommandType>>;
export function useServiceCommand(
  asked: Call<unknown, unknown> | QueryBoundedContext,
  command?: abstract new (...given: never[]) => Command<unknown>,
): ServiceCommand<unknown, unknown> {
  const [keys] = useState(() => retryKeys());
  const {
    run: runWith,
    isRunning,
    answer,
    error,
    reset,
  } = useRunning(async (given: unknown): Promise<unknown> => {
    if (!isMethod(asked) && (command === undefined || !(given instanceof command)))
      throw new TypeError(
        `This screen runs ${command?.name ?? "a Command it was not told of"}; it was handed another`,
      );
    return asGesture(keys, given, (gesture) =>
      isMethod(asked)
        ? asked(given, gesture)
        : asked.execute(given as Command<unknown>, gesture),
    );
  });
  // Only what it is asked with: a button hands over more than that.
  const run = useCallback((given?: unknown) => runWith(given), [runWith]);
  return { run, isRunning, answer, error, reset };
}
