import type { OpeningQuestion } from "@sincpro/client-framework/domains/collections/domain/collection";
import {
  areGroups,
  groupKeyOf,
  isGroupedAnswer,
  levelQuestion,
  nextGroups,
  NotGrouped,
  readyToOpen,
  rowsQuestion,
} from "@sincpro/client-framework/domains/collections/domain/groups";
import {
  type Bucket,
  type Criteria,
  type Level,
  type Measure,
  type Page,
  resumingFrom,
  type Sort,
} from "@sincpro/criteria";

/**
 * A list split into groups: which levels, what is open, and what was read of each — a page of
 * groups at a time, and a page of rows of the deepest ones.
 *
 * Context: this was the inside of `useGroups` — six pieces of state mirrored in a ref, because a
 * reading that answers late pages from the groups on screen THEN, and three functions that called
 * one another through refs to read a group as its level arrived. It is a machine of its own, so it
 * is one: its state is one value replaced whole (`snapshot`), and whoever draws it subscribes.
 *
 * A group is known by the values of its path — «paid» / «March» —, which is what survives a new
 * question: its criteria carries the search. So what a person opened stays open while they
 * narrow, and each open group is read again as its level arrives, what was on screen staying
 * until the answer replaces it.
 *
 * No React here: `useGroups` says when to read, and draws it.
 */
export type GroupsSnapshot<T> = {
  /** Split by these, outermost first; none is no grouping. */
  levels: readonly Level[];
  /** How many times it was split another way or asked for again: each one is a reading (`read`). */
  round: number;
  /** The first level. */
  root: Root<T>;
  /** What was read under each open group, by its path: its level below, or its rows. */
  below: ReadonlyMap<string, LevelBelow<T>>;
  rows: ReadonlyMap<string, Rows<T>>;
  opened: ReadonlySet<string>;
};

type Root<T> = {
  status: "idle" | "loading" | "ready" | "failed";
  buckets: readonly Bucket<T>[];
  error: unknown;
  groupsCount: number | null;
  /** How many records the groups hold in all. */
  recordsCount: number | null;
};

/** What was read of an open group. */
type Held<T> = {
  /** The group it was read of. The groups arrived anew since, and this could not be read again:
   *  there is nothing to add to it — a cursor belongs to one question —, it is read whole. */
  of: Bucket<T>;
  path: readonly string[];
  reading: boolean;
  error: unknown;
};

/** A level read below an open group: its groups so far and how many it makes in all. */
type LevelBelow<T> = Held<T> & { buckets: readonly Bucket<T>[]; count: number | null };

/** Where a page of rows starts: its place among the group's, and the cursor it is read from
 *  (`null`: the first page). */
type Place = { from: number; at: string | null };

/** The rows of a group of the deepest level, and the cursor after them. */
type Rows<T> = Held<T> &
  Place & {
    rows: readonly T[];
    after: string | null;
    /** The pages turned past, newest last: where each started, to step back to it. */
    back: readonly Place[];
  };

/** How what a group holds is asked: its first page, the one after those in hand added to them,
 *  those in hand again, or a page turned — the next or the one before — in place of them. */
type Mode = "first" | "more" | "again" | "next" | "previous";

/** What the screen groups, now: the list, its question and how much of it is read at a time. */
export type GroupsSource<T extends object> = {
  /** The key of the collection whose rows are grouped. */
  key: string;
  /** Reads a page of it: of its rows, or of the groups a grouped question makes. */
  read: <Row>(question: Criteria<T>, signal: AbortSignal) => Promise<Page<Row>>;
  /** What the groups split: the list's question, without what pages it. */
  question: Criteria<T>;
  /** How it opens, and the order of its groups. */
  opening: Pick<OpeningQuestion, "groupBy" | "groupOrder" | "open">;
  /** What each group adds up, by the function the model adds it up with; `undefined` while the
   *  model that says it is not known: asked now and again when it arrives, the groups on screen
   *  would be replaced under the pointer. */
  measures: Readonly<Record<string, Measure>> | undefined;
  /** Groups a level reads at a time, rows a group does, and the most rows one grows to. */
  groupPageSize: number;
  pageSize: number;
  maxRows: number;
};

