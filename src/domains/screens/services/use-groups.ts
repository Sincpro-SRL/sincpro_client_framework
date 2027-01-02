"use client";

import {
  type Figure,
  groupNameOf,
  GroupsSession,
  type GroupsSource,
  type Measures,
  nextGroups,
  type Splitting,
  sumsOf,
} from "@sincpro/client-framework/domains/collections/entrypoints";
import {
  splittingOf,
  unnamedRecords,
  withWorkedOut,
} from "@sincpro/client-framework/domains/collections/entrypoints/internal";
import { changeNamesOf } from "@sincpro/client-framework/domains/contracts/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useFigures } from "@sincpro/client-framework/domains/screens/infrastructure/use-figures";
import { useWrites } from "@sincpro/client-framework/domains/screens/infrastructure/use-writes";
import type { Collection } from "@sincpro/client-framework/domains/screens/services/use-collection";
import { useNamesOf } from "@sincpro/client-framework/domains/screens/services/use-name-of";
import type { Bucket, Criteria, Level, Page } from "@sincpro/criteria";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";

/**
 * A list split into groups: each level counted by the server, and each group's rows read when
 * it opens.
 */
export type Groups<T> = {
  levels: readonly Level<T>[];
  /** Splits it: by `"state"`, by `["state", ["sold_on", "month"]]`. With none (`[]`) it is whole
   *  again. */
  group: (by: Splitting<T>) => void;
  /** The first level's reading. Failed, its groups stay, as the rows of a collection do: the next ones
   *  did not arrive, or the ones of what is asked now, and `moreGroups` asks for them again. */
  status: "idle" | "loading" | "ready" | "failed";
  /** The groups of the first level read so far — its pages, in order. */
  buckets: readonly Bucket<T>[];
  /** Why the first level could not be read, or `null`. */
  error: unknown;
  /** What a group is called, as a person reads it: «Paid», «November 2026», and a record by its
   *  name. */
  nameOf: (bucket: Bucket<T>) => string;
  /** What each group works out, as it is drawn: its name, and its value in words (`detailOf` is all
   *  of them in a line). */
  figures: readonly Figure[];
  /** How many groups the first level makes in all; `null` when the server did not say. */
  groupsCount: number | null;
  /** How many records the groups hold in all; `null` when the server did not say. */
  recordsCount: number | null;
  /** Read the next page of groups: of the first level (`null`), or below an open group. */
  moreGroups: (parent: Bucket<T> | null) => void;
  /** What the next `moreGroups` brings: a number of groups, `false` when none are left,
   *  `undefined` while the level is unread or nobody counted it. */
  bringsGroups: (parent: Bucket<T> | null) => number | false | undefined;
  /** Whether the group is on the deepest level: it holds rows, not groups. */
  isDeepest: (bucket: Bucket<T>) => boolean;
  /** Whether the person opened it. */
  isOpen: (bucket: Bucket<T>) => boolean;
  /** Opens it and reads what it holds, if not read yet: the level below, or its rows. */
  open: (bucket: Bucket<T>) => void;
  close: (bucket: Bucket<T>) => void;
  toggle: (bucket: Bucket<T>) => void;
  /** The level below a group, once read: its groups so far. `undefined` while unread. */
  groupsOf: (bucket: Bucket<T>) => readonly Bucket<T>[] | undefined;
  /** How many groups the level below makes in all, once read; `null` when nobody counted. */
  groupsCountOf: (bucket: Bucket<T>) => number | null | undefined;
  /** The rows of a group once read; `undefined` while it was never opened or is loading. */
  rowsOf: (bucket: Bucket<T>) => readonly T[] | undefined;
  /** Read the group's next page and append it — on the server's cursor, like the list's «load
   *  more». Nothing when it has no more, is already reading, or reached the ceiling. */
  more: (bucket: Bucket<T>) => void;
  /** The group has rows past those read, under the ceiling: «Show N more» makes sense. */
  hasMore: (bucket: Bucket<T>) => boolean;
  /** What the next `more` brings: a number of rows, `false` when it brings none (the server
   *  has no next page, or the ceiling was reached), `undefined` while the group is unread.
   *  «Show 50 more of 49,950», or «Showing 500 of 49,950». */
  brings: (bucket: Bucket<T>) => number | false | undefined;
  /** Turn a group's page — `1` the next, `-1` the one before — in place of the rows it shows,
   *  as Odoo's pager on a group's line. Nothing while it reads, or with no page that way. */
  page: (bucket: Bucket<T>, step: 1 | -1) => void;
  /** Where the rows shown start among the group's — `0` on its first page —: what a
   *  pager reads as «51–100 / 2.328». */
  fromOf: (bucket: Bucket<T>) => number;
  /** What an open group holds is being read — the first of it, the next, or again —; or the first
   *  level (`null`). «Show 50 more» says it is on it. */
  isReading: (bucket: Bucket<T> | null) => boolean;
  /** Why reading what a group holds failed — its level below or its rows —, or `null`. */
  errorOf: (bucket: Bucket<T>) => unknown;
  /** Asks the groups on screen again, as `Collection.reload` does its rows: after a failure. */
  reload: () => void;
};

