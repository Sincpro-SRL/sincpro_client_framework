import type { Selection } from "@sincpro/client-framework/domains/collections/domain/selection";
import { definitionKey } from "@sincpro/client-framework/domains/common/domain/ids";
import {
  type AnsweredBy,
  type Fitting,
  isOperation,
  type MetaOf,
  type RowsAnswer,
  type SummaryFields,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import type { FieldName } from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  type AnyRecord,
  type Bucket,
  type Criteria,
  type CriteriaLike,
  type Expression,
  type Fields,
  type Filter,
  type GroupField,
  type Level,
  merge,
  type OrderBy,
  parseOrder,
  plain,
  readFilter,
  readLevel,
  selection as conditions,
  type Sort,
  type Source,
  type WrittenLevel,
} from "@sincpro/criteria";

/**
 * The rows of a collection that hang from one another — accounts, places, categories, the parts of
 * an assembly: the field that names the one above, and the one that says a row holds others.
 *
 * `parent` is the key of the row above, empty on the first level. `holds` is a field that whoever
 * has them KEEPS — a count of what hangs from it, or whether anything does —: without it every
 * row offers to open, and one that holds nothing says so by opening on nothing.
 */
export type CollectionTree<T = AnyRecord> = { parent: FieldName<T>; holds?: FieldName<T> };

/** What was given as a tree, whole: `"parent_id"` is `{ parent: "parent_id" }`. */
export function treeOf<T>(
  given: FieldName<T> | CollectionTree<T> | false | undefined,
): CollectionTree | undefined {
  if (given === false) return undefined;
  return (typeof given === "string" ? { parent: given } : given) as
    CollectionTree | undefined;
}

/** The rows of the first level of a question: those that hang from none. */
export function firstLevelOf<T extends object>(
  question: Criteria<T>,
  tree: CollectionTree,
): Criteria<T> {
  return merge<T>(question, {
    selection: { field: tree.parent, operator: "is null", value: true } as Expression<T>,
  });
}

/** What hangs from ONE row of a question, in its order: a page of them, counted. */
export function branchQuestion<T extends object>(
  question: Criteria<T>,
  tree: CollectionTree,
  above: string,
  limit: number,
): Criteria<T> {
  const { pagination: _page, ...asked } = question;
  return {
    ...merge<T>(asked, {
      selection: { field: tree.parent, operator: "=", value: above } as Expression<T>,
    }),
    // How many hang from it is what says there are more: a list that counts nothing does here.
    ...(asked.count === "none" ? { count: "capped" } : {}),
    pagination: { limit },
  };
}

/** What may be done with many at once: whoever answers it takes the ones chosen. */
export type CollectionCommand<T> = AnsweredBy<
  [chosen: Selection<T>, asked: AnyRecord],
  unknown
>;

/** The commands of a collection of `T`, each by its name. */
export type CommandsOfMany<T> = Readonly<Record<string, CollectionCommand<T>>>;

/** The commands of a collection, of whatever it is. */
export type CollectionCommands = Readonly<
  Record<string, AnsweredBy<[chosen: never, asked: never], unknown>>
>;

/** Which ones are asked for: a condition by itself — `["state", "=", "open"]` —, several put together
 *  (`selection.any`), or a whole criteria when more than that is said. */
export type Asking<T> = Filter<T> | CriteriaLike<T>;

/** What a condition is written with, and a criteria is not. */
const CONDITION_PARTS = ["field", "all", "any", "negate", "through"] as const;

const isCondition = <T>(given: Asking<T>): given is Filter<T> =>
  Array.isArray(given) || CONDITION_PARTS.some((part) => part in given);

/** What is asked, as criteria writes it. */
export function askingOf<T>(given: Asking<T>): Criteria<T> {
  return isCondition(given) ? { selection: readFilter<T>(given) } : plain<T>(given);
}

type Ordered<T> = OrderBy<Fields<T>> | Sort<T>;

/** An order, as a URL writes it — `"-due_date"` — or as criteria does; by one field, or by several:
 *  `["state", "-amount"]`. */