const UNREAD = {
  status: "idle",
  buckets: [],
  error: null,
  groupsCount: null,
  recordsCount: null,
} as const;
const NOTHING_HELD = { below: new Map(), rows: new Map(), opened: new Set<string>() };
const FIRST_PAGE = { from: 0, at: null, back: [] };

const keyOf = (path: readonly string[]) => JSON.stringify(path);

/** Whether `path` is `above` or lies under it. */
const within = (path: readonly string[], above: readonly string[]) =>
  above.length <= path.length && above.every((part, index) => path[index] === part);

const without = <V extends { path: readonly string[] }>(
  map: ReadonlyMap<string, V>,
  closed: readonly (readonly string[])[],
): ReadonlyMap<string, V> => {
  const kept = [...map].filter(
    ([, { path }]) => !closed.some((above) => within(path, above)),
  );
  return kept.length === map.size ? map : new Map(kept);
};

/** Where the page asked of a group's rows sits once it is on screen, and the cursor it is read
 *  from. `had`: the rows in hand; `stays`: read again on the page they were turned to. */
function placeOf(
  mode: Mode,
  stays: boolean,
  had: (Place & Pick<Rows<unknown>, "rows" | "after" | "back">) | undefined,
): { place: Place & Pick<Rows<unknown>, "back">; cursor: string | null } {
  if (had === undefined) return { place: FIRST_PAGE, cursor: null };
  const { from, at, back, rows, after } = had;
  if (mode === "more") return { place: { from, at, back }, cursor: after };
  if (stays) return { place: { from, at, back }, cursor: at };
  if (mode === "next")
    return {
      place: { from: from + rows.length, at: after, back: [...back, { from, at }] },
      cursor: after,
    };
  const before = back.at(-1);
  if (mode === "previous" && before !== undefined)
    return { place: { ...before, back: back.slice(0, -1) }, cursor: before.at };
  return { place: FIRST_PAGE, cursor: null };
}

export class GroupsSession<T extends object> {
  private now: GroupsSnapshot<T>;
  private readonly listeners = new Set<() => void>();
  private source: GroupsSource<T>;
  /** Where each bucket sits: its values from the first level down, written as it arrives. */
  private readonly paths = new WeakMap<Bucket<T>, readonly string[]>();
  /** The question being answered: what was asked under the one before answers into nothing. */
  private asking = new AbortController();
  /** What is being read, by what it is of. Asked «again», it takes the place of the one on its
   *  way: a group opened while another search was arriving was read with the question of before,
   *  and the one that would have read it anew found it «being read» and left it so. */
  private readonly awaited = new Map<string, { path: readonly string[] }>();
  /** How many groups past the ones in hand the next reading asks for. */
  private adding = 0;
  /** How the groups on screen are split, and how they were the time it opened its first ones: once,
   *  after that what is open is the person's. */
  private split: string;
  private startedOpen: string | null = null;

  constructor(source: GroupsSource<T>) {
    const levels = source.opening.groupBy;
    this.source = source;
    this.split = JSON.stringify(levels);
    this.now = { ...NOTHING_HELD, levels, round: 0, root: UNREAD };
  }

  readonly snapshot = (): GroupsSnapshot<T> => this.now;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private put(change: Partial<GroupsSnapshot<T>>): void {
    this.now = { ...this.now, ...change };
    for (const listener of [...this.listeners]) listener();
  }

  private putLevel(key: string, level: LevelBelow<T>): void {
    this.put({ below: new Map(this.now.below).set(key, level) });
  }

  private putRows(key: string, rows: Rows<T>): void {
    this.put({ rows: new Map(this.now.rows).set(key, rows) });
  }

  /** What the screen groups now. */
  given(source: GroupsSource<T>): void {
    this.source = source;
  }

  // ── Where a group is ───────────────────────────────────────────────────────────────────────

  private pathOf(bucket: Bucket<T>): readonly string[] {
    return this.paths.get(bucket) ?? [groupKeyOf(bucket)];
  }

  /** The key `below`, `rows` and `opened` know the group by. */
  keyOf(bucket: Bucket<T>): string {
    return keyOf(this.pathOf(bucket));
  }

  /** The levels it is inside of, the outermost first, and its own last. */
  levelsOf(bucket: Bucket<T>): readonly Level[] {
    return this.now.levels.slice(0, this.pathOf(bucket).length);
  }

