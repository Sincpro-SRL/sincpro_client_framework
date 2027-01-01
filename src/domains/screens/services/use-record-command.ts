"use client";

import {
  type CommandAnswer,
  type CommandInput,
  type CommandOfRecord,
  type OnRecord,
  type RecordDefinition,
  type Rehearsal,
  rehearseOnRecord,
  runOnRecord,
} from "@sincpro/client-framework/domains/records/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useSent } from "@sincpro/client-framework/domains/screens/infrastructure/use-sent";
import { retryKeys } from "@sincpro/client-framework/domains/server/entrypoints";
import type { AnyRecord } from "@sincpro/criteria";
import { useState } from "react";

/**
 * One command as a button follows it: run it or rehearse it, whether it is on its way, and why
 * it was refused.
 */
export type CommandState<Answer, Body = AnyRecord> = {
  /** On the record of that key — or in hand, when it is: a use case of the application is handed
   *  the record, and one that is not in hand is read first. Without a body, an empty one: the
   *  record may be all it needs. */
  run: (on?: string | OnRecord, body?: Body) => Promise<Answer | undefined>;
  /** The dry run: what it would do, nothing touched. */
  rehearse: (on?: string | OnRecord, body?: Body) => Promise<Rehearsal | undefined>;
  busy: boolean;
  error: unknown;
  /** The last dry run's answer, until `reset`. */
  rehearsal: Rehearsal | null;
  reset: () => void;
};

const onOf = (on: string | OnRecord = ""): OnRecord =>
  typeof on === "string" ? { id: on } : on;

/**
 * One command of a record: run it, or ask first what it would do.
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
 * One at a time, one key per gesture (`useSent`). `command` may be absent — a record nobody does
 * that with —: the hook is still called, and running it is refused.
 */
export function useRecordCommand<Command extends CommandOfRecord>(
  definition: RecordDefinition<AnyRecord, unknown>,
  command: Command | undefined,
): CommandState<CommandAnswer<Command>, CommandInput<Command>> {
  const { operations, changes } = useGlobalContext();
  const { send, busy, error, clear } = useSent();
  const [rehearsal, setRehearsal] = useState<Rehearsal | null>(null);
  const own = definition as RecordDefinition;
  const given = (): CommandOfRecord => {
    if (command === undefined)
      throw new Error(`${own.name ?? own.key} has no command for this`);
    return command;
  };
  return {
    run: async (on, body) => {
      const asked = (body ?? {}) as AnyRecord;
      const place = onOf(on);
      return send({ id: place.id, body: asked }, async (idempotencyKey) =>
        runOnRecord(own, given(), place, asked, { operations, changes, idempotencyKey }),
      );
    },
    rehearse: async (on, body) => {
      setRehearsal(null);
      const asked = (body ?? {}) as AnyRecord;
      const place = onOf(on);
      const answer = await send(
        { id: place.id, body: asked },
        async (idempotencyKey) =>
          rehearseOnRecord(own, given(), place, asked, { operations, idempotencyKey }),
        // A dry run touches nothing: each one has a key of its own.
        retryKeys(),
      );
      if (answer !== undefined) setRehearsal(answer);
      return answer;
    },
    busy,
    error,
    rehearsal,
    reset: () => {
      setRehearsal(null);
      clear();
    },
  };
}
