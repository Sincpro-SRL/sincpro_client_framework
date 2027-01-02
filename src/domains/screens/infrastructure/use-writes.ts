"use client";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import {
  useReadingOf,
  useReadings,
} from "@sincpro/client-framework/domains/screens/infrastructure/readings";
import { useLatest } from "@sincpro/client-framework/domains/screens/infrastructure/use-latest";
import { touches } from "@sincpro/client-framework/domains/server/entrypoints/internal";
import { useEffect, useState } from "react";

/** The same names, in any order and as many times: what an effect is run by. */
const SEPARATOR = "\u0000";

/**
 * How many times one of `names` was written since this screen started reading it — a dependency
 * that makes a reading read again.
 *
 *     const writes = useWrites("Due");
 *     useEffect(() => { … readCollection(dues, …) … }, [dues, writes]);
 *
 * Context: a screen must show what is true now, whoever wrote it — its own save, a use case run
 * from a button, a panel beside it. Every write an operation adapter of the framework sends, and
 * every one a record of the application's own stores under its `name`, is announced on the process's
 * change feed (`processChanges`); this follows it and counts the ones that name what is read — its
 * lists, its records and their history alike. A reading adds the count to what it reads by, as it
 * adds the company it reads in: the framework's own readings do (`useCollection`, `useRecord`,
 * `useHistory`, `useGroups`, `usePivot`, `useNameOf`), and so may a screen's own. It reads again on
 * the next render, when the cache under it — following the same feed — has already forgotten the
 * old answer.
 *
 * `undefined`, or none: nobody tells of it, and nothing is counted.
 *
 * `heard` is called as the news arrives, before anything is drawn: what it shows is old from then on.
 * Whoever wrote may ask for it again in the same breath — «done, read the list» —, and a reading that
 * knows when it was written does not ask twice.
 */
export function useWrites(
  names: string | readonly string[] | undefined,
  heard?: () => void,
): number {
  const { changes } = useGlobalContext();
  const [writes, setWrites] = useState(0);
  const followed = typeof names === "string" ? names : (names ?? []).join(SEPARATOR);
  const told = useLatest(heard);
  // Whoever reads this part of the screen again by itself reads this too (`useAutoReload`).
  useReadingOf(useReadings(), names);
  useEffect(() => {
    if (followed === "") return;
    const all = followed.split(SEPARATOR);
    return changes.follow((change) => {
      if (!all.some((name) => touches(change, name))) return;
      told.current?.();
      setWrites((count) => count + 1);
    });
  }, [changes, followed, told]);
  return writes;
}
