"use client";

import {
  type Asking,
  type CollectionCommands,
  type CollectionDefinition,
  type CollectionMeans,
  type CollectionQuestion,
  type CollectionScope,
  CollectionSession,
  type CollectionTree,
  defineCollection,
  firstQuestion,
  isCollectionDefinition,
  type Ordering,
  type Paging,
  readCollection,
} from "@sincpro/client-framework/domains/collections/entrypoints";
import {
  type PagePlace,
  rootKeyOf,
  treeOf,
} from "@sincpro/client-framework/domains/collections/entrypoints/internal";
import { definitionKey } from "@sincpro/client-framework/domains/common/domain/ids";
import {
  changeNamesOf,
  type MetaOf,
  type SummaryFields,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import {
  type FieldName,
  knownModelOf,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useListScope } from "@sincpro/client-framework/domains/screens/infrastructure/scope";
import { useLatest } from "@sincpro/client-framework/domains/screens/infrastructure/use-latest";
import { useSameRows } from "@sincpro/client-framework/domains/screens/infrastructure/use-same-rows";
import { useWrites } from "@sincpro/client-framework/domains/screens/infrastructure/use-writes";
import {
  type CollectionCommandStates,
  useCollectionCommands,
} from "@sincpro/client-framework/domains/screens/services/bound-commands";
import { BATCH_LIMIT } from "@sincpro/client-framework/domains/screens/services/use-batch";
import type {
  AnyRecord,
  Count,
  Criteria,
  Dropped,
  Expression,
  Filter,
  Meta,
  Page,
  ReadingStatus,
  Sort,
  Source,
} from "@sincpro/criteria";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

/**
 * Many data on screen, and everything a person does with them: what `useCollection` answers.
 *
 * It is what a list, a table, a board, a pivot or a picker is handed, whatever draws it and whoever
 * has the rows.
 */
export type Collection<T extends object = AnyRecord, Commands = CollectionCommands> = {
  /** What it is of, and who answers it. */
  definition: CollectionDefinition<T, Commands>;
  /** What its search takes beside the criteria — the record it lives under (`{ tenant_id }`). */
  params: Readonly<Record<string, string>>;
  /**
   * The question on screen — scope, search, filter and order — without a page: what a grouping
   * of the same set asks with (`useGroups`), so groups and rows never disagree. What is being
   * typed is in it once the typing pauses, as it is in the rows.
   */
  question: Criteria<T>;
  rows: T[];
  /** Its structure: the one it was defined with, or the one its answer brought. */
  meta: Meta | null;
  count: Count | null;
  dropped: Dropped[];
  status: ReadingStatus;
  /** Why it could not be read the last time, or `null`: the rows in hand stay. */
  error: unknown;
  hasMore: boolean;
  locale: string | undefined;
  more: () => void;
  /** Reads it again, on the page it is on: the rows on screen stay until the answer. */
  reload: () => void;
  /** What may be done with the ones chosen, each by its name:
   *  `collection.commands.remind.run(chosen.selection, { text })`. They are taken together, as one
   *  use case; done or refused, the collection is read again. */
  commands: CollectionCommandStates<Commands, T>;
  /** Asks it something else, under what it always asks and apart from what is on screen: a page of its
   *  rows, or of the groups a grouped question makes. It is another function when what it reads of is
   *  another. */
  read: <Row = T>(criteria: Asking<NoInfer<Row>>, signal?: AbortSignal) => Promise<Page<Row>>;
  /** What was typed in the search box. */
  text: string;
  /** It was typed since the last pause: the rows still answer what was in the box before. */
  isTyping: boolean;
  /** Debounced: a request per pause, not per keystroke. `now` asks at once — an explicit
   *  Enter does not wait for a pause. */
  search: (text: string, options?: { now?: boolean }) => void;
  /** What the search bar put, as criteria's `selection`; `undefined` is nothing. */
  selection: Expression<T> | undefined;
  /** By a condition — `["state", "=", "open"]` —, or by several put together (`selection.any`);
   *  `undefined` is all of them. */
  filter: (selection: Filter<T> | undefined) => void;
  /** The order a person asked for, by one field then the next; empty is the one it opens in. */
  order: readonly Sort<T>[];
  /** By one field — `"-amount"` —, by several — `["state", "-amount"]` —, or `null` / `[]` for the
   *  one it opens in: always a question to whoever has the rows. */
  orderBy: (order: Ordering<T> | null) => void;
  /** How the set is walked: a page at a time, or «load more» up to a ceiling. */
  paging: Paging;
  /** Where the page on screen is — `pages` mode. `from`/`to` count from 1. */
  page: PagePlace;
  next: () => void;
  previous: () => void;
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
   * `counted`: how many rows the other reading found, which is this one's `count` until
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
   * — the list no longer said what the figure said. Optional, so one a screen builds by
   * hand (a story's, a test's) still type-checks.
   */
  pinned?: Expression<T> | undefined;
  /** What the drawing itself leaves out — the week of a calendar, the part of a map on screen —,
   *  written as any condition, apart from the search and the pin. */
  setViewport?: (selection: Filter<T> | undefined) => void;
  viewport?: Expression<T> | undefined;
  pin?: (cut: Filter<T> | undefined) => void;
  /** The question on screen without the pin: what a figure counts, so pressing one does not
   *  change what the others say. Of a tree, every level of it. */
  searched?: Criteria<T>;
  /** Its rows hang from one another (`tree`): how, and whether the ones on screen are the first
   *  level now (`useTree` reads what hangs from each). */
  tree?: ShownTree;
};

/**
 * - `isShown`: the rows on screen are the first level. They are the whole set, flat, while it is
 *   searched, filtered or cut by a figure — what was looked for may hang from anywhere —, or
 *   while another shape reads it (`show(false)`: groups, a calendar). Asked for again, the flat
 *   rows are still on screen until the first level answers, and they are no tree.
 */
export type ShownTree = CollectionTree & {
  isShown: boolean;
  show: (on: boolean) => void;
};

/** What is asked of a collection here, how it is paged, and what it starts with. */
export type CollectionOptions<T extends object> = CollectionQuestion<T> & {
  /** The structure of rows in hand or of a source: a collection already defined says its own. */
  meta?: MetaOf<T> | undefined;
  /** The field that tells one row from another, when there is no `meta` to say it. */
  identity?: Extract<keyof T, string> | undefined;
  /** Which fields are a row's description, state, picture… when not the conventional ones. */
  summary?: SummaryFields<FieldName<T>> | undefined;
  paging?: Paging | undefined;
  /** `more` mode: the most rows ever on screen. 500 by default. */
  maxRows?: number | undefined;
  /**
   * The first page already read — on the server, by `readFirstPage` with this same collection and
   * these same options. It starts `ready` with it, renders its rows there, and in the browser
   * keeps it instead of asking again. Without it, it reads on mount (a SPA).
   */
  page?: Page<T> | undefined;
};

/** What a collection is opened from: its rows, whatever answers them, or one already defined. */
export type CollectionFrom<T extends object, Commands = CollectionCommands> =
  readonly T[] | Source<T> | CollectionDefinition<T, Commands>;

const NO_ROWS: readonly never[] = [];

const isRows = <T extends object>(given: CollectionFrom<T>): given is readonly T[] =>
  Array.isArray(given);

/**
 * What a collection is opened from, as a collection: itself when it is one, and over rows or a source
 * — which another draw may bring — one and the same for as long as it is drawn.
 *
 *     const countries = useDefinition([{ id: "bo", name: "Bolivia" }, …]);
 *     const name = useNameOf(countries, "bo");
 */
export function useDefinition<T extends object>(
  from: CollectionFrom<T>,
  {
    meta,
    identity,
    summary,
  }: Pick<CollectionOptions<T>, "meta" | "identity" | "summary"> = {},
): CollectionDefinition<T> {
  const [key] = useState(() => definitionKey("collection"));
  const rows = useSameRows(isRows(from) ? from : NO_ROWS);
  const given = isRows(from) ? rows : from;
  return useMemo(() => {
    if (isCollectionDefinition(given)) return given;
    const described = { key, meta, identity, summary };
    return isRows(given)
      ? defineCollection<T, CollectionDefinition["commands"]>({ ...described, rows: given })
      : defineCollection<T, CollectionDefinition["commands"]>({
          ...described,
          source: given,
        });
  }, [given, key, meta, identity, summary]);
}

type Row = AnyRecord;

/** What a person does with a list: the same functions for as long as it is drawn, over whatever
 *  it is of by then. */
function gesturesOf(onScreen: () => CollectionSession<Row>) {
  return {
    // Written out: a button hands `reload` its event.
    reload: () => onScreen().reload(),
    more: () => onScreen().more(),
    next: () => onScreen().next(),
    previous: () => onScreen().previous(),
    resize: (size: number) => onScreen().resize(size),
    search: (text: string, options?: { now?: boolean }) => onScreen().search(text, options),
    filter: (selection: Filter | undefined) => onScreen().filter(selection),
    orderBy: (order: Ordering<Row> | null) => onScreen().orderBy(order),
    pin: (cut: Filter | undefined) => onScreen().pin(cut),
    setViewport: (selection: Filter | undefined) => onScreen().setViewport(selection),
    hold: (on: boolean, counted?: Count | null) => onScreen().hold(on, counted),
    showTree: (on: boolean) => onScreen().showTree(on),
  };
}

/**
 * Many data, live: what a list draws and the gestures that drive it. Of rows in hand, of whatever
 * answers a criteria, or of a collection already defined:
 *
 *     const expenses = useCollection([{ concept: "Light", amount: 120 }], { pageSize: 10 });
 *     const sales = useCollection(fromParquet(file), { meta: saleMeta });
 *     const dues = useCollection(duesOfTheShop, { order: "-due_date" });
 *
 * Context: who has the rows is whoever was said, and here is what every list does with them —
 * written once for all of them. Three things narrow what is asked, and they AND:
 *
 *     search(text)   the structure's own search template (`meta.search`), as a server fills it
 *     filter(where)  what a search bar or a criteria builder put — any depth of all/any/negate
 *     orderBy(sort)  the order — one field or several —, asked of whoever has them: a page sorted
 *                    on screen lies about page two
 *
 * All three refine the same reading instead of starting another. It holds state and draws nothing,
 * and it knows no entity: a list already made draws it, and a screen that needs another shape draws
 * it itself. It is read again by itself when something it is told by changed (`name`, or what a
 * server's operation says it is about); another `search` function asks nothing by itself.
 */
export function useCollection<T extends object, Commands = CollectionCommands>(
  from: CollectionFrom<T, Commands>,
  own: CollectionOptions<T> = {},
): Collection<T, Commands> {
  const { operations, locale, metas, context, changes } = useGlobalContext();
  const definition = useDefinition(from as CollectionFrom<T>, own);
  const asked = definition as CollectionDefinition<Row>;
  const root = rootKeyOf(definition);
  // The cut the screen around gave for these (a chooser's), ANDed under their own.
  const cut = useListScope(root);
  const question = own as CollectionQuestion<Row>;
  const base = firstQuestion(asked, question, cut);
  // Under a screen's cut the rows are flat: what it leaves may hang from a row it does not.
  const said = own.tree === undefined ? definition.opening.tree : treeOf<T>(own.tree);
  const tree = cut === undefined ? said : undefined;
  const params = own.params ?? NO_PARAMS;
  const scope: CollectionScope<Row> = { definition: asked, params, base, tree };
  const { paging = "pages", maxRows = 500 } = own;
  const page = own.page as Page<Row> | undefined;
  const means = useMemo(
    (): CollectionMeans<Row> => ({
      operations,
      changes,
      commandLimit: BATCH_LIMIT,
      paging,
      maxRows,
      page,
    }),
    [operations, changes, paging, maxRows, page],
  );
  // One that opens grouped is read flat from the start: its groups hold every level of a tree.
  const isFlat = definition.opening.groupBy.length > 0;

  const [held, setSession] = useState(
    () => new CollectionSession<Row>({ scope, means, metas, isFlat }),
  );
  // While rendering, as React asks for a state that follows a prop: an effect would draw the rows
  // of the customer before under this one's name.
  let session = held;
  if (!held.isOf(scope)) {
    session = new CollectionSession<Row>({ scope, means, metas, isFlat, after: held });
    setSession(session);
  }
  const now = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  const onScreen = useRef(session);
  const [gestures] = useState(() => gesturesOf(() => onScreen.current));

  const known = knownModelOf(metas, { key: root, meta: definition.meta });
  useLayoutEffect(() => {
    onScreen.current = session;
    session.given(means, asked);
    if (known !== undefined) session.learn(known);
  }, [session, asked, means, known]);
  useEffect(() => session.attend(), [session]);

  // Another company (the process's context changed), a session renewed (other operations), or a
  // write to what it lists — anyone's: a save, a use case, a panel beside —: the same question
  // read again, its filter, order and page kept, never a reading started over.
  const writes = useWrites(changeNamesOf(definition), () => onScreen.current.outdate());
  useEffect(() => onScreen.current.catchUp(), [writes]);
  const readBy = useRef({ context, operations });
  useEffect(() => {
    const last = readBy.current;
    if (last.context === context && last.operations === operations) return;
    readBy.current = { context, operations };
    onScreen.current.reload();
  }, [context, operations]);

  const { meta } = now;
  const latest = useLatest(definition);
  const written = JSON.stringify(params);
  const { key, rows } = definition;
  const read = useCallback(
    <Row>(criteria: Asking<Row>, signal?: AbortSignal): Promise<Page<Row>> =>
      readCollection<T, Row>(latest.current, criteria, {
        signal,
        operations,
        meta,
        params: JSON.parse(written) as Record<string, string>,
      }),
    // What it reads is this collection, with these params: another `search` written while drawing
    // is not another question.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [latest, key, rows, operations, written, meta],
  );

  const commands = useCollectionCommands(session, asked);
  const { narrowing, text, isFirstLevel, ...drawn } = now;
  const { showTree, ...driven } = gestures;
  const live: Collection = {
    definition: asked,
    params,
    locale,
    paging,
    read,
    commands,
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
  return live as Collection<T, Commands>;
}

const NO_PARAMS: Readonly<Record<string, string>> = {};