export type Ordering<T> = Ordered<T> | readonly Ordered<T>[];

/** An order as criteria writes it. */
export function orderingOf<T>(given: Ordering<T> | null | undefined): readonly Sort<T>[] {
  if (given === undefined || given === null) return [];
  const all = Array.isArray(given) ? (given as readonly Ordered<T>[]) : [given as Ordered<T>];
  return all.flatMap((one) => (typeof one === "string" ? parseOrder<T>(one) : [one]));
}

/** What a set is split by: a field by its name — `"state"` —, a level, or several, the outermost first:
 *  `["region", ["sold_on", "month"]]`. */
export type Splitting<T> = GroupField<T> | Level<T> | readonly WrittenLevel<T>[];

/** The levels it is split by, as criteria writes them; none of a set that is whole. */
export function splittingOf<T>(given: Splitting<T> | null | undefined): readonly Level<T>[] {
  if (given === undefined || given === null) return [];
  const all = Array.isArray(given) ? given : [given];
  return (all as readonly WrittenLevel<T>[]).map((one) => readLevel<T>(one));
}

/** How a collection opens, before anybody touches it. */
export type CollectionOpening<T> = {
  /** What it always asks: under everything a person searches, filters or groups. `["state", "=", "open"]`,
   *  or a criteria. */
  readonly criteria?: Asking<T> | undefined;
  /** The order it opens in, before anyone clicks a header. */
  readonly order?: Ordering<T> | undefined;
  /** Grouped from the start: `"state"`, or `["state", ["sold_on", "month"]]`. Whoever has the rows
   *  counts the groups. */
  readonly groupBy?: Splitting<T> | undefined;
  /**
   * How many groups of `groupBy`'s first level start open — each reading ONE page of what it
   * holds, so the ceiling stays. Without it every group starts closed: right for a million rows,
   * wrong for a directory of six bodies.
   */
  readonly open?: number | undefined;
  /**
   * The order the groups come in (criteria's `grouping.order`): by a level's field, by a figure
   * the list adds up, or by `count`. A sort that names none of them for a level is left out of
   * that level's question. Without it, by the group's value.
   */
  readonly groupOrder?: Ordering<T & { readonly count: unknown }> | undefined;
  /** Its rows hang from one another: each opens in place, and a search, a filter or a grouping
   *  reads them flat. */
  readonly tree?: FieldName<T> | CollectionTree<T> | undefined;
};

/** How a collection opens, as whoever asks it reads it: written any way, here it is what travels. */
export type OpeningQuestion = {
  readonly criteria: Criteria | undefined;
  readonly order: readonly Sort[];
  readonly groupBy: readonly Level[];
  readonly open: number;
  readonly groupOrder: readonly Sort[];
  readonly tree: CollectionTree | undefined;
};

/** What was written of how it opens, as it is asked. */
export function openingOf<T>(written: CollectionOpening<T>): OpeningQuestion {
  const { criteria, order, groupBy, open = 0, groupOrder, tree } = written;
  return {
    criteria: criteria && (askingOf<T>(criteria) as Criteria),
    order: orderingOf(order) as readonly Sort[],
    groupBy: splittingOf(groupBy),
    open,
    groupOrder: orderingOf(groupOrder) as readonly Sort[],
    tree: treeOf<T>(tree),
  };
}

/** Who has the rows: one of the three, never two. */
type AnsweringRows<T> =
  | {
      /** Every row there is, in hand. */
      readonly rows: readonly T[];
      readonly source?: undefined;
      readonly search?: undefined;
      readonly group?: undefined;
    }
  | {
      /** Anything that answers a criteria (`Source`, of `@sincpro/criteria`): a file, a store of
       *  the device, a source made of others. */
      readonly source: Source<T>;
      readonly rows?: undefined;
      readonly search?: undefined;
      readonly group?: undefined;
    }
  | {
      /** A use case of the application, or an operation of a server's contract. */
      readonly search: AnsweredBy<[asked: Criteria<T>], RowsAnswer<T>>;
      /** The groups of a question that groups. Without it `search` is asked them too: an
       *  operation of the contract answers both, and so does an array of every row. */
      readonly group?: AnsweredBy<[asked: Criteria<T>], RowsAnswer<Bucket<T>>> | undefined;
      readonly rows?: undefined;
      readonly source?: undefined;
    };

