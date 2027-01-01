"use client";

import type {
  EntityOperations,
  OperationsWith,
  OperationTransport,
  Records,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import { knownModelOf } from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  isList,
  type ListDefinition,
  listingAsk,
  type ListingMeans,
  type ListingScope,
  ListingSession,
  type ListTree,
  type Paging,
} from "@sincpro/client-framework/domains/listings/entrypoints";
import type { PagePlace } from "@sincpro/client-framework/domains/listings/entrypoints/internal";
import { treeOf } from "@sincpro/client-framework/domains/listings/entrypoints/internal";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useListScope } from "@sincpro/client-framework/domains/screens/infrastructure/scope";
import { useWrites } from "@sincpro/client-framework/domains/screens/infrastructure/use-writes";
import { readPage } from "@sincpro/client-framework/domains/server/entrypoints";
import type {
  AnyRecord,
  Count,
  Criteria,
  Dropped,
  Expression,
  Meta,
  Page,
  ReadingStatus,
  Sort,
} from "@sincpro/criteria";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

/** The records of an entity as a list has them now, and the gestures that ask for others. */
export type Listing<T, O extends EntityOperations = EntityOperations> = {
  /** Its entity, with the Commands its operations type: what `useRowCommands` checks. */
  entity: Records<T & AnyRecord, O & OperationsWith<"search">>;
  /** The named list it reads, when it was handed one (`defineList`): what is drawn
   *  by default — its columns, filters, faces, title — and how `useGroups` starts. */
  definition?: ListDefinition<T & AnyRecord>;
  /** What its search takes beside the criteria — the record it lives under (`{ tenant_id }`). */
  input: Readonly<Record<string, string>>;
  /**
   * The question on screen — scope, search, filter and order — without a page: what a grouping
   * of the same set asks with (`useGroups`), so groups and rows never disagree. What is being
   * typed is in it once the typing pauses, as it is in the rows.
   */
  question: Criteria<T>;
  rows: T[];
  meta: Meta | null;
  count: Count | null;
  dropped: Dropped[];
  status: ReadingStatus;
  error: unknown;
  hasMore: boolean;
  locale: string | undefined;
  more: () => void;
  reload: () => void;
  /** What was typed in the search box. */
  text: string;
  /** It was typed since the last pause: the rows still answer what was in the box before. */
  isTyping: boolean;
  /** Debounced: a request per pause, not per keystroke. `now` asks at once — an explicit
   *  Enter does not wait for a pause. */
  search: (text: string, options?: { now?: boolean }) => void;
  /** What the search bar put, as criteria's `selection`; `undefined` is nothing. */
  selection: Expression<T> | undefined;
  filter: (selection: Expression<T> | undefined) => void;
  /** The order the server was asked for, by one field then the next; empty is the entity's own
   *  default. */
  order: readonly Sort[];
  /** One field, several (`[{ field: "state" }, { field: "amount_total", descending: true }]`),
   *  or `null` / `[]` for the entity's default — always a question to the server. */
  orderBy: (order: Sort | readonly Sort[] | null) => void;
  /** How the set is walked: a page at a time, or «load more» up to a ceiling. */
  paging: Paging;
  /** Where the page on screen is — `pages` mode. `from`/`to` count from 1. */
  page: PagePlace;
  next: () => void;
  prev: () => void;
  /** Rows per page from now on — the page's range, touched and typed. Another size is another
   *  question: it starts on the first page, its search, filter and order kept. Between 1 and
   *  `maxRows`: a page is what the screen holds, and a size past that is the frozen screen
   *  `pages` exists to avoid. */
  resize: (size: number) => void;
  /** `more` mode reached its ceiling: refine the search instead of loading on. */
  capped: boolean;
  /**
   * Stops reading its rows while another reading answers for the same set — the list grouped
   * (`useGroups` asks the groups, and each group its own rows): `hold(true)`. The question on
   * screen keeps following the search, the filter and the order, so the groups ask the right
   * one; `hold(false)` reads it once, if it changed meanwhile.
   *
   * Context: grouped, the list kept asking its ungrouped page under the groups on every
   * narrowing — a request whose answer nobody drew.
   *
   * `counted`: how many records the other reading found, which is this listing's `count` until
   * the hold ends. Its own is of the last question it read, and «choose the 187 that match» said
   * it over a search that matched 12.
   */
  hold: (on: boolean, counted?: Count | null) => void;
  /**
   * A cut pinned under the search — a list's figure pressed («Pendientes»), a quick filter —:
   * ANDed with whatever the search bar puts, which never replaces it, and dropped with
   * `pin(undefined)`. The bar keeps its own chips; a pin is the screen's, not the bar's.
   *
   * Context: a figure that narrows used to call `filter`, and the bar's next chip wrote over it
   * — the list no longer said what the figure said. Optional, so a listing a screen builds by
   * hand (a story's, a test's) still type-checks.
   */
  pinned?: Expression<T> | undefined;
  /** A transient condition owned by a presentation, independent of the search and pin. */
  setViewport?: (selection: Expression<T> | undefined) => void;
  viewport?: Expression<T>;
  pin?: (cut: Expression<T> | undefined) => void;
  /** The question on screen without the pin: what a figure counts, so pressing one does not
   *  change what the others say. Of a tree, every level of it. */
  searched?: Criteria<T>;
  /** Its records hang from one another (`ListingOptions.tree`): how, and whether the rows are
   *  the first level now (`useTree` reads what hangs from each). */
  tree?: ListingTree;
};

