"use client";

import type { CollectionDefinition } from "@sincpro/client-framework/domains/collections/entrypoints";
import {
  clientCopy,
  type FieldValues,
  knownModelOf,
  placeLabelsOf,
  valueAt,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import { recordWith } from "@sincpro/client-framework/domains/fields/entrypoints/internal";
import {
  changesOf,
  editedOf,
  NotChangeable,
  readRecord,
  type RecordDefinition,
  saveRecord,
} from "@sincpro/client-framework/domains/records/entrypoints";
import { notChangeableOf } from "@sincpro/client-framework/domains/records/entrypoints/internal";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import {
  type BatchCommandOptions,
  type BatchState,
  useBatch,
} from "@sincpro/client-framework/domains/screens/services/use-batch";
import type { AnyRecord } from "@sincpro/criteria";
import { useCallback } from "react";

/**
 * The same fields written on every record of a selection — a new due date for the twelve ticked,
 * another salesperson for all a filter shows —, one outcome per record. A part of an embedded value
 * goes by its name, over what each record holds in the rest of it.
 *
 *     const change = useBatchEdit(invoices, invoice);
 *     change.run(chosen.selection, { due_date: "2026-12-31" });
 *     change.run(chosen.selection, { "address.city": "La Paz" });
 *     <BatchProgress batch={change} />
 *
 * Context: there is no second way to write a record. Each one is read (`get`) and stored (`save`)
 * by whoever its definition says, as its own form does: with the version just read, so nobody's save is
 * overwritten, and with its model's hints, so a paid invoice is a named failure and not a 422.
 * A record the person keeps a draft of is not touched — the server stores a draft with the edit
 * put over it, fields nobody is looking at —, and one that already holds the values is done
 * without a write: that is also what makes a retry after a lost answer safe.
 */
export function useBatchEdit<T extends object>(
  collection: CollectionDefinition<T, unknown>,
  one: RecordDefinition<T, unknown>,
  options: BatchCommandOptions = {},
): BatchState<unknown, FieldValues<T>, T> {
  const { operations, changes, metas, locale } = useGlobalContext();
  const definition = one as RecordDefinition<AnyRecord>;
  const send = useCallback(
    async (key: string, given: AnyRecord, idempotencyKey: string): Promise<unknown> => {
      const copy = clientCopy();
      const read = await readRecord(definition, key, {
        operations,
        meta: knownModelOf(metas, definition) ?? null,
      });
      if (read.draft) throw new NotChangeable(copy.batch.draftKept);
      const { record, meta } = read;
      // 1. What it already holds is not written.
      const asked = Object.fromEntries(
        Object.entries(given).filter(
          ([name, value]) =>
            JSON.stringify(value) !== JSON.stringify(valueAt(meta, record, name)),
        ),
      );
      const next = recordWith(meta, record, asked);
      const changed = Object.keys(changesOf(record, next));
      if (changed.length === 0) return null;
      // 2. What its hints do not allow is said, and nothing is sent.
      const refused = notChangeableOf(meta, record, asked);
      if (refused !== null) {
        const labels = (names: readonly string[]) =>
          placeLabelsOf(meta, names, record, locale);
        throw new NotChangeable(
          refused.readonly.length > 0
            ? copy.batch.readonlyThere(labels(refused.readonly))
            : copy.record.missing(labels(refused.missing)),
        );
      }
      // 3. It is stored as its own form stores it, over the version just read.
      const values = editedOf(meta, next, changed);
      const edit = { id: key, original: record, form: next, values, changed, draft: null };
      return saveRecord(definition, edit, { operations, changes, idempotencyKey });
    },
    [operations, changes, metas, locale, definition],
  );
  return useBatch(collection, send, options);
}
