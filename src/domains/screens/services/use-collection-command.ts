"use client";

import {
  type ChosenCall,
  type CollectionDefinition,
  type CommandOfCollection,
  rehearseOnChosen,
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
import { useProgressOf } from "@sincpro/client-framework/domains/screens/infrastructure/use-command-runs";
import type { CollectionCommandState } from "@sincpro/client-framework/domains/screens/services/bound-commands";
import { BATCH_LIMIT } from "@sincpro/client-framework/domains/screens/services/use-batch";
import { CommandRuns } from "@sincpro/client-framework/domains/server/entrypoints/internal";
import type { AnyRecord } from "@sincpro/criteria";
import { useState } from "react";

/** How many it takes at once at most, and the record its list lives under, when it lives under one. */
export type CollectionCommandOptions = {
  limit?: number | undefined;
  params?: Readonly<Record<string, string>> | undefined;
};

/** It follows one: it needs no other name. */
const THE_COMMAND = "command";

/**
 * One command of a collection, on the ones chosen at once — «Remind» the twelve ticked, or all that
 * match —, as ONE use case. Of the collection on screen it is `collection.commands.remind`; this is
 * for the chosen ones of one that is not.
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
  { limit = BATCH_LIMIT, params }: CollectionCommandOptions = {},
): CollectionCommandState<CommandAnswer<Command>, CommandInput<Command>, T> {
  const { operations, changes, metas } = useGlobalContext();
  const [runs] = useState(() => new CommandRuns());
  const progressOf = useProgressOf(runs);
  const own = collection as CollectionDefinition<T>;
  const callWith = (idempotencyKey: string): ChosenCall => {
    const meta = knownModelOf(metas, { key: rootKeyOf(own), meta: own.meta });
    const identity = keyFieldOf(meta ?? own);
    return { operations, changes, params, meta, identity, limit, idempotencyKey };
  };
  return {
    ...progressOf(THE_COMMAND),
    definition: collection,
    run: (chosen: Selection<T>, asked: AnyRecord = {}) =>
      runs.run(THE_COMMAND, { chosen, asked }, (key) =>
        runOnChosen<CommandAnswer<Command>, T>(own, command, chosen, asked, callWith(key)),
      ),
    rehearse: (chosen: Selection<T>, asked: AnyRecord = {}) =>
      runs.rehearse(THE_COMMAND, { chosen, asked }, (key) =>
        rehearseOnChosen(own, command, chosen, asked, callWith(key)),
      ),
    reset: () => runs.reset(THE_COMMAND),
  };
}