/**
 * - `isShown`: the rows on screen are the first level. They are the whole set, flat, while it is
 *   searched, filtered or cut by a figure — what was looked for may hang from anywhere —, or
 *   while another shape reads it (`show(false)`: groups, a calendar). Asked for again, the flat
 *   rows are still on screen until the first level answers, and they are no tree.
 */
export type ListingTree = ListTree & {
  isShown: boolean;
  show: (on: boolean) => void;
};

/** What a list always asks, how it is paged, and what it starts with. */
export type ListingOptions<T> = {
  /** The route's own parameters: `{ tenant_id: "acme" }` → `/projects?tenant_id=acme`. */
  params?: Readonly<Record<string, string>>;
  /** What this list always asks — a scope. Search, filter and order AND it. */
  criteria?: Criteria<T>;
  paging?: Paging;
  /** Rows per page (or per «load more»). 50 by default; the server's own default too. */
  pageSize?: number;
  /** `more` mode: the most rows ever on screen. 500 by default. */
  maxRows?: number;
  /**
   * Its records hang from one another, by this field: `"parent_id"`, or with the field that says
   * which ones hold others (`{ parent: "parent_id", holds: "children_count" }`). The rows are then
   * the first level — counted, ordered and paged as any list — and `useTree` reads what hangs
   * from each as it opens. A named list says its own; `false` reads it flat. Under a screen's cut
   * (`ListScopeProvider`, a chooser) it is always flat: what the cut leaves may hang from a record
   * it does not, and nobody would find it.
   */
  tree?: string | ListTree | false;
  /**
   * The first page already read — on the server, by `readListing` with this same list and
   * these same options. The listing starts `ready` with it, renders its rows there, and in the
   * browser keeps it instead of asking again. Without it, the listing reads on mount (a SPA).
   */
  page?: Page<T>;
};

/** What a person does with a list: the same functions for as long as it is drawn, over whatever
 *  it is of by then. */
function gesturesOf<T extends AnyRecord>(onScreen: () => ListingSession<T>) {
  return {
    // Written out: a button hands `reload` its event.
    reload: () => onScreen().reload(),
    more: () => onScreen().more(),
    next: () => onScreen().next(),
    prev: () => onScreen().prev(),
    resize: (size: number) => onScreen().resize(size),
    search: (text: string, options?: { now?: boolean }) => onScreen().search(text, options),
    filter: (selection: Expression<T> | undefined) => onScreen().filter(selection),
    orderBy: (order: Sort | readonly Sort[] | null) => onScreen().orderBy(order),
    pin: (cut: Expression<T> | undefined) => onScreen().pin(cut),
    setViewport: (selection: Expression<T> | undefined) => onScreen().setViewport(selection),
    hold: (on: boolean, counted?: Count | null) => onScreen().hold(on, counted),
    showTree: (on: boolean) => onScreen().showTree(on),
  };
}

/**
 * N records of an entity, live: what a list draws and the gestures that drive it.
 *
 * Context: `useReading` from `@sincpro/criteria-react` already owns the hard rules — the
 * definition asked for once, the stale answer dropped, the cursor never seen. What a screen
 * still wrote by hand around it (forge's `listState`, `More`, the search box, the order) is
 * the same on every list, so it lives here. Three things narrow the reading, and they AND:
 *
 *     search(text)   the entity's own search template (`meta.search`), as the server fills it
 *     filter(where)  what a search bar or a criteria builder put — any depth of all/any/negate
 *     orderBy(sort)  the order — one field or several —, asked of the SERVER: a page sorted
 *                    locally lies about page two
 *
 * All three refine the same reading instead of starting another. It holds state and draws
 * nothing: a list already made draws it, and a screen that needs another shape draws it itself.
 */
