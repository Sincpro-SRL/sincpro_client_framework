import type {
  CollectionCommands,
  CollectionDefinition,
} from "@sincpro/client-framework/domains/collections/domain/collection";
import type { Selection } from "@sincpro/client-framework/domains/collections/domain/selection";
import { keysOf } from "@sincpro/client-framework/domains/collections/services/reads";
import {
  askOperation,
  changeNamesOf,
  isOperation,
  type Operation,
  type Rehearsal,
  type UseCaseCall,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import { canRehearse } from "@sincpro/client-framework/domains/contracts/entrypoints/internal";
import type { ChangeFeed } from "@sincpro/client-framework/domains/server/entrypoints";
import {
  CommandRuns,
  readAfter,
} from "@sincpro/client-framework/domains/server/entrypoints/internal";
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

/** What a server's operation is sent of the chosen ones: their keys where it names them, read when
 *  they were not in hand. */
async function inputOf<T extends object>(
  definition: CollectionDefinition<T>,
  { targets }: Operation,
  chosen: Selection<T>,
  asked: AnyRecord,
  call: ChosenCall,
): Promise<AnyRecord> {
  const [only] = Object.keys(targets);
  const field = targets[definition.name ?? only ?? ""];
  if (field === undefined) return asked;
  return { ...asked, [field]: await keysOf(definition, chosen, call) };
}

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
  how: ChosenCall,
): Promise<Answer> {
  const { name, key } = definition;
  const { changes, identity: _identity, limit: _limit, ...call } = how;
  if (isOperation(command)) {
    const input = await inputOf(definition, command, chosen, asked, how);
    return askOperation<Answer>(command, input, call);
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

/** What a command would do to the chosen ones, in the server's words, with nothing done. Only an
 *  operation that declares it says so. */
export async function rehearseOnChosen<T extends object>(
  definition: CollectionDefinition<T>,
  command: CommandOfCollection,
  chosen: Selection<T>,
  asked: AnyRecord,
  call: ChosenCall,
): Promise<Rehearsal> {
  if (!canRehearse(command))
    throw new TypeError(
      `${isOperation(command) ? command.identity : definition.key} does not declare dry-run support`,
    );
  const input = await inputOf(definition, command, chosen, asked, call);
  return askOperation<Rehearsal>(command, { ...input, dry_run: true }, call);
}

/** The collection a command is run on: the one a session holds, as it is now. */
export type CollectionNow<T extends object> = {
  definition: CollectionDefinition<T>;
  call: ChosenCall;
};

/** What a button presses. */
export type CollectionGesture<T> = {
  /** What it is followed by (`runs`). */
  key: string;
  run: (chosen: Selection<T>, asked?: AnyRecord) => Promise<unknown>;
  rehearse: (chosen: Selection<T>, asked?: AnyRecord) => Promise<Rehearsal | undefined>;
  reset: () => void;
};

/**
 * Runs the commands of the collection a session holds, each by its name, on the ones chosen.
 *
 * Done or refused, it is read again, once: by itself when it is told that something of it changed
 * (`catchUp`), from here when nobody tells it. No React here: `useCollection` draws how each one
 * stands (`runs`).
 */
export class CollectionCommandRunner<T extends object> {
  readonly runs = new CommandRuns();

  constructor(
    private readonly now: () => CollectionNow<T>,
    private readonly readAgain: () => void,
  ) {}

  private commandOf(name: string): CommandOfCollection {
    const { commands, name: kind, key } = this.now().definition;
    const command = commands[name];
    if (command === undefined) throw new TypeError(`${kind ?? key} has no command "${name}"`);
    return command;
  }

  /** One of its commands. */
  named(name: string): CollectionGesture<T> {
    return {
      key: name,
      run: (chosen, asked = {}) =>
        this.runs.run(name, { chosen, asked }, (idempotencyKey) => {
          const { definition, call } = this.now();
          const own = { ...call, idempotencyKey };
          const command = this.commandOf(name);
          return readAfter(() => runOnChosen(definition, command, chosen, asked, own), {
            changes: call.changes,
            names: changeNamesOf(definition),
            again: (isTold) => {
              if (!isTold) this.readAgain();
            },
          });
        }),
      rehearse: (chosen, asked = {}) =>
        this.runs.rehearse(name, { chosen, asked }, (idempotencyKey) => {
          const { definition, call } = this.now();
          const own = { ...call, idempotencyKey };
          return rehearseOnChosen(definition, this.commandOf(name), chosen, asked, own);
        }),
      reset: () => this.runs.reset(name),
    };
  }
}
