import {
  type CollectionDefinition,
  type CollectionTree,
  firstLevelOf,
  type Ordering,
  orderingOf,
  rootKeyOf,
} from "@sincpro/client-framework/domains/collections/domain/collection";
import {
  CollectionCommandRunner,
  type CollectionNow,
} from "@sincpro/client-framework/domains/collections/services/commands";
import {
  readCollection,
  rowsInHand,
} from "@sincpro/client-framework/domains/collections/services/reads";
import { definedWhileDrawn } from "@sincpro/client-framework/domains/common/domain/ids";
import type {
  MetaStore,
  OperationTransport,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import {
  keyFieldOf,
  knownModelOf,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import type { ChangeFeed } from "@sincpro/client-framework/domains/server/entrypoints";
import {
  type Count,
  type Criteria,
  type Dropped,
  type Expression,
  type Filter,
  merge,
  type Meta,
  pack,
  type Page,
  plain,
  readFilter,
  Reading,
  type ReadingStatus,
  resumingFrom,
  searchOver,
  type Sort,
} from "@sincpro/criteria";

/**
 * A list on screen: searched, filtered, ordered and paged, and read again when something changes.
 *
 * Context: this was the inside of a hook — six pieces of state and fifteen refs that had to
 * agree with each other: the filter of now and the one of the render its button was drawn in, a
 * pause of typing that outlived both, a page that emptied, a question held while the groups answer
 * for it. criteria's `Reading` already owns the request (the stale answer dropped, the one in
 * flight aborted, the cursor); a session owns what is asked and when. Its state is one value
 * replaced whole (`snapshot`), and whoever draws it subscribes. Two things follow by construction:
 *
 *   - **another scope is another session** — the next customer, another record's payments —, that
 *     takes from the one before what the person narrows by, which is still in the bar, and nothing
 *     of what was read. Another collection takes not even that: it has other fields.
 *   - **a gesture starts from what is asked now**, never from the render that made its callback:
 *     two of them in one press both stand.
 *
 * No React here: `useCollection` opens it, says when to read, and draws it.
 */
export type CollectionSnapshot<T> = {
  /** What the person narrows it by. What is being typed is `text`. */
  narrowing: Narrowing<T>;
  /** What is in the search box: asked once the typing pauses (`narrowing.text`). */
  text: string;
  /** The scope under all of it, without a page. */
  question: Criteria<T>;
  /** The same without the pin and with every level of a tree. */
  searched: Criteria<T>;
  meta: Meta | null;
  rows: T[];
  count: Count | null;
  dropped: Dropped[];
  status: ReadingStatus;
  /** Why it could not be read the last time, or `null`. */
  error: unknown;
  hasMore: boolean;
  /** «Load more» reached its ceiling. */
  capped: boolean;
  page: PagePlace;
  /** The rows on screen are a tree's first level, not the whole set. */
  isFirstLevel: boolean;
};

/**
 * - `pages`: one page on screen at a time, walked by the server's own cursor (keyset — no
 *   `offset`, so page 4 000 costs what page 1 costs). The screen holds one page: a set of millions
 *   never freezes the screen. The default.
 * - `more`: «load more» appends — natural for short sets, a feed — up to `maxRows`; past it the
 *   list asks to narrow the search instead of growing the page until it freezes.
 */
export type Paging = "pages" | "more";

/** Where the page on screen is — `pages` mode. `from`/`to` count from 1. */
export type PagePlace = {
  index: number;
  size: number;
  from: number;
  to: number;
  hasPrevious: boolean;
  hasNext: boolean;
  /** The server's cursors that start each page up to this one (`null` is the first) — and
   *  the one that starts the next: what a record opened from here walks on (`trailOf`). */
  cursors: readonly (string | null)[];
  after: string | null;
};

export type Narrowing<T> = {
  /** What is searched for: what was typed, once the typing paused. */
  text: string;
  selection: Expression<T> | undefined;
  order: readonly Sort<T>[];
  /** Rows per page asked from the range; `undefined` is the collection's own. */
  size?: number;
  /** A cut pinned under the search (`pin`). */
  pinned?: Expression<T> | undefined;
  viewport?: Expression<T> | undefined;
  /** Another shape reads a tree's whole set (`ShownTree.show`). */
  flat?: boolean;
};

/** What is on screen of a collection: another one is another set, read from its first page. */
export type CollectionScope<T extends object> = {
  definition: CollectionDefinition<T>;
  /** What its search takes beside the criteria. */
  params: Readonly<Record<string, string>>;
  /** What it always asks, with its rows per page. */
  base: Criteria<T>;
  tree: CollectionTree | undefined;
};

/** What the screen hands it whatever it is of: each may change under a list that stays. */
export type CollectionMeans<T> = {
  /** Who carries a server's operations; none outside an application. */
  operations: OperationTransport | undefined;
  /** Who is told of a write of the application's own. */
  changes?: ChangeFeed | undefined;
  /** The most a command of it takes at once, when a server's operation is handed their keys. */
  commandLimit: number;
  paging: Paging;
  /** The most rows on screen, and in one page. */
  maxRows: number;
  /** The first page, read by the server that rendered the screen. */
  page: Page<T> | undefined;
};

type Opened<T extends object> = {
  scope: CollectionScope<T>;
  means: CollectionMeans<T>;
  metas: MetaStore;
  /** It opens grouped: its groups hold every level of a tree, which is read flat from the start. */
  isFlat: boolean;
  /** The one on screen before, whose scope is another. */
  after?: CollectionSession<T>;
};

/** What a gesture changes: what was read is the `Reading`'s. */
type Kept<T> = {
  narrowing: Narrowing<T>;
  text: string;
  meta: Meta | null;
  /** The cursor that opens each page walked so far — page 0 opens with none. */
  cursors: readonly (string | null)[];
  /** What another reading counted of the same set (`hold`); `undefined`: none does. */
  counted: Count | null | undefined;
};

/** How long typing has to pause before the search goes out. */
const TYPING_PAUSE = 200;

const FIRST_PAGE: readonly (string | null)[] = [null];

/** Whether the rows are a tree's first level: nothing looks for something in it. */
function showsTree<T>(by: Narrowing<T>): boolean {
  return (
    by.flat !== true &&
    by.text === "" &&
    by.selection === undefined &&
    by.pinned === undefined &&
    by.viewport === undefined
  );
}

/** What is asked of a collection under what a person narrows it by. */
function questionUnder<T extends object>(
  { base, tree }: CollectionScope<T>,
  by: Narrowing<T>,
  meta: Meta | null,
): Criteria<T> {
  let criteria = tree !== undefined && showsTree(by) ? firstLevelOf<T>(base, tree) : base;
  for (const selection of [
    searchOver<T>(meta, by.text),
    by.selection,
    by.viewport,
    by.pinned,
  ])
    if (selection !== undefined) criteria = merge<T>(criteria, { selection });
  if (by.order.length > 0) criteria = merge<T>(criteria, { order: [...by.order] });
  if (by.size !== undefined)
    criteria = { ...criteria, pagination: { ...criteria.pagination, limit: by.size } };
  return criteria;
}

/** A scope by its content: a screen writes it inline, new on every render. */
const keyOf = <T extends object>({
  definition,
  params,
  base,
  tree,
}: CollectionScope<T>): string =>
  JSON.stringify([definition.key, params, tree ?? null, pack(plain(base))]);

export class CollectionSession<T extends object> {
  private now: CollectionSnapshot<T>;
  private readonly listeners = new Set<() => void>();
  private scope: CollectionScope<T>;
  private readonly key: string;
  /** Whether it was drawn already, and not only asked for while drawing. */
  private isOnScreen = false;
  private readonly metas: MetaStore;
  private means: CollectionMeans<T>;
  /** What it is narrowed by before anybody touches it. */
  private readonly untouched: Narrowing<T>;
  private kept: Kept<T>;
  private readonly reading: Reading<T>;
  /** The reading as it was last drawn: an answer is what turns it `ready`. */
  private status: ReadingStatus;
  private typing: ReturnType<typeof setTimeout> | undefined;
  /** Another reading answers for the set: what would be asked is only marked, and asked once when
   *  the hold ends. */
  private isHeld: boolean;
  private isStale: boolean;
  /** Searched before the model was known: the text had no template to fill, so it asked nothing. */
  private isUnfiltered: boolean;
  /** Something of it was written since it was last asked. */
  private isOutdated = false;
  /** Whether what was asked last is a tree's first level, and whether the rows on screen are. */
  private asksFirstLevel: boolean;
  private holdsFirstLevel: boolean;
  /** «Load more» read again: as many rows as were on screen, never back to the first page. */
  private rowsAgain = 0;
  /** What is done to the ones chosen of it. */
  readonly commands = new CollectionCommandRunner<T>(
    () => this.forCommands(),
    () => this.reload(),
  );

  constructor({ scope, means, metas, isFlat, after }: Opened<T>) {
    const { definition } = scope;
    this.scope = scope;
    this.key = keyOf(scope);
    this.means = means;
    this.metas = metas;
    this.untouched = after?.untouched ?? {
      text: "",
      selection: undefined,
      order: [],
      ...(isFlat ? { flat: true } : {}),
    };
    // What the person narrows by is still in the bar: of another collection, it means nothing.
    const isSame =
      after !== undefined && rootKeyOf(after.scope.definition) === rootKeyOf(definition);
    const same = isSame ? after.kept : undefined;
    const narrowing = same?.narrowing ?? this.untouched;
    // A page read for another scope is not this one's; nor for what is narrowed here.
    const start = this.questionOf(narrowing, null);
    const isFirst = pack(plain(start)) === pack(plain(this.questionOf(this.untouched, null)));
    const brought =
      after === undefined || (means.page !== after.means.page && isFirst)
        ? means.page
        : undefined;
    // Rows in hand answer at once: nothing is waited for, on a server either.
    const held = rowsInHand(definition);
    const described = brought?.meta ?? held?.meta;
    if (described) metas.set(rootKeyOf(definition), described);
    const meta = described ?? same?.meta ?? this.known() ?? null;
    const page = brought ?? held?.page(this.questionOf(narrowing, meta));
    this.kept = {
      narrowing,
      text: same?.text ?? "",
      meta,
      cursors: FIRST_PAGE,
      counted: after?.kept.counted,
    };
    this.isHeld = after?.isHeld ?? false;
    this.isStale = after?.isStale ?? false;
    this.isUnfiltered = meta === null && narrowing.text !== "";
    this.asksFirstLevel = showsTree(narrowing);
    // Before the first answer there is no row that is not of it.
    this.holdsFirstLevel = page === undefined || this.asksFirstLevel;
    this.reading = new Reading<T>(
      { read: (criteria, signal) => this.fetch(criteria, signal) },
      this.questionOf(narrowing, meta),
      page === undefined ? {} : { page },
    );
    this.status = this.reading.status;
    this.now = this.drawn();
  }

  /** What its commands are run on, now: under the record it hangs from, when it hangs from one. */
  private forCommands(): CollectionNow<T> {
    const { definition, params } = this.scope;
    const { operations, changes, commandLimit } = this.means;
    const meta = this.known();
    const identity = keyFieldOf(meta ?? definition);
    return {
      definition,
      call: { operations, changes, params, meta, identity, limit: commandLimit },
    };
  }

  /** Its structure, as the screens know it. */
  private known(): Meta | undefined {
    const { definition } = this.scope;
    return knownModelOf(this.metas, { key: rootKeyOf(definition), meta: definition.meta });
  }

  private questionOf(narrowing: Narrowing<T>, meta: Meta | null): Criteria<T> {
    return questionUnder(this.scope, narrowing, meta);
  }

  /** Asked with what is known when it leaves: a session renewed, a model a face brought later. */
  private fetch(criteria: Criteria<T>, signal: AbortSignal | undefined): Promise<Page<T>> {
    const { definition, params } = this.scope;
    const limit = Math.max(criteria.pagination?.limit ?? 0, this.rowsAgain);
    const question =
      this.rowsAgain === 0
        ? criteria
        : { ...criteria, pagination: { ...criteria.pagination, limit } };
    return readCollection<T>(definition, question, {
      signal,
      params,
      operations: this.means.operations,
      meta: this.known() ?? null,
    });
  }

  // ── What is on screen ──────────────────────────────────────────────────────────────────────

  readonly snapshot = (): CollectionSnapshot<T> => this.now;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private get size(): number {
    return this.kept.narrowing.size ?? this.scope.base.pagination?.limit ?? 50;
  }

  private drawn(before?: CollectionSnapshot<T>): CollectionSnapshot<T> {
    const { narrowing, text, meta, cursors, counted } = this.kept;
    const { paging, maxRows } = this.means;
    const { rows, cursor, count, dropped, status, error, more } = this.reading.snapshot();
    // Asked by content all over the screen: the same object while it is the same question.
    const { question, searched } =
      before?.narrowing === narrowing && before.meta === meta
        ? before
        : {
            question: this.questionOf(narrowing, meta),
            searched: this.questionOf({ ...narrowing, pinned: undefined, flat: true }, meta),
          };
    const { size } = this;
    const index = cursors.length - 1;
    const isPaged = paging === "pages";
    const capped = !isPaged && rows.length >= maxRows;
    return {
      narrowing,
      text,
      question,
      searched,
      meta,
      rows,
      count: counted === undefined ? count : counted,
      dropped,
      status,
      error: error ?? null,
      hasMore: !isPaged && more && !capped,
      capped,
      page: {
        index,
        size,
        from: rows.length === 0 ? 0 : index * size + 1,
        to: index * size + rows.length,
        hasPrevious: isPaged && index > 0,
        hasNext: isPaged && cursor !== null,
        cursors,
        after: cursor,
      },
      isFirstLevel: showsTree(narrowing) && this.holdsFirstLevel,
    };
  }

  private put(change: Partial<Kept<T>> = {}): void {
    this.kept = { ...this.kept, ...change };
    this.now = this.drawn(this.now);
    for (const listener of [...this.listeners]) listener();
  }

  /** Whether the screen still asks for this one. Asked for another definition before it was ever on
   *  screen, they are written while drawing. */
  isOf(scope: CollectionScope<T>): boolean {
    const { key, name } = scope.definition;
    if (!this.isOnScreen && this.scope.definition.key !== key)
      throw definedWhileDrawn("defineCollection", name);
    return this.key === keyOf(scope);
  }

  /** What the screen hands it now. Rows in hand that are others are read again: the same question,
   *  on the same page. */
  given(means: CollectionMeans<T>, definition: CollectionDefinition<T>): void {
    const { paging, maxRows } = this.means;
    const { rows } = this.scope.definition;
    this.isOnScreen = true;
    this.means = means;
    this.scope = { ...this.scope, definition };
    if (means.paging !== paging || means.maxRows !== maxRows) this.put();
    if (definition.rows !== rows) this.reload();
  }

  // ── Reading ────────────────────────────────────────────────────────────────────────────────

  /** A screen draws it, until what this answers is called: it is read from its first page, unless
   *  the server that rendered the screen already did. */
  attend(): () => void {
    const leave = this.reading.subscribe(() => this.moved());
    void this.reading.load();
    // Typed under the scope of before, and not asked yet.
    if (this.kept.text !== this.kept.narrowing.text) this.pause();
    return () => {
      leave();
      clearTimeout(this.typing);
      this.reading.reset();
      this.status = this.reading.status;
    };
  }

  /** The reading moved: it was asked, it answered, or it failed. */
  private moved(): void {
    const { status, meta, rows } = this.reading.snapshot();
    const isAnswered = status === "ready" && this.status !== "ready";
    this.status = status;
    if (!isAnswered) return this.put();
    this.holdsFirstLevel = this.asksFirstLevel;
    if (meta !== null && meta !== this.kept.meta) {
      this.metas.set(rootKeyOf(this.scope.definition), meta);
      this.kept = { ...this.kept, meta };
      if (this.isUnfiltered) return this.ask();
    }
    // The page on screen emptied — its last records were archived, or moved to another stage —:
    // the one before it, never «nothing here» over a set that has records.
    const { cursors } = this.kept;
    if (this.means.paging === "pages" && cursors.length > 1 && rows.length === 0)
      return this.turn(cursors.slice(0, -1));
    this.put();
  }

  /** The model, when it comes from elsewhere — a face that brought it — after the list opened.
   *  What was typed before it is asked again: it is never lost to a slow first answer. */
  learn(meta: Meta): void {
    if (this.kept.meta !== null) return;
    this.put({ meta });
    if (this.isUnfiltered) this.ask();
  }

  /** Asks what is narrowed now, from its first page: a cursor belongs to one order and one
   *  filter. */
  private ask(): void {
    this.put({ cursors: FIRST_PAGE });
    const { narrowing, meta } = this.kept;
    this.isUnfiltered = meta === null && narrowing.text !== "";
    if (this.isHeld) {
      this.isStale = true;
      return;
    }
    this.asksFirstLevel = showsTree(narrowing);
    this.isOutdated = false;
    void this.reading.refine(this.now.question);
  }

  private turn(cursors: readonly (string | null)[]): void {
    this.put({ cursors });
    this.isOutdated = false;
    void this.reading.refine(resumingFrom(this.now.question, cursors.at(-1) ?? null));
  }

  /** The same question read again, its page kept: «load more», with as many rows as there were
   *  and `adding`. */
  private readAgain(adding = 0): void {
    const { paging, maxRows } = this.means;
    if (paging === "more") this.rowsAgain = Math.min(maxRows, this.now.rows.length + adding);
    this.isOutdated = false;
    // It leaves at once, with the rows asked again.
    void this.reading.reload();
    this.rowsAgain = 0;
  }

  /** Reads it again, on the page it is on. Held, nobody draws its rows: they are read once it is let
   *  go. */
  reload(): void {
    if (this.isHeld) this.isStale = true;
    else this.readAgain();
  }

  /** Something of it was written, whoever did: what is on screen is of before. */
  outdate(): void {
    this.isOutdated = true;
  }

  /** Reads it again if something of it was written since it was last asked: whoever wrote it may have
   *  asked for it already. */
  catchUp(): void {
    if (this.isOutdated) this.reload();
  }

  /** Stops reading its rows while another reading answers for the same set, and counts it. */
  hold(on: boolean, counted: Count | null = null): void {
    const apart = on ? counted : undefined;
    if (apart !== this.kept.counted) this.put({ counted: apart });
    if (this.isHeld === on) return;
    this.isHeld = on;
    if (on || !this.isStale) return;
    this.isStale = false;
    this.ask();
  }

  // ── Narrowing ──────────────────────────────────────────────────────────────────────────────

  /** Changes what is asked. What was typed goes with it: it does not wait for its pause. */
  private narrow(change: Partial<Narrowing<T>>): void {
    clearTimeout(this.typing);
    const { narrowing, text } = this.kept;
    this.kept = { ...this.kept, narrowing: { ...narrowing, text, ...change } };
    this.ask();
  }

  private pause(): void {
    clearTimeout(this.typing);
    this.typing = setTimeout(() => this.narrow({}), TYPING_PAUSE);
  }

  /** The question changes when the typing pauses, and with it everything that asks it: the rows,
   *  the groups, the stages. Changed at every key, each letter was a count over the whole set. */
  search(text: string, options?: { now?: boolean }): void {
    if (text !== this.kept.text) this.put({ text });
    if (options?.now === true) this.narrow({});
    else this.pause();
  }

  filter(selection: Filter<T> | undefined): void {
    this.narrow({ selection: selection && readFilter<T>(selection) });
  }

  orderBy(order: Ordering<T> | null): void {
    this.narrow({ order: orderingOf<T>(order) });
  }

  pin(cut: Filter<T> | undefined): void {
    this.narrow({ pinned: cut && readFilter<T>(cut) });
  }

  setViewport(shown: Filter<T> | undefined): void {
    const viewport = shown && readFilter<T>(shown);
    if (JSON.stringify(viewport) !== JSON.stringify(this.kept.narrowing.viewport))
      this.narrow({ viewport });
  }

  /** Whether a tree is drawn as one: `false`, another shape reads its whole set. */
  showTree(on: boolean): void {
    if ((this.kept.narrowing.flat !== true) !== on) this.narrow({ flat: !on });
  }

  // ── Paging ─────────────────────────────────────────────────────────────────────────────────

  more(): void {
    const { capped, status } = this.now;
    if (this.means.paging !== "more" || capped) return;
    // The rows on screen could not be read again: a page added under them would say `ready` over
    // rows that may be gone. They are read with it.
    if (status === "failed") this.readAgain(this.size);
    else void this.reading.more();
  }

  next(): void {
    const { hasNext, cursors, after } = this.now.page;
    if (hasNext) this.turn([...cursors, after]);
  }

  previous(): void {
    const { hasPrevious, cursors } = this.now.page;
    if (hasPrevious) this.turn(cursors.slice(0, -1));
  }

  resize(size: number): void {
    const rows = Math.min(this.means.maxRows, Math.max(1, Math.floor(size)));
    if (Number.isFinite(rows) && rows !== this.size) this.narrow({ size: rows });
  }
}