export function useListing<
  T extends AnyRecord,
  O extends OperationsWith<"search"> = OperationsWith<"search">,
>(given: Records<T, O> | ListDefinition<T>, own: ListingOptions<T> = {}): Listing<T, O> {
  const { operations, locale, metas, context } = useGlobalContext();
  // A named list is its entity under a fixed scope: the scope ANDs under the caller's own.
  const definition = isList(given) ? given : undefined;
  // A named list's entity has no typed Commands of its own: the default, as `O` then is.
  const entity = (definition?.entity ?? given) as Records<T, O>;
  // The screen's cut for this entity (a chooser's, `ListScopeProvider`) ANDs like a scope.
  const cut = useListScope<T>(entity.key);
  // The first page's question — the list's scope, the cut, the caller's criteria, the page
  // size —: the same `readListing` asks on a server, so a page read there is this one.
  const { input, criteria: base } = listingAsk(given, own, cut);
  const tree = cut === undefined ? treeOf(own.tree ?? definition?.tree) : undefined;
  const scope: ListingScope<T> = { entity, input, base, tree };
  const { paging = "pages", maxRows = 500, page } = own;
  const means: ListingMeans<T> = { operations, paging, maxRows, page };
  const isFlat = (definition?.groupBy ?? []).length > 0;

  const [held, setSession] = useState(
    () => new ListingSession<T>({ scope, means, metas, isFlat }),
  );
  // While rendering, as React asks for a state that follows a prop: an effect would draw the rows
  // of the one before under the new scope first.
  let session = held;
  if (!held.isOf(scope)) {
    session = new ListingSession<T>({ scope, means, metas, isFlat, after: held });
    setSession(session);
  }
  const now = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  const onScreen = useRef(session);
  const [gestures] = useState(() => gesturesOf(() => onScreen.current));
  const known = knownModelOf(metas, entity);
  useLayoutEffect(() => {
    onScreen.current = session;
    session.given({ operations, paging, maxRows, page });
    if (known !== undefined) session.learn(known);
  }, [session, operations, paging, maxRows, page, known]);
  useEffect(() => session.attend(), [session]);

  // Another company (the process's context changed), a session renewed (other operations), or a
  // write to what it lists — anyone's: a save, a use case, a panel beside —: the same question
  // read again, its filter, order and page kept, never a reading started over.
  const writes = useWrites(entity);
  const askedFor = useRef({ context, writes, operations });
  useEffect(() => {
    const last = askedFor.current;
    if (last.context === context && last.writes === writes && last.operations === operations)
      return;
    askedFor.current = { context, writes, operations };
    onScreen.current.refresh();
  }, [context, writes, operations]);

  const { narrowing, text, isFirstLevel, ...drawn } = now;
  const { showTree, ...driven } = gestures;
  return {
    entity,
    definition,
    input,
    locale,
    paging,
    ...drawn,
    text,
    isTyping: text !== narrowing.text,
    selection: narrowing.selection,
    order: narrowing.order,
    pinned: narrowing.pinned,
    viewport: narrowing.viewport,
    ...(tree === undefined
      ? {}
      : { tree: { ...tree, isShown: isFirstLevel, show: showTree } }),
    ...driven,
  };
}

/**
 * How a reading beside a listing — its groups, its pivot — asks the same set: the listing's
 * entity through its `search`, beside the listing's input, with its definition.
 */
export function readerOf<T extends AnyRecord>(
  operations: OperationTransport,
  listing: Pick<Listing<T>, "entity" | "input" | "meta">,
): <R = T>(criteria: Criteria<R>, signal?: AbortSignal) => Promise<Page<R>> {
  return <R = T>(criteria: Criteria<R>, signal?: AbortSignal) =>
    readPage(operations, listing.entity, criteria as never, {
      input: listing.input,
      meta: listing.meta,
      signal,
    }) as Promise<Page<R>>;
}

/** A text that names what a listing reads — its entity and its input —, for an effect's deps. */
export function listingKeyOf(listing: Pick<Listing<unknown>, "entity" | "input">): string {
  return `${listing.entity.key} ${JSON.stringify(listing.input)}`;
}
