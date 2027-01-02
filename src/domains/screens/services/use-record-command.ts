"use client";

import type { Rehearsal } from "@sincpro/client-framework/domains/contracts/entrypoints";
import {
  type CommandAnswer,
  type CommandInput,
  type CommandOfRecord,
  type OnRecord,
  type RecordDefinition,
  rehearseOnRecord,
  runOnRecord,
} from "@sincpro/client-framework/domains/records/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useProgressOf } from "@sincpro/client-framework/domains/screens/infrastructure/use-command-runs";
import {
  type CommandProgress,
  CommandRuns,
} from "@sincpro/client-framework/domains/server/entrypoints/internal";
import type { AnyRecord } from "@sincpro/criteria";
import { useState } from "react";

/** The record it is run on, by its key or in hand, and what it is asked with: left out when nothing
 *  of it has to be said. */
type AskingOn<Input> =
  Partial<Input> extends Input
    ? [on?: string | OnRecord, asked?: Input]
    : [on: string | OnRecord, asked: Input];

/** One command as a button follows it: run it or rehearse it on whichever record it is told. */
export type CommandState<Answer, Input = AnyRecord> = CommandProgress<Answer> & {
  /** On the record of that key — or in hand, when it is: a use case of the application is handed
   *  the record, and one that is not in hand is read first. */
  run(this: void, ...asking: AskingOn<Input>): Promise<Answer | undefined>;
  /** The dry run: what it would do, nothing touched. */
  rehearse(this: void, ...asking: AskingOn<Input>): Promise<Rehearsal | undefined>;
  reset: () => void;
};

const onOf = (on: string | OnRecord = ""): OnRecord =>
  typeof on === "string" ? { id: on } : on;

/** It follows one: it needs no other name. */
const THE_COMMAND = "command";

/**
 * One command, of records that are not on screen one by one — the rows of a list, one known by its
 * key —. On the record on screen it is `record.commands.settle`, with nothing to say of which.
 *
 *     const settle = useRecordCommand(due, due.commands.settle);
 *     await settle.run("c-7", { method: "cash" });
 *
 * What it takes and what it answers are the command's: `run(id, { mehtod })` does not compile.
 *
 * Context: sincpro_framework runs a Command dry when it carries `dry_run: true` (a
 * `DryRunnable`): the handler's `preview` answers what it WOULD do — «provider odoo deletes
 * env-42; its record and history stay» — and nothing is touched. That is the confirmation a
 * destructive action deserves: not «are you sure?», but what is about to happen.
 *
 * One at a time, one key per gesture (`CommandRuns`). `command` may be absent — a record nobody does
 * that with —: the hook is still called, and running it is refused.
 */
export function useRecordCommand<Command extends CommandOfRecord>(
  definition: RecordDefinition<object, unknown>,
  command: Command | undefined,
): CommandState<CommandAnswer<Command>, CommandInput<Command>> {
  const { operations, changes } = useGlobalContext();
  const [runs] = useState(() => new CommandRuns());
  const progressOf = useProgressOf(runs);
  const own = definition as RecordDefinition;
  const given = (): CommandOfRecord => {
    if (command === undefined)
      throw new Error(`${own.name ?? own.key} has no command for this`);
    return command;
  };
  const about = (on: OnRecord, asked: AnyRecord) => ({ id: on.id, asked });
  return {
    ...progressOf(THE_COMMAND),
    run: (on?: string | OnRecord, asked: AnyRecord = {}) => {
      const place = onOf(on);
      return runs.run(THE_COMMAND, about(place, asked), (idempotencyKey) =>
        runOnRecord<CommandAnswer<Command>>(own, given(), place, asked, {
          operations,
          changes,
          idempotencyKey,
        }),
      );
    },
    rehearse: (on?: string | OnRecord, asked: AnyRecord = {}) => {
      const place = onOf(on);
      return runs.rehearse(THE_COMMAND, about(place, asked), (idempotencyKey) =>
        rehearseOnRecord(own, given(), place, asked, { operations, idempotencyKey }),
      );
    },
    reset: () => runs.reset(THE_COMMAND),
  };
}