/**
 * The set of a list, split into groups — counted by the SERVER over every row that matches, a
 * page of groups at a time, each level read when its group is opened.
 *
 * Context: grouping is the same question as filtering («which part of this am I looking at»),
 * and it obeys the same rule: never on the page. Twelve rows on screen cannot say «187 paid»;
 * whoever keeps the set can. So the collection's own question (scope, search, filter) goes to the
 * server with `group_by`, and what comes back is the groups: their value, their real count, and
 * the criteria that opens each one (sincpro_framework's aggregation; the in-memory server
 * answers the same with criteria's engine). Nobody rebuilds a filter here.
 *
 * A register of 2 329 people grouped by surname makes ~800 groups: the first level comes a page
 * at a time, with how many there are in all (`groups_count`), and «more groups» asks the next.
 * A level below is asked when its group opens — the opened group's criteria, split by the next
 * level, paged the same way (sincpro_framework#391). The rows of a group of the deepest level
 * are read when it opens, a page at a time on the server's cursor.
 *
 * What is open stays open while the question changes — a search, a filter, a save —: each open
 * group whose value is still there is read again, its pages kept, and what was on screen stays
 * until the answer replaces it.
 *
 *     const groups = useGroups(collection);
 *     groups.group(["state", ["invoice_date", "month"]]);
 *     groups.buckets          // the first page of the first level
 *     groups.nameOf(bucket)   // "Paid"
 *     groups.groupsCount      // how many groups it makes in all
 *     groups.toggle(bucket)   // opens it: the level below, or its first page of rows
 *     groups.groupsOf(bucket) // the level below, once read
 *     groups.rowsOf(bucket)   // its rows, once read (the deepest level)
 */
