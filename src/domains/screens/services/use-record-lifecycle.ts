"use client";

import type { Rehearsal } from "@sincpro/client-framework/domains/entities/entrypoints";
import { clientCopy, nameHeldBy } from "@sincpro/client-framework/domains/fields/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import {
  type CommandState,
  useOperationCommand,
} from "@sincpro/client-framework/domains/screens/services/use-command";
import type { RecordReading } from "@sincpro/client-framework/domains/screens/services/use-record";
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

/** What the record's entity lets be done to the record itself, each only when declared. */
export type RecordLifecycleActions = {
  /** sincpro_framework's `Delete`: gone, its fact kept in the history. Rehearsed first. */
  delete?: LifecycleAction;
  /** `Archive`: into the trash — out of every reading, nothing lost. On a record not archived. */
  archive?: LifecycleAction;
  /** `Restore`: out of the trash. On an archived record (`archived_at` set). */
  restore?: LifecycleAction;
};

/**
 * The record's own lifecycle, as actions of ONE stored record: what its entity declares of
 * sincpro_framework's `Delete` (`entity.delete`) and its trash (`entity.archive`,
 * `entity.restore`, client-framework 2.0) — `archive` on a record outside the trash, `restore` on
 * one in it (`archived_at` set).
 *
 *     const lifecycle = useRecordLifecycle(member);
 *     lifecycle.delete?.rehearse()   // «Se eliminará Ana Pérez»: nothing touched
 *     lifecycle.delete?.run()        // null: gone
 *
 * Context: an application wrote a Command and a Feature per aggregate to delete one, and a
 * confirm of its own. The backend publishes the generic `Delete` (3.37): a `DryRunnable` whose
 * dry run answers what would go, refused when the record moved past the version read
 * (`origin_version`), answering nothing. So each action sends the version this screen read and
 * a deletion rehearses with the same body: the confirmation is the server's word on THIS version.
 * Putting a record in the trash, or taking it out, can be undone: it runs on the click. A new
 * record, or one not read yet, has none. Over REST a `DELETE`'s fields travel in its query string
 * (client-framework 1.12): sent in a body, a dry run would run the real delete.
 *
 * Whoever cannot say what a deletion would do — a repository of one's own, a server with no dry run — is
 * not asked: the person is told which record goes, and nothing is sent until they confirm.
 */
export function useRecordLifecycle<T extends AnyRecord>(
  record: RecordReading<T>,
): RecordLifecycleActions {
  const { operations } = useGlobalContext();
  const { entity } = record;
  const { delete: remove, archive, restore } = entity.operations;
  const deletion = useOperationCommand<null>(entity, remove);
  const [told, tell] = useState<Rehearsal | null>(null);
  const archival = useOperationCommand<null>(entity, archive);
  const restoral = useOperationCommand<null>(entity, restore);
  const stored = !record.isNew && record.status === "ready";
  if (!stored) return {};
  const held = record.record;
  const checked = entity.access(operations).seen(held);
  const archived = held["archived_at"] !== null && held["archived_at"] !== undefined;
  const action = (command: CommandState<null>, rehearsed: boolean): LifecycleAction => ({
    run: () => command.run(record.id, checked),
    ...(rehearsed ? { rehearse: () => command.rehearse(record.id, checked) } : {}),
    busy: command.busy,
    error: command.error,
    rehearsal: command.rehearsal,
    reset: command.reset,
  });
  const deleting: LifecycleAction =
    remove?.dryRunnable === true
      ? action(deletion, true)
      : {
          ...action(deletion, false),
          rehearse: async () => {
            const name = nameHeldBy(record.meta, held, record.locale);
            const words = { text: clientCopy().record.deletes(name), data: {} };
            tell(words);
            return words;
          },
          rehearsal: told,
          reset: () => {
            tell(null);
            deletion.reset();
          },
        };
  return {
    ...(remove === undefined ? {} : { delete: deleting }),
    ...(archive === undefined || archived ? {} : { archive: action(archival, false) }),
    ...(restore === undefined || !archived ? {} : { restore: action(restoral, false) }),
  };
}
