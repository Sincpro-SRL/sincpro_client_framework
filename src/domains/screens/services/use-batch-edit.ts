"use client";

import type {
  EntityOperations,
  Records,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import {
  clientCopy,
  knownModelOf,
  placeLabelsOf,
  valueAt,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import { recordWith } from "@sincpro/client-framework/domains/fields/entrypoints/internal";
import {
  changesOf,
  editedOf,
  NotChangeable,
  withTargetsOf,
} from "@sincpro/client-framework/domains/records/entrypoints";
import { notChangeableOf } from "@sincpro/client-framework/domains/records/entrypoints/internal";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import {
  type BatchOptions,
  type BatchState,
  useBatch,
} from "@sincpro/client-framework/domains/screens/services/use-batch";
import { readRecord } from "@sincpro/client-framework/domains/server/entrypoints";
import type { AnyRecord } from "@sincpro/criteria";
import { useCallback } from "react";

/**
 * The same fields written on every record of a selection — a new due date for the twelve ticked,
 * another salesperson for all a filter shows —, one outcome per record. A part of an embedded value
 * goes by its name, over what each record holds in the rest of it.
 *
 *     const change = useBatchEdit(invoices);
 *     change.run(chosen.selection, { due_date: "2026-12-31" });
 *     change.run(chosen.selection, { "address.city": "La Paz" });
 *     <BatchProgress batch={change} />
 *
 * Context: there is no second way to write a record. Each one is read and saved through the
 * entity's `edit`, as its own form saves it: with the version just read, so nobody's save is
 * overwritten, and with its model's hints, so a paid invoice is a named failure and not a 422.
 * A record the person keeps a draft of is not touched — the server stores a draft with the edit
 * put over it, fields nobody is looking at —, and one that already holds the values is done
 * without a write: that is also what makes a retry after a lost answer safe.
 */
export function useBatchEdit<
  T extends AnyRecord,
  Operations extends EntityOperations = EntityOperations,
>(
  entity: Records<T, Operations>,
  options: BatchOptions = {},
): BatchState<unknown, AnyRecord, T> {
  const { operations, metas, locale } = useGlobalContext();
  const send = useCallback(
    async (key: string, values: AnyRecord, idempotencyKey: string): Promise<unknown> => {
      const edit = entity.operations.edit;
      if (edit === undefined) throw new Error(`${entity.key} has no edit`);
      const copy = clientCopy();
      const read = await readRecord<T>(operations, entity, key, {
        meta: knownModelOf(metas, entity) ?? null,
      });
      if (read.draft) throw new NotChangeable(copy.batch.draftKept);
      const { record, meta } = read;
      // 1. What it already holds is not written.
      const asked = Object.fromEntries(
        Object.entries(values).filter(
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
      // 3. It is saved as its own form saves it, over the version just read.
      const version = record["version"];
      return operations.call(
        edit,
        withTargetsOf(edit, next, {
          id: key,
          values: editedOf(meta, next, changed),
          changed,
          version: 0,
          ...(typeof version === "number" ? { origin_version: version } : {}),
          action: "save",
        }),
        { idempotencyKey },
      );
    },
    [operations, metas, locale, entity],
  );
  return useBatch(entity, send, options);
}