/** What `defineCollection` is told. */
export type CollectionSpec<T extends object, Commands> = CollectionOpening<T> &
  AnsweringRows<T> & {
    /** The structure of its rows: their labels, what may be filtered and grouped. */
    readonly meta?: MetaOf<T> | undefined;
    /** The field that tells one row from another, when no `meta` says it: `"id"`. */
    readonly identity?: Fields<T> | undefined;
    /** Which fields are a row's description, state, picture… when not the conventional ones. */
    readonly summary?: SummaryFields<FieldName<T>> | undefined;
    /**
     * What one of its rows is called — `"Due"` —, when somebody else has to tell it that one
     * changed: what stores a `Due` says so, and every collection of them on screen is read again.
     */
    readonly name?: string | undefined;
    /** What makes it this one and no other. Made by itself: give one only to a collection that is
     *  defined while drawing. */
    readonly key?: string | undefined;
    /** The records of a question as a file. */
    readonly export?: AnsweredBy<[asked: Criteria<T>], unknown> | undefined;
    /** What may be done with the ones chosen. */
    readonly commands?: Fitting<Commands, CommandsOfMany<T>> | undefined;
  };

/**
 * Many data of one structure, and who answers for them. What `useCollection` opens.
 *
 * It is data: `definition.search` is what was written there, and nothing stands in between. What a
 * function takes is checked where it is defined: here they are of any `T`, so one of dues fits where
 * any collection does.
 */
export type CollectionDefinition<T extends object = object, Commands = CollectionCommands> = {
  readonly key: string;
  readonly name?: string | undefined;
  readonly meta?: MetaOf<T> | undefined;
  readonly identity: string;
  readonly summary: SummaryFields;
  readonly rows?: readonly T[] | undefined;
  readonly source?: Source<never> | undefined;
  readonly search?: AnsweredBy<[asked: never], RowsAnswer<T>> | undefined;
  readonly group?: AnsweredBy<[asked: never], RowsAnswer<Bucket<never>>> | undefined;
  readonly export?: AnsweredBy<[asked: never], unknown> | undefined;
  readonly commands: Commands;
  readonly opening: OpeningQuestion;
  /** The key of the collection this one is a cut of (`defineList`): what is known of that one — its
   *  structure, what narrows it on screen — is known of this one. */
  readonly cutOf?: string | undefined;
  readonly _record?: T;
};

/** The key under which what is known of a collection is kept: its own, or the one's it is a cut of. */
export function rootKeyOf({
  cutOf,
  key,
}: Pick<CollectionDefinition, "cutOf" | "key">): string {
  return cutOf ?? key;
}

/**
 * Many data of one structure: who answers what is asked of them, and what may be done with the
 * ones chosen.
 *
 *     export const dues = defineCollection({
 *       meta: dueMeta,
 *       search: (asked, call) => payments.execute(new ListDues(asked), call),
 *       commands: {
 *         remind: (chosen, { text }: { text: string }, call) =>
 *           payments.execute(new RemindDues(chosen, text), call),
 *       },
 *     });
 *     const collection = useCollection(dues, { pageSize: 20 });
 *
 * Context: it asks for no entity, no name and no server. What one datum is, is its `meta`; ONE of
 * them is `defineRecord`; an entity (`defineEntity`) is what gives the two a name, and a list needs
 * none. Define it once, outside what draws: its identity is the object's.
 */
export function defineCollection<
  T extends object = AnyRecord,
  Commands extends CollectionCommands = CommandsOfMany<T>,
