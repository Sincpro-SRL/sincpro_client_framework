"use client";

import {
  type CollectionDefinition,
  type CommandOfCollection,
  runOnChosen,
  type Selection,
} from "@sincpro/client-framework/domains/collections/entrypoints";
import { rootKeyOf } from "@sincpro/client-framework/domains/collections/entrypoints/internal";
import {
  keyFieldOf,
  knownModelOf,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import type {
  CommandAnswer,
  CommandInput,
} from "@sincpro/client-framework/domains/records/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useSent } from "@sincpro/client-framework/domains/screens/infrastructure/use-sent";
import { BATCH_LIMIT } from "@sincpro/client-framework/domains/screens/services/use-batch";
import type { AnyRecord } from "@sincpro/criteria";

/** A command of many, as a button follows it. */
export type CollectionCommandState<Answer, Body, T extends object> = {
  run: (chosen: Selection<T>, body?: Body) => Promise<Answer | undefined>;
  busy: boolean;
  error: unknown;
  reset: () => void;
};

/**
 * One command of a collection, on the chosen ones at once: «Recordar» to the twelve ticked, or to all
 * that match, as ONE use case.
 *
 *     const remind = useCollectionCommand(dues, dues.commands.remind);
 *     await remind.run(chosen.selection, { text: "…" });
 *
 * Context: it is not a command of a record run many times (`useBatchCommand`), which has one
 * outcome per record: whoever answers takes them together, and it is done or it is not.
 */
export function useCollectionCommand<T extends object, Command extends CommandOfCollection>(
  collection: CollectionDefinition<T, unknown>,
  command: Command,
  { limit = BATCH_LIMIT }: { limit?: number } = {},
): CollectionCommandState<CommandAnswer<Command>, CommandInput<Command>, T> {
  const { operations, changes, metas } = useGlobalContext();
  const { send, busy, error, clear } = useSent();
  const own = collection as CollectionDefinition<T>;
  return {
    run: async (chosen, body) => {
      const asked = (body ?? {}) as AnyRecord;
      const meta = knownModelOf(metas, { key: rootKeyOf(own), meta: own.meta });
      const identity = keyFieldOf(meta ?? own);
      return send({ chosen, asked }, (idempotencyKey) =>
        runOnChosen<CommandAnswer<Command>, T>(own, command, chosen, asked, {
          operations,
          changes,
          meta,
          identity,
          limit,
          idempotencyKey,
        }),
      );
    },
    busy,
    error,
    reset: clear,
  };
}
