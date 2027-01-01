"use client";
import type { Records } from "@sincpro/client-framework/domains/entities/entrypoints";
import { touches } from "@sincpro/client-framework/domains/queries/entrypoints/internal";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import {
  useReadingOf,
  useReadings,
} from "@sincpro/client-framework/domains/screens/infrastructure/readings";
import { useEffect, useState } from "react";

/**
 * How many times `entity` was written since this screen started reading it — a dependency that
 * makes a reading read again.
 *
 *     const writes = useWrites(entity);
 *     useEffect(() => { … readPage(operations, entity, …) … }, [operations, entity, writes]);
 *
 * Context: a screen must show what is true now, whoever wrote it — its own save, a use case run
 * from a button, a panel beside it. Every write an operation adapter of the framework sends is
 * announced on the process's change feed (`processChanges`, @sincpro/client-framework); this
 * follows it and counts the ones that name the entity (`touches`) — its lists, its records and
 * their history alike. A reading adds the count to what it reads by, as it adds the company it
 * reads in: the framework's own readings do (`useListing`, `useRecord`, `useHistory`, `useGroups`,
 * `usePivot`, `useNameOf`), and so may a screen's own. It reads again on the next render, when
 * the cache under it — following the same feed — has already forgotten the old answer.
 *
 * `undefined`: nothing is read yet, and nothing is counted.
 */
export function useWrites(entity: Pick<Records, "model"> | undefined): number {
  const { changes } = useGlobalContext();
  const [writes, setWrites] = useState(0);
  const model = entity?.model;
  // Whoever reads this part of the screen again by itself reads this too (`useAutoReload`).
  useReadingOf(useReadings(), model);
  useEffect(() => {
    if (model === undefined) return;
    return changes.follow((change) => {
      if (touches(change, { model })) setWrites((count) => count + 1);
    });
  }, [changes, model]);
  return writes;
}
