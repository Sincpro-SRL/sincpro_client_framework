"use client";

import { changeNamesOf } from "@sincpro/client-framework/domains/contracts/entrypoints";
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
import { type DependencyList, useCallback, useEffect, useState } from "react";

/** The most events a history reads: the newest ones. */
const SHOWN = 100;

/** A record's history as it is read: how the reading stands, and its facts. */
export type RecordHistory = {
  /** `idle` while there is nothing to read: a record not saved yet, or nobody answers its events.
   *  Read again, the facts on screen stay until the answer. */
  status: "idle" | "loading" | "ready" | "failed";
  /** Newest first; `undefined` while they are not in hand: an empty history says «nothing
   *  happened», which is another claim than «you may not see it». */
  entries: HistoryEntry[] | undefined;
  /** Why it could not be read, or `null`. */
  error: unknown;
  reload: () => void;
};

/** What the last reading answered, and the record it was of. */
type Read = Omit<RecordHistory, "reload"> & { of: string };

const UNREAD = { status: "idle", entries: undefined, error: null } as const;
const ON_ITS_WAY = { status: "loading", entries: undefined, error: null } as const;

/**
 * A record's business events, newest first — what `Record.Activity` draws.
 *
 *     const { entries, status, error, reload } = useHistory(invoice, "F-118", [record.record]);
 *
 * Context: whoever answers for the record answers its events too (`history`) — sincpro_framework's
 * `DomainEvents` (`/issues/{id}/events`), which the generator writes from the contract, or a use
 * case of the application — so it is read like any list, newest first. Pass the record among
 * `dependencies` so a write that reloads it reads its new facts too.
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
): RecordHistory {
  const { operations, locale, context, metas, events, dateStyle, currency } =
    useGlobalContext();
  const tones = options.tones;
  // By content: a screen passes its tones as a literal, a new object on every render.
  const toned = tones === undefined ? "" : JSON.stringify(tones);
  // By the events it names: an application that builds them inline must not read it again.
  const named = Object.keys(events).join("|");
  // How its texts are written: another tone, event, date style or currency writes them again.
  const written = `${toned}\u0000${named}\u0000${dateStyle}\u0000${currency ?? ""}`;
  const [read, setRead] = useState<Read | null>(null);
  const [times, setTimes] = useState(0);
  const reload = useCallback(() => setTimes((now) => now + 1), []);
  const definition = one as RecordDefinition;
  const { key } = definition;
  const latest = useLatest(definition);
  const isAsked = definition.history !== undefined && id !== "";
  const of = JSON.stringify([key, id]);
  // A write to the entity — anyone's — may add a fact to its history: read it again.
  const names = changeNamesOf(definition);
  const writes = useWrites(isAsked ? names : undefined);

  useEffect(() => {
    if (!isAsked) return;
    const aborter = new AbortController();
    const criteria: Criteria = {
      order: [{ field: "created_at", descending: true }],
      pagination: { limit: SHOWN },
    };
    const call = { operations, signal: aborter.signal };
    readHistory<AnyRecord>(latest.current, id, criteria, call).then(
      (page) => {
        if (aborter.signal.aborted) return;
        const entries = historyOf(page.rows, page.meta, locale, {
          record: knownModelOf(metas, latest.current),
          events,
          tones,
        });
        setRead({ of, status: "ready", entries, error: null });
      },
      (error: unknown) => {
        if (!aborter.signal.aborted) setRead({ ...UNREAD, of, status: "failed", error });
      },
    );
    return () => aborter.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the caller names what reloads it
  }, [operations, of, isAsked, locale, context, writes, written, times, ...dependencies]);

  if (!isAsked) return { ...UNREAD, reload };
  // What was read last is of the record before until this one's answers.
  const { status, entries, error } = read?.of === of ? read : ON_ITS_WAY;
  return { status, entries, error, reload };
}
