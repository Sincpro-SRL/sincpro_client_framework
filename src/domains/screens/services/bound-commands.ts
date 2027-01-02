"use client";

import type {
  CollectionCommands,
  CollectionDefinition,
  CollectionSession,
  Selection,
} from "@sincpro/client-framework/domains/collections/entrypoints";
import type { Rehearsal } from "@sincpro/client-framework/domains/contracts/entrypoints";
import type {
  CommandAnswer,
  CommandInput,
  RecordCommands,
  RecordDefinition,
  RecordGesture,
  RecordMove,
  RecordSession,
} from "@sincpro/client-framework/domains/records/entrypoints";
import { useProgressOf } from "@sincpro/client-framework/domains/screens/infrastructure/use-command-runs";
import type { CommandProgress } from "@sincpro/client-framework/domains/server/entrypoints/internal";
import type { AnyRecord } from "@sincpro/criteria";

/** What a command is asked with, beside what it is run on: left out when nothing of it has to be
 *  said. */
export type Asking<Input> = Partial<Input> extends Input ? [asked?: Input] : [asked: Input];

/**
 * One command of the record on screen, as `record.commands` holds it: run it on that record, or ask
 * first what it would do; whether it is on its way, and why it was refused. What a button is handed.
 *
 * Context: `run` and `rehearse` are written as methods for a button that takes any command to be
 * handed this one. Neither reads `this`.
 */
export type BoundCommand<Answer = unknown, Input = object> = CommandProgress<Answer> & {
  /** What it answered; `undefined` when it was refused, and why is in `error`. */
  run(this: void, ...asking: Asking<Input>): Promise<Answer | undefined>;
  /** The dry run: what it would do, in the words of whoever would do it, and nothing is touched. */
  rehearse(this: void, ...asking: Asking<Input>): Promise<Rehearsal | undefined>;
  reset: () => void;
  /** Whose it is, and the record it is run on: what a form of what it asks is drawn from. */
  definition: RecordDefinition<object, unknown>;
  record: object | null;
};

/** The commands of the record on screen, each by its name. */
export type BoundCommands<Commands = RecordCommands> = {
  readonly [Name in keyof Commands]: BoundCommand<
    CommandAnswer<Commands[Name]>,
    CommandInput<Commands[Name]>
  >;
};

/** What takes the record on screen away or brings it back: each, while it can be done. */
export type RecordMoves = {
  /** Gone for good. Its `rehearse` says what goes: in the words of whoever deletes it, else its
   *  name. */
  remove?: BoundCommand<null, never> | undefined;
  /** Into the trash — out of every reading, nothing lost —: of one that is not in it. */
  archive?: BoundCommand<null, never> | undefined;
  /** Out of the trash: of one that is in it (`archived_at` set). */
  restore?: BoundCommand<null, never> | undefined;
};

const MOVES: readonly RecordMove[] = ["remove", "archive", "restore"];

/** What may be done with the record of a session, and how each one stands. */
export function useRecordCommands(
  { commands: runner }: Pick<RecordSession<AnyRecord>, "commands">,
  definition: RecordDefinition,
  /** As it was read last, when it is stored and in hand. */
  record: AnyRecord | null,
): { commands: BoundCommands; moves: RecordMoves } {
  const progressOf = useProgressOf(runner.runs);
  const bound = ({ key, ...gesture }: RecordGesture) => ({
    ...gesture,
    ...progressOf(key),
    definition,
    record,
  });
  const names = Object.keys(definition.commands);
  const isArchived = (record?.["archived_at"] ?? null) !== null;
  const canBe = (move: RecordMove) =>
    record !== null &&
    definition[move] !== undefined &&
    (move === "remove" || (move === "restore") === isArchived);
  return {
    commands: Object.fromEntries(names.map((name) => [name, bound(runner.named(name))])),
    moves: Object.fromEntries(
      MOVES.filter(canBe).map((move) => [move, bound(runner.move(move))]),
    ),
  };
}

/** One command of a collection, as `collection.commands` holds it: run it on the ones chosen, or ask
 *  first what it would do to them; whether it is on its way, and why it was refused. */
export type CollectionCommandState<
  Answer = unknown,
  Input = object,
  T extends object = AnyRecord,
> = CommandProgress<Answer> & {
  /** What it answered; `undefined` when it was refused, and why is in `error`. */
  run(
    this: void,
    chosen: Selection<T>,
    ...asking: Asking<Input>
  ): Promise<Answer | undefined>;
  /** The dry run: what it would do, nothing touched. */
  rehearse(
    this: void,
    chosen: Selection<T>,
    ...asking: Asking<Input>
  ): Promise<Rehearsal | undefined>;
  reset: () => void;
  /** Whose it is: what a form of what it asks is drawn from. */
  definition: CollectionDefinition<T, unknown>;
};

/** The commands of the collection on screen, each by its name. */
export type CollectionCommandStates<Commands, T extends object> = {
  readonly [Name in keyof Commands]: CollectionCommandState<
    CommandAnswer<Commands[Name]>,
    CommandInput<Commands[Name]>,
    T
  >;
};

/** What may be done with the ones chosen of the collection of a session, and how each one stands. */
export function useCollectionCommands(
  { commands: runner }: Pick<CollectionSession<AnyRecord>, "commands">,
  definition: CollectionDefinition<AnyRecord>,
): CollectionCommandStates<CollectionCommands, AnyRecord> {
  const progressOf = useProgressOf(runner.runs);
  return Object.fromEntries(
    Object.keys(definition.commands).map((name) => {
      const { key, ...gesture } = runner.named(name);
      return [name, { ...gesture, ...progressOf(key), definition }];
    }),
  );
}