  /** Whether the group holds rows, not groups. */
  isDeepest(bucket: Bucket<T>): boolean {
    return this.pathOf(bucket).length >= this.now.levels.length;
  }

  /** Whether the group has rows past those read, under the ceiling. */
  hasMore(bucket: Bucket<T>): boolean {
    const read = this.now.rows.get(this.keyOf(bucket));
    return (
      read !== undefined && read.after !== null && read.rows.length < this.source.maxRows
    );
  }

  // ── Reading ────────────────────────────────────────────────────────────────────────────────

  /** Asks for a page of what is at `path`. What it answers lands only while it is awaited: under
   *  the same question, and with nothing asked «again» in its place. */
  private ask<Row>(
    tag: string,
    path: readonly string[],
    question: Criteria<T>,
    land: (page: Page<Row>) => void,
    fail: (error: unknown) => void,
  ): void {
    const own = { path };
    this.awaited.set(tag, own);
    const { signal } = this.asking;
    const isAwaited = () =>
      !signal.aborted && this.awaited.get(tag) === own && this.awaited.delete(tag);
    this.source.read<Row>(question, signal).then(
      (page) => {
        if (isAwaited()) land(page);
      },
      (error: unknown) => {
        if (isAwaited()) fail(error);
      },
    );
  }

  /** The question for a page of the groups of `level`, under what they split. */
  private groupsQuestion(
    under: Criteria<T>,
    level: Level,
    page: { limit: number; offset?: number },
    counted = false,
  ): Criteria<T> {
    const { opening, measures } = this.source;
    const order = opening.groupOrder as readonly Sort<T>[];
    return levelQuestion(under, level, page, {
      counted,
      order,
      measures,
    });
  }

  /** Reads the groups of the question on screen, from the first level down. Answers how to leave
   *  the reading. */
  read(): () => void {
    this.asking.abort();
    const asking = new AbortController();
    this.asking = asking;
    this.awaited.clear();
    const leave = () => asking.abort();
    const { levels, root } = this.now;
    // Another split starts closed; the same one under another question keeps what is open.
    const split = JSON.stringify(levels);
    const isFresh = this.split !== split;
    this.split = split;
    const fresh = isFresh ? NOTHING_HELD : {};
    const [first] = levels;
    if (first === undefined) {
      if (isFresh || root !== UNREAD) this.put({ ...fresh, root: UNREAD });
      return leave;
    }
    const was: Root<T> = isFresh ? UNREAD : root;
    this.put({ ...fresh, root: { ...was, status: "loading", error: null } });
    const { question, measures, groupPageSize } = this.source;
    if (measures === undefined) return leave;
    // As many groups as were on screen: a search does not undo the person's «more groups».
    const limit = Math.max(groupPageSize, was.buckets.length + this.adding);
    this.adding = 0;
    // The groups in hand stay, as the rows of a collection that could not be read again do.
    const failed = (error: unknown) =>
      this.put({ root: { ...this.now.root, status: "failed", error } });
    this.ask<Bucket<T>>(
      "root",
      [],
      this.groupsQuestion(question, first, { limit }, true),
      (page) => {
        // Records answered to a grouped question are not groups: the list's failure, never a
        // table drawing piles without a count.
        if (!isGroupedAnswer(page)) return failed(new NotGrouped(this.source.key));
        const { groupsCount = null, count } = page;
        const buckets = readyToOpen(page.rows);
        const recordsCount = count?.value ?? null;
        this.put({
          root: { status: "ready", buckets, error: null, groupsCount, recordsCount },
        });
        this.arrived(buckets, []);
        this.startOpen(buckets);
      },
      failed,
    );
    return leave;
  }

  /** What arrived at a level, under `above`: each group learns its path, an open one reads what it
   *  holds again, and a closed one forgets it, what was on its way too — reopened later, it reads
   *  it fresh. */
  private arrived(buckets: readonly Bucket<T>[], above: readonly string[]): void {
    const closed: (readonly string[])[] = [];
    for (const bucket of buckets) {
      const path = [...above, groupKeyOf(bucket)];
      this.paths.set(bucket, path);
      if (this.now.opened.has(keyOf(path))) this.readHeld(bucket, "again");
      else closed.push(path);
    }
    const below = without(this.now.below, closed);
    const rows = without(this.now.rows, closed);
    if (below !== this.now.below || rows !== this.now.rows) this.put({ below, rows });
    for (const [tag, { path }] of this.awaited)
      if (closed.some((group) => within(path, group))) this.awaited.delete(tag);
  }

