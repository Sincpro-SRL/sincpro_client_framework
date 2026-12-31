"use client";

import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useEffect, useState } from "react";

/**
 * The name of each person among `who`, by the application's port (`GlobalContext people`):
 * every username asked at once, and asked again only when the set changes. A username nobody
 * names — or every one, without the port — reads as itself.
 *
 *     const nameOf = usePeopleOf(history.map((one) => one.by));
 *     nameOf("jperez")   // "Juana Pérez", once the port answers
 *
 * Context: a record's history and authorship say who by username — the fact's `actor` —, and an
 * application showed «jperez» or wrote its own hook to rename them on every screen (quipu's
 * `usePorNombre`). Who is who is the application's to answer (its accounts are a bounded context
 * of their own); asking it, once per screen, is the framework's.
 */
export function usePeopleOf(
  who: readonly (string | null | undefined)[],
): (who: string) => string {
  const { people, context } = useGlobalContext();
  const [named, setNamed] = useState<Readonly<Record<string, string>>>({});
  // The set as its content: a new array of the same people asks nothing again.
  const asked = [...new Set(who.filter((one): one is string => !!one))].sort().join("\n");
  useEffect(() => {
    if (people === undefined || asked === "") return;
    let current = true;
    void people(asked.split("\n")).then(
      (names) => {
        if (current) setNamed(names);
      },
      // Unnamed is no error: the username stays.
      () => undefined,
    );
    return () => void (current = false);
  }, [people, asked, context]);
  return (one) => named[one] ?? one;
}
