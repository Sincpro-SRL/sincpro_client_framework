import type {
  CollectionCommands,
  CollectionDefinition,
} from "@sincpro/client-framework/domains/collections/domain/collection";
import type { Selection } from "@sincpro/client-framework/domains/collections/domain/selection";
import { keysOf } from "@sincpro/client-framework/domains/collections/services/reads";
import {
  askOperation,
  isOperation,
  type UseCaseCall,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import type { ChangeFeed } from "@sincpro/client-framework/domains/server/entrypoints";
import type { AnyRecord } from "@sincpro/criteria";

/** One of a collection's commands, or any use case that takes the chosen ones. */
export type CommandOfCollection = CollectionCommands[string];

/** How a command of many is run: what its keys are of, and how many it takes at most. */
export type ChosenCall = UseCaseCall & {
  readonly changes?: ChangeFeed | undefined;
  /** The field the keys are of: the structure's `get_id`, else its `identity`. */
  readonly identity: string;
  /** The most it takes at once. */
  readonly limit: number;
};

/**
 * Runs a command on the chosen ones, all at once.
 *
 * A use case of the application is handed the selection as it is — the keys ticked, or the question
 * «all that match», never read here —; a server's operation, the keys where it names them
 * (`targets`), read when they were not in hand.
 */
export async function runOnChosen<Answer, T extends object>(
  definition: CollectionDefinition<T>,
  command: CommandOfCollection,
  chosen: Selection<T>,
  asked: AnyRecord,
  { changes, identity, limit, ...call }: ChosenCall,
): Promise<Answer> {
  const { name, key } = definition;
  if (isOperation(command)) {
    const [only] = Object.keys(command.targets);
    const field = command.targets[name ?? only ?? ""];
    const keys =
      field === undefined
        ? {}
        : { [field]: await keysOf(definition, chosen, { ...call, identity, limit }) };
    return askOperation<Answer>(command, { ...asked, ...keys }, call);
  }
  try {
    return (await command(chosen as never, asked as never, call)) as Answer;
  } finally {
    // Failed too, it may have been done.
    if (name !== undefined) {
      const keys = chosen.by === "keys" ? { [name]: chosen.keys } : {};
      changes?.announce({ operation: key, entities: [name], keys });
    }
  }
}