  /** The grouping it opens with opens its first `open` groups, the first time it arrives. */
  private startOpen(buckets: readonly Bucket<T>[]): void {
    const { groupBy, open } = this.source.opening;
    if (
      open <= 0 ||
      this.startedOpen === this.split ||
      this.split !== JSON.stringify(groupBy)
    )
      return;
    this.startedOpen = this.split;
    for (const bucket of buckets.slice(0, open)) this.open(bucket);
  }

  /** Reads what a group holds: its rows on the deepest level, the level below on any other. */
  private readHeld(bucket: Bucket<T>, mode: "first" | "again"): void {
    if (this.isDeepest(bucket)) this.readRows(bucket, mode);
    else this.readLevel(bucket, mode);
  }

  /** Reads the level below an open group: its first page of groups, the next, or again. */
  private readLevel(bucket: Bucket<T>, step: "first" | "more" | "again"): void {
    const path = this.pathOf(bucket);
    const key = keyOf(path);
    const tag = `level:${key}`;
    const level = this.now.levels[path.length];
    if (level === undefined || (step !== "again" && this.awaited.has(tag))) return;
    const { groupPageSize } = this.source;
    const had = this.now.below.get(key);
    const mode = had !== undefined && had.of !== bucket ? "again" : step;
    const inHand = had?.buckets.length ?? 0;
    const page =
      mode === "more"
        ? { limit: groupPageSize, offset: inHand }
        : { limit: mode === "again" ? Math.max(groupPageSize, inHand) : groupPageSize };
    const settled = { of: bucket, path, reading: false, error: null };
    const held = had ?? { ...settled, buckets: [], count: null };
    const failed = (error: unknown) => this.putLevel(key, { ...held, reading: false, error });
    this.putLevel(key, { ...held, reading: true, error: null });
    this.ask<Bucket<T>>(
      tag,
      path,
      this.groupsQuestion(bucket.criteria, level, page),
      ({ rows, groupsCount: count = null }) => {
        if (!areGroups(rows)) return failed(new NotGrouped(this.source.key));
        const arriving = readyToOpen<T>(rows);
        const buckets = mode === "more" ? [...held.buckets, ...arriving] : arriving;
        this.putLevel(key, { ...settled, buckets, count });
        this.arrived(arriving, path);
      },
      failed,
    );
  }

  /** Reads the rows of a group of the deepest level: its first page, the next, or again — on the
   *  page it was turned to, unless that page is gone (`isFromStart`). */
  private readRows(bucket: Bucket<T>, step: Mode, isFromStart = false): void {
    const path = this.pathOf(bucket);
    const key = keyOf(path);
    const tag = `rows:${key}`;
    if (step !== "again" && this.awaited.has(tag)) return;
    const { pageSize, maxRows } = this.source;
    const had = this.now.rows.get(key);
    const mode = had !== undefined && had.of !== bucket ? "again" : step;
    if ((mode === "more" || mode === "next") && (had?.after ?? null) === null) return;
    if (mode === "previous" && (had?.back ?? []).length === 0) return;
    // A write reads the groups again, and whoever confirms a row on the third page of one stays
    // there; another question has other pages.
    const stays =
      mode === "again" &&
      !isFromStart &&
      had !== undefined &&
      had.at !== null &&
      JSON.stringify(had.of.criteria) === JSON.stringify(bucket.criteria);
    const { place, cursor } = placeOf(mode, stays, had);
    // Read again, as many as were on screen: a search does not undo the person's «more».
    const limit =
      mode === "again"
        ? Math.min(maxRows, Math.max(pageSize, had?.rows.length ?? 0))
        : pageSize;
    const first = rowsQuestion(bucket, limit);
    const settled = { of: bucket, path, reading: false, error: null };
    const held = had ?? { ...settled, ...FIRST_PAGE, rows: [], after: null };
    if (had !== undefined) this.putRows(key, { ...had, reading: true, error: null });
    this.ask<T>(
      tag,
      path,
      cursor === null ? first : resumingFrom(first, cursor),
      ({ rows: arriving, cursor: after }) => {
        // The page it was on emptied: its records moved to another group.
        if (stays && arriving.length === 0) return this.readRows(bucket, "again", true);
        const rows = mode === "more" ? [...held.rows, ...arriving] : arriving;
        this.putRows(key, { ...settled, ...place, rows, after });
      },
      (error) => this.putRows(key, { ...held, reading: false, error }),
    );
  }