>(spec: CollectionSpec<T, Commands>): CollectionDefinition<T, Commands> {
  const { meta, identity, summary, name, key, commands } = spec;
  if (identity !== undefined && meta !== undefined && identity !== meta.identity)
    throw new TypeError(
      `A collection identified by "${identity}", whose meta says "${meta.identity}"`,
    );
  if (isOperation(spec.search) && !spec.search.query)
    throw new TypeError(
      `${spec.search.identity} writes: a collection is searched by a query`,
    );
  return {
    key: key ?? definitionKey("collection"),
    name,
    meta,
    identity: identity ?? meta?.identity ?? "id",
    summary: summary ?? {},
    rows: spec.rows,
    source: spec.source as Source<never> | undefined,
    search: spec.search,
    group: spec.group,
    export: spec.export,
    commands: (commands ?? {}) as Commands,
    opening: openingOf<T>(spec),
  };
}

/** What a collection already defined always says; what answers its rows, or what `defineCollection` is
 *  told, may have some of them. */
const ALWAYS_SAID = ["key", "identity", "summary", "commands", "opening"] as const;

/** Whether what was given is a collection already defined, not rows nor what answers them. */
export function isCollectionDefinition(given: unknown): given is CollectionDefinition {
  return (
    typeof given === "object" && given !== null && ALWAYS_SAID.every((name) => name in given)
  );
}

/** What a screen asks a collection, besides the collection. */
export type CollectionQuestion<T> = {
  /** What its search takes beside the criteria — the record it lives under:
   *  `{ tenant_id: "acme" }`. */
  params?: Readonly<Record<string, string>> | undefined;
  /** What it always asks here — `["state", "=", "open"]`, or a criteria. Search, filter and order AND it. */
  criteria?: Asking<T> | undefined;
  /** The order it opens in here. */
  order?: Ordering<T> | undefined;
  /** Rows per page. 50 by default. */
  pageSize?: number | undefined;
  /** The rows hang from one another: the page is of the first level. `false` reads flat a
   *  collection that says they do. */
  tree?: FieldName<T> | CollectionTree<T> | false | undefined;
};

/**
 * The criteria of a collection's first page: what it always asks, the screen's cut and its own
 * criteria ANDed, in its order, the page size set.
 *
 * Context: `useCollection` asks it on mount and `readFirstPage` asks it on a server, so a page read
 * there is the very page the screen would have asked for, and hydrating it reads nothing twice.
 */
export function firstQuestion<T extends object>(
  { opening }: Pick<CollectionDefinition<T>, "opening">,
  own: CollectionQuestion<T> = {},
  cut?: Criteria<T>,
): Criteria<T> {
  const always = opening.order as readonly Sort<T>[];
  const here = orderingOf(own.order);
  const parts = [
    opening.criteria as Criteria<T> | undefined,
    always.length === 0 ? undefined : { order: [...always] },
    cut,
    own.criteria && askingOf<T>(own.criteria),
    here.length === 0 ? undefined : { order: [...here] },
  ].filter((one): one is Criteria<T> => one !== undefined);
  const asked =
    parts.length === 0 ? undefined : parts.reduce((all, one) => merge<T>(all, one));
  const limit = own.pageSize ?? asked?.pagination?.limit ?? 50;
  return { ...asked, pagination: { ...asked?.pagination, limit } };
}

/** The conditions that hold together, however they were put one inside another. */
function togetherIn<T>(selection: Expression<T>): readonly Expression<T>[] {
  return "all" in selection ? selection.all.flatMap(togetherIn) : [selection];
}

/**
 * A question of a collection, under what it always asks.
 *
 *     questionOf(openDues, { selection: above50 })  ->  { selection: { all: [isOpen, above50] } }
 *
 * Context: whoever asks it with nobody drawing — a count, a report, a file, a batch — writes what it
 * adds. A question that came from the collection (`collection.question`, a group's) says it already:
 * said twice, it is asked once.
 */
export function questionOf<T>(
  { opening }: Pick<CollectionDefinition, "opening">,
  asked: Criteria<T>,
): Criteria<T> {
  if (opening.criteria === undefined) return asked;
  const whole = merge<T>(opening.criteria as Criteria<T>, asked);
  if (whole.selection === undefined) return whole;
  const each = new Map(togetherIn(whole.selection).map((one) => [JSON.stringify(one), one]));
  return { ...whole, selection: conditions.all<T>(...each.values())! };
}
