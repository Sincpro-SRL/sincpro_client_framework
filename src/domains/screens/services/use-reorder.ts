"use client";

import {
  movesFor,
  placed,
  type Reordering,
  reorderingOf,
} from "@sincpro/client-framework/domains/collections/entrypoints";
import {
  type RecordDefinition,
  saveRecord,
} from "@sincpro/client-framework/domains/records/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import type { Collection } from "@sincpro/client-framework/domains/screens/services/use-collection";
import type { AnyRecord } from "@sincpro/criteria";
import { useEffect, useMemo, useState } from "react";

/**
 * A list put in order by hand, as whoever draws it follows it: where its rows may move, the move, and
 * why it was refused.
 */
export type Reorder<T> = {
  /** Where the rows may move — `undefined`: they may not, here and now. */
  reordering: Reordering | undefined;
  /** The collection's rows, with a move still travelling already in its place. */
  rows: readonly T[];
  /** Puts `id` in front of `before` (`null`: the end). Absent while the rows cannot move. */
  move?: (id: string, before: string | null) => void;
  /** The last refusal of a write, until `reset`. */
  error: unknown;
  /** The last drop landed outside the row's group, and nothing was written. */
  elsewhere: boolean;
  /** Lets go of what was refused and of the drop that landed elsewhere. */
  reset: () => void;
};

/**
 * A collection's rows put in their order by hand: when they may be dragged (`reorderingOf`), the
 * rows as the screen shows them while a move travels, and the move itself — one edit of the
 * record moved, or one per row when its group is respaced.
 *
 *     const { rows, move, error } = useReorder(steps, step, ({ id }) => id);
 *     move?.("s-7", "s-2");   // in front of that one. Absent: they are not dragged, here and now
 *
 * Context: the row moves on screen at once. The list is read again when the writes are done, and also
 * when one is refused (someone else moved it: `StaleAggregate`), so the screen goes back to what is
 * stored and says why.
 */
export function useReorder<T extends object>(
  collection: Collection<T>,
  /** Who stores one of its rows: without it, they do not move. */
  record: RecordDefinition<T, unknown> | undefined,
  keyOf: (row: T) => string,
  /** `false` while the screen does not allow it (grouped, choosing). */
  allowed = true,
): Reorder<T> {
  const { operations, changes } = useGlobalContext();
  const { meta, order, rows: read } = collection;
  const stored = record?.save === undefined ? undefined : (record as RecordDefinition);
  const isMoved = allowed && stored !== undefined;
  const reordering = useMemo(
    () => (isMoved ? reorderingOf(meta, order) : undefined),
    [isMoved, meta, order],
  );
  const [shown, setShown] = useState<readonly T[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [elsewhere, setElsewhere] = useState(false);
  // A new reading is what is stored: it replaces the order a move showed ahead of it.
  useEffect(() => setShown(null), [read]);
  const rows = shown ?? read;

  const move =
    reordering === undefined || stored === undefined
      ? undefined
      : (id: string, before: string | null) => {
          const moves = movesFor(rows, keyOf, reordering, id, before);
          if (moves === "elsewhere") {
            setElsewhere(true);
            return;
          }
          if (moves.length === 0) return;
          setElsewhere(false);
          setError(null);
          setShown(placed(rows, keyOf, id, before));
          void (async () => {
            try {
              for (const one of moves) {
                const row: AnyRecord =
                  rows.find((candidate) => keyOf(candidate) === one.id) ?? {};
                const edit = {
                  id: one.id,
                  original: row,
                  form: row,
                  values: { [reordering.handle]: one.value },
                  changed: [reordering.handle],
                  draft: null,
                };
                await saveRecord(stored as RecordDefinition<AnyRecord>, edit, {
                  operations,
                  changes,
                });
              }
            } catch (failure) {
              setError(failure);
            } finally {
              collection.reload();
            }
          })();
        };

  return {
    reordering,
    rows,
    move,
    error,
    elsewhere,
    reset: () => {
      setError(null);
      setElsewhere(false);
    },
  };
}
