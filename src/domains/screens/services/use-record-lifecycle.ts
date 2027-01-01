"use client";

import { isOperation } from "@sincpro/client-framework/domains/contracts/entrypoints";
import { clientCopy, nameHeldBy } from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  moveRecord,
  type RecordDefinition,
  type RecordMove,
  type Rehearsal,
  rehearseMove,
} from "@sincpro/client-framework/domains/records/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useSent } from "@sincpro/client-framework/domains/screens/infrastructure/use-sent";
import type { RecordReading } from "@sincpro/client-framework/domains/screens/services/use-record";
import { retryKeys } from "@sincpro/client-framework/domains/server/entrypoints";
import type { AnyRecord } from "@sincpro/criteria";
import { useState } from "react";

/** An action on the record itself — what `RecordLifecycle` draws with `ActionButton`'s gesture:
 *  one that destroys can `rehearse` first; one that can be undone runs on the click. It answers
 *  `null` when done, `undefined` when refused. */
export type LifecycleAction = {
  run: () => Promise<null | undefined>;
  rehearse?: () => Promise<Rehearsal | undefined>;
  busy: boolean;
  error: unknown;
  rehearsal: Rehearsal | null;
  reset: () => void;
};

/** What may be done to the record itself, each only when somebody does it. */
export type RecordLifecycleActions = {
  /** Gone (`remove`): sincpro_framework's `Delete` keeps its fact in the history. Said first what
   *  goes. */
  remove?: LifecycleAction;
  /** Into the trash — out of every reading, nothing lost. On a record not archived. */
  archive?: LifecycleAction;
  /** Out of the trash. On an archived record (`archived_at` set). */
  restore?: LifecycleAction;
};

/** Moving one record, as a button follows it. */
function useMove(record: RecordReading<AnyRecord>, move: RecordMove): LifecycleAction {
  const { operations, changes } = useGlobalContext();
  const { send, busy, error, clear } = useSent();
  const [rehearsal, setRehearsal] = useState<Rehearsal | null>(null);
  const definition = record.definition as RecordDefinition;
  const on = { id: record.id, record: record.record ?? undefined };
  const about = { id: record.id, body: { version: on.record?.["version"] } };
  const answering = definition[move];
  const saysItself = isOperation(answering) && answering.dryRunnable === true;
  return {
    run: () =>
      send(about, async (idempotencyKey) => {
        await moveRecord(definition, move, on, { operations, changes, idempotencyKey });
        return null;
      }),
    rehearse: async () => {
      setRehearsal(null);
      const name = nameHeldBy(record.meta, on.record ?? {}, record.locale);
      const answer = saysItself
        ? await send(
            about,
            (idempotencyKey) =>
              rehearseMove(definition, move, on, { operations, idempotencyKey }),
            retryKeys(),
          )
        : { text: clientCopy().record.deletes(name), data: {} };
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

/**
 * The record's own lifecycle, as actions of ONE stored record: what its definition says somebody
 * does of `remove`, and of its trash — `archive` on a record outside it, `restore` on one in it
 * (`archived_at` set).
 *
 *     const lifecycle = useRecordLifecycle(member);
 *     lifecycle.remove?.rehearse()   // «Se eliminará Ana Pérez»: nothing touched
 *     lifecycle.remove?.run()        // null: gone
 *
 * Context: an application wrote a Command and a Feature per aggregate to delete one, and a
 * confirm of its own. sincpro_framework publishes the generic `Delete` (3.37): a `DryRunnable` whose
 * dry run answers what would go, refused when the record moved past the version read
 * (`origin_version`), answering nothing. So each action sends the version this screen read and
 * a deletion rehearses with the same body: the confirmation is the server's word on THIS version.
 * Putting a record in the trash, or taking it out, can be undone: it runs on the click. A new
 * record, or one not read yet, has none. Over REST a `DELETE`'s fields travel in its query string:
 * sent in a body, a dry run would run the real delete.
 *
 * Whoever cannot say what a deletion would do — a use case of the application, a server with no dry
 * run — is not asked: the person is told which record goes, and nothing is sent until they confirm.
 */
export function useRecordLifecycle<T extends object>(
  reading: RecordReading<T>,
): RecordLifecycleActions {
  const record = reading as RecordReading<AnyRecord>;
  const removal = useMove(record, "remove");
  const { rehearse: _archives, ...archival } = useMove(record, "archive");
  const { rehearse: _restores, ...restoral } = useMove(record, "restore");
  if (record.isNew || record.status !== "ready") return {};
  const { remove, archive, restore } = record.definition;
  const isArchived = (record.record["archived_at"] ?? null) !== null;
  return {
    ...(remove === undefined ? {} : { remove: removal }),
    ...(archive === undefined || isArchived ? {} : { archive: archival }),
    ...(restore === undefined || !isArchived ? {} : { restore: restoral }),
  };
}