export function useGroups<T extends object>(
  collection: Collection<T>,
  options: {
    /** Rows a group reads at a time. 50 by default. */
    pageSize?: number;
    /** Groups a level reads at a time — 80 by default, as Odoo's grouped list. */
    groupPageSize?: number;
    /** What each group works out, over every row of it: fields, or figures of one's own by their
     *  name (`Measures`), some made of others (`calculated`). Without it, the ones the model
     *  computes (`sumsOf`); `[]` is none. */
    measures?: Measures<T> | undefined;
    /** The most rows ONE group grows to with «more» — 500, the list's ceiling. Past it a group
     *  is narrowed with the search, as a list is. */
    maxRows?: number;
  } = {},
): Groups<T> {
  const { context } = useGlobalContext();
  const { pageSize = 50, groupPageSize = 80, maxRows = 500 } = options;
  const { definition, meta, locale, hold, read } = collection;
  // The question without what pages it: a cursor or a limit of rows has no meaning for groups.
  const { pagination: _page, ...question } = collection.question;
  const isWaiting = options.measures === undefined && meta === null;
  const { measures, workedOut, figures } = useFigures(
    collection,
    (options.measures ?? sumsOf(meta)) as Measures,
  );
  const source: GroupsSource<T> = {
    key: definition.key,
    read: async <Row>(asked: Criteria<T>, signal: AbortSignal) => {
      const page = await read<Row>(asked as never, signal);
      if (workedOut.length === 0 || asked.grouping === undefined) return page;
      // A figure made of others goes with the ones it is made of, as if it had been answered.
      const { rows } = page as Page<unknown> as Page<Bucket<T>>;
      return { ...page, rows: [...withWorkedOut(rows, workedOut)] as Row[] };
    },
    question,
    opening: definition.opening,
    measures: isWaiting ? undefined : measures,
    groupPageSize,
    pageSize,
    maxRows,
  };
  // A named list may open grouped (`groupBy`); a person regroups from there.
  const [session] = useState(() => new GroupsSession<T>(source));
  const now = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  useLayoutEffect(() => session.given(source));

  // A tree's groups hold every level of it: grouped, the set is asked flat.
  const showTree = collection.tree?.show;
  const group = useCallback(
    (by: Splitting<T>) => {
      const levels = splittingOf(by) as readonly Level[];
      showTree?.(levels.length === 0);
      session.group(levels);
    },
    [session, showTree],
  );

  // Grouped, the list's own page is nobody's: it waits until the grouping ends, and what the
  // groups counted is what the list says it holds.
  const { levels, root, below, rows, opened, round } = now;
  const isGrouped = levels.length > 0;
  useEffect(() => {
    hold(isGrouped);
    return () => hold(false);
  }, [hold, isGrouped]);
  const { recordsCount } = root;
  useEffect(() => {
    if (isGrouped)
      hold(true, recordsCount === null ? null : { value: recordsCount, exact: true });
  }, [hold, isGrouped, recordsCount]);

  // Written by anyone — a save, a use case, a panel beside: the groups are counted again.
  const writes = useWrites(changeNamesOf(definition));
  // By their content: the screen writes them on every render.
  const asked = JSON.stringify([question, source.measures ?? null, groupPageSize]);
  useEffect(() => session.read(), [session, round, read, asked, context, writes]);

  // A record that came with its key alone is asked what it is called, with every other in hand.
  const inHand = [root, ...below.values()].flatMap(({ buckets }) => buckets);
  const nameOf = useNamesOf(
    inHand.flatMap((bucket) =>
      unnamedRecords([bucket], session.levelsOf(bucket).slice(-1), meta),
    ),
  );

  const levelOf = (bucket: Bucket<T>) => below.get(session.keyOf(bucket));
  const readOf = (bucket: Bucket<T>) => rows.get(session.keyOf(bucket));
  const hasMore = (bucket: Bucket<T>) => session.hasMore(bucket);
  const isDeepest = (bucket: Bucket<T>) => session.isDeepest(bucket);
  const isOpen = (bucket: Bucket<T>) => opened.has(session.keyOf(bucket));
  const heldOf = (bucket: Bucket<T>) =>
    isDeepest(bucket) ? readOf(bucket) : levelOf(bucket);
  return {
    levels: levels as readonly Level<T>[],
    group,
    reload: session.reload,
    status: root.status,
    buckets: root.buckets,
    error: root.error,
    nameOf: (bucket) =>
      groupNameOf(bucket, session.levelsOf(bucket), { meta, locale, nameOf }),
    figures,
    groupsCount: root.groupsCount,
    recordsCount,
    moreGroups: session.moreGroups,
    bringsGroups: (parent) => {
      if (parent === null)
        return nextGroups(root.buckets.length, root.groupsCount, groupPageSize);
      const level = levelOf(parent);
      return level && nextGroups(level.buckets.length, level.count, groupPageSize);
    },
    isDeepest,
    isOpen,
    open: session.open,
    close: session.close,
    toggle: session.toggle,
    groupsOf: (bucket) => {
      const level = levelOf(bucket);
      // Still unread: nothing to draw yet — a group never opens onto an empty level.
      return level === undefined || (level.buckets.length === 0 && level.count === null)
        ? undefined
        : level.buckets;
    },
    groupsCountOf: (bucket) => levelOf(bucket)?.count,
    rowsOf: (bucket) => {
      const held = readOf(bucket);
      // Unread until the first page answered: a group that failed holds no rows.
      return held === undefined || (held.rows.length === 0 && held.reading)
        ? undefined
        : held.rows;
    },
    more: session.more,
    hasMore,
    brings: (bucket) => {
      const held = readOf(bucket);
      if (held === undefined) return undefined;
      if (!hasMore(bucket)) return false;
      // What is left after the rows shown — a group turned to its third page has left what
      // follows it, not what precedes it.
      const left = Math.min(maxRows, bucket.count - held.from) - held.rows.length;
      return Math.max(0, Math.min(pageSize, left));
    },
    page: session.page,
    fromOf: (bucket) => readOf(bucket)?.from ?? 0,
    isReading: (bucket) =>
      bucket === null
        ? root.status === "loading"
        : // Open and nothing of it in hand yet: the first of it is on its way.
          isOpen(bucket) && (heldOf(bucket)?.reading ?? true),
    errorOf: (bucket) => heldOf(bucket)?.error ?? null,
  };
}