  /** Reads the first level's next page of groups, past those in hand. */
  private moreOfRoot(): void {
    const { levels, root } = this.now;
    const { question, groupPageSize } = this.source;
    const [first] = levels;
    if (first === undefined || root.status === "loading") return;
    const offset = root.buckets.length;
    if (!nextGroups(offset, root.groupsCount, groupPageSize)) return;
    // What failed may be the question of now: its next groups would follow the ones of another. They
    // are read with the ones in hand.
    if (root.status === "failed") {
      this.adding = groupPageSize;
      return this.reload();
    }
    this.put({ root: { ...root, status: "loading" } });
    this.ask<Bucket<T>>(
      "root",
      [],
      this.groupsQuestion(question, first, { limit: groupPageSize, offset }),
      ({ rows, groupsCount }) => {
        if (!areGroups(rows)) {
          const error = new NotGrouped(this.source.key);
          return this.put({ root: { ...root, status: "failed", error } });
        }
        const arriving = readyToOpen<T>(rows);
        this.put({
          root: {
            ...root,
            status: "ready",
            buckets: [...root.buckets, ...arriving],
            groupsCount: groupsCount ?? root.groupsCount,
          },
        });
        this.arrived(arriving, []);
      },
      (error) => this.put({ root: { ...root, status: "failed", error } }),
    );
  }

  // ── What a person does ─────────────────────────────────────────────────────────────────────

  /** Splits it by these levels; another reading starts with them. */
  group(levels: readonly Level[]): void {
    if (JSON.stringify(levels) === JSON.stringify(this.now.levels)) return;
    // What is on its way answers to the split of before.
    this.asking.abort();
    this.put({ levels, round: this.now.round + 1 });
  }

  /** Asks them again, and says so from that moment, as a collection does: whoever waits for the answer
   *  (the gesture that pulls a list down) would take the one in hand for it. */
  readonly reload = (): void => {
    const { levels, root, round } = this.now;
    this.put({
      round: round + 1,
      ...(levels.length === 0 ? {} : { root: { ...root, status: "loading", error: null } }),
    });
  };

  readonly open = (bucket: Bucket<T>): void => {
    // Every Wednesday is no question that reads rows: there is nothing to open it on.
    if (bucket.openable === false) return;
    const key = this.keyOf(bucket);
    const { opened, rows, below } = this.now;
    if (!opened.has(key)) this.put({ opened: new Set(opened).add(key) });
    // Read once; a reading that failed is tried again when the group is opened again.
    const read = (this.isDeepest(bucket) ? rows : below).get(key);
    if (read === undefined || (read.error ?? null) !== null) this.readHeld(bucket, "first");
  };

  readonly close = (bucket: Bucket<T>): void => {
    const opened = new Set(this.now.opened);
    if (opened.delete(this.keyOf(bucket))) this.put({ opened });
  };

  readonly toggle = (bucket: Bucket<T>): void => {
    if (this.now.opened.has(this.keyOf(bucket))) this.close(bucket);
    else this.open(bucket);
  };

  readonly moreGroups = (parent: Bucket<T> | null): void => {
    if (parent === null) return this.moreOfRoot();
    const level = this.now.below.get(this.keyOf(parent));
    if (level === undefined || level.reading) return;
    if (nextGroups(level.buckets.length, level.count, this.source.groupPageSize))
      this.readLevel(parent, "more");
  };

  readonly more = (bucket: Bucket<T>): void => {
    if (this.hasMore(bucket)) this.readRows(bucket, "more");
  };

  readonly page = (bucket: Bucket<T>, step: 1 | -1): void => {
    if (this.now.rows.get(this.keyOf(bucket))?.reading === false)
      this.readRows(bucket, step === 1 ? "next" : "previous");
  };
}
