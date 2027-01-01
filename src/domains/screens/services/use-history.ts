"use client";

import { namesOf } from "@sincpro/client-framework/domains/contracts/entrypoints/internal";
import { knownModelOf } from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  type FactTone,
  type HistoryEntry,
  historyOf,
  readHistory,
  type RecordDefinition,
} from "@sincpro/client-framework/domains/records/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useLatest } from "@sincpro/client-framework/domains/screens/infrastructure/use-latest";
import { useWrites } from "@sincpro/client-framework/domains/screens/infrastructure/use-writes";
import type { AnyRecord, Criteria } from "@sincpro/criteria";
import { type DependencyList, useEffect, useState } from "react";

/** The most events a history reads: the newest ones. */
const SHOWN = 100;

/**
 * A record's business events, newest first — what `Record.Activity` draws.
 *
 * Context: whoever answers for the record answers its events too (`history`) — sincpro_framework's
 * `DomainEvents` (`/issues/{id}/events`), which the generator writes from the contract, or a use
 * case of the application — so it is read like any list, newest first. `undefined`
 * while it is not read, for a record not saved yet, or when it cannot be read: an empty history
 * says «nothing happened», which is a different claim from «you may not see it». Pass the
 * record among `dependencies` so a write that reloads it reads its new facts too.
 *
 * Each side of an edit is written by the record's own model when it is known (`metas`), and
 * each kind of fact takes the tone `tones` gives its `name` (`presented(entity, { facts })`).
 *
 * Named after sincpro_framework's `history_of`.
 */
export function useHistory<T extends object>(
  one: RecordDefinition<T, unknown>,
  id: string,
  dependencies: DependencyList = [],
  options: { tones?: Readonly<Record<string, FactTone>> | undefined } = {},
): HistoryEntry[] | undefined {
  const { operations, locale, context, metas, events, dateStyle, currency } =
    useGlobalContext();
  const tones = options.tones;
  // By content: a screen passes its tones as a literal, a new object on every render.
  const toned = tones === undefined ? "" : JSON.stringify(tones);
  // By the events it names: an application that builds them inline must not read it again.
  const named = Object.keys(events).join("|");
  // How its texts are written: another tone, event, date style or currency writes them again.
  const written = `${toned}\u0000${named}\u0000${dateStyle}\u0000${currency ?? ""}`;
  const [entries, setEntries] = useState<HistoryEntry[] | undefined>(undefined);
  const definition = one as RecordDefinition;
  const { key } = definition;
  const latest = useLatest(definition);
  const isAnswered = definition.history !== undefined;
  // A write to the entity — anyone's — may add a fact to its history: read it again.
  const names = namesOf(definition.name, definition.get);
  const writes = useWrites(!isAnswered || id === "" ? undefined : names);

  useEffect(() => {
    if (!isAnswered || id === "") {
      setEntries(undefined);
      return;
    }
    const aborter = new AbortController();
    const criteria: Criteria = {
      order: [{ field: "created_at", descending: true }],
      pagination: { limit: SHOWN },
    };
    const call = { operations, signal: aborter.signal };
    readHistory<AnyRecord>(latest.current, id, criteria, call).then(
      (page) =>
        aborter.signal.aborted ||
        setEntries(
          historyOf(page.rows, page.meta, locale, {
            record: knownModelOf(metas, latest.current),
            events,
            tones,
          }),
        ),
      () => aborter.signal.aborted || setEntries(undefined),
    );
    return () => aborter.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the caller names what reloads it
  }, [operations, key, isAnswered, id, locale, context, writes, written, ...dependencies]);

  return entries;
}
