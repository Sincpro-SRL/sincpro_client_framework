import { workedOutOf } from "@sincpro/client-framework/domains/collections/domain/calculated";
import {
  type Asking,
  type CollectionDefinition,
  firstQuestion,
  orderingOf,
  splittingOf,
} from "@sincpro/client-framework/domains/collections/domain/collection";
import {
  areGroups,
  groupsPageOf,
  levelQuestion,
  NotGrouped,
  readyToOpen,
  rowsQuestion,
} from "@sincpro/client-framework/domains/collections/domain/groups";
import {
  type CrossedAnswer,
  type Crossing,
  crossingOf,
  type PivotAxes,
  type PivotShape,
} from "@sincpro/client-framework/domains/collections/domain/pivot";
import {
  criteriaOf,
  NOTHING_CHOSEN,
} from "@sincpro/client-framework/domains/collections/domain/selection";
import {
  type Figure,
  figuresOf,
  measuresOf,
  type PivotMeasures,
  sumsOf,
  writtenOf,
} from "@sincpro/client-framework/domains/collections/domain/totals";
import { readCollection } from "@sincpro/client-framework/domains/collections/services/reads";
import type { UseCaseCall } from "@sincpro/client-framework/domains/contracts/entrypoints";
import {
  type AnyRecord,
  type Bucket,
  type Criteria,
  type Expression,
  type Filter,
  GROUP_COUNT,
  type Level,
  type Measure,
  type MeasureFunction,
  type Meta,
  type Page,
  readFilter,
  type Sort,
} from "@sincpro/criteria";
import { describeMeasures, measured } from "@sincpro/criteria/engine";

/** The most rows, and the most columns, of an outermost level: a pivot of ten thousand rows is a
 *  list. */
const MOST_LINES = 100;

/** The most groups brought to add up what everything came to, when neither side came whole. Past them
 *  no figure of everything is told: one of a part of it is another number, and nothing says so. */
const MOST_ADDED_UP = 10_000;

/** A pivot as it is asked. */
export type AskedPivot = PivotShape & {
  readonly measures: Readonly<Record<string, Measure>>;
  readonly order: readonly Sort[];
  readonly limit: number | undefined;
  readonly whereMeasures: Expression | undefined;
};

/** What was written of a pivot, as it is asked: the figures made of others are worked out after. */
export function askedPivotOf<T>(
  axes: PivotAxes<T>,
  measures: Readonly<Record<string, Measure>>,
): AskedPivot {
  const { order, limit, whereMeasures, subtotals = false } = axes;
  return {
    rows: splittingOf(axes.rows),
    columns: splittingOf(axes.columns),
    measures,
    order: orderingOf(order) as readonly Sort[],
    limit,
    whereMeasures: whereMeasures && readFilter(whereMeasures as Filter),
    subtotals,
  };
}

/** What a figure of everything is worked out with, of what its groups came to. Of an average, a median
 *  or how many different ones, theirs do not tell. */
const OF_ITS_GROUPS: Readonly<Partial<Record<MeasureFunction, MeasureFunction>>> = {
  sum: "sum",
  count: "sum",
  min: "min",
  max: "max",
  bool_and: "bool_and",
  bool_or: "bool_or",
};

const UNDESCRIBED: Meta = { aggregate: "", identity: "", default_order: "", fields: {} };

/** Whether these are all the groups there are: as many as were counted or, when nobody counts them, not
 *  just as many as were asked for. */
function cameWhole({ rows, groupsCount }: Page<unknown>, asked: number): boolean {
  return groupsCount == null ? rows.length !== asked : rows.length >= groupsCount;
}

/** Everything a page of groups holds, as one that is of no level: an exact amount is added up digit by
 *  digit. When they are a part of the groups there are, no figure of everything is told. */
function totalOf<T>(
  { rows: groups, meta }: Page<Bucket<T>>,
  measures: AskedPivot["measures"],
  criteria: Criteria<T>,
  isWhole = true,
): Bucket<T> {
  const everything = { field: "", value: null, criteria };
  const [only, ...others] = groups;
  if (only !== undefined && others.length === 0)
    return { ...everything, count: only.count, measures: only.measures ?? {} };
  const folds: Record<string, Measure> = {};
  for (const [name, { function: asked }] of Object.entries(measures)) {
    const again = OF_ITS_GROUPS[asked];
    if (isWhole && again !== undefined) folds[name] = { function: again, field: name };
  }
  const described = describeMeasures({ measures: { ...measures } }, meta ?? UNDESCRIBED);
  return {
    ...everything,
    count: groups.reduce((total, { count }) => total + count, 0),
    measures: {
      ...Object.fromEntries(Object.keys(measures).map((name) => [name, null])),
      ...measured(
        groups.map((group) => group.measures ?? {}),
        folds,
        described,
      ),
    },
  };
}

type Ask<T> = (question: Criteria<T>) => Promise<Page<Bucket<T>>>;

/**
 * Asks a pivot of whoever has the rows: each crossing with its row's totals, and the columns' own.
 *
 * 1. Cut — to so many, or to those whose figures hold something —, the rows that come are asked
 *    first, and everything else is asked of them: what a column says is of what is shown.
 * 2. The set grouped by both sides, and by the columns alone; with subtotals, by each level of rows that
 *    holds others and the columns. No row and no column is added up here: an average of averages is not
 *    an average.
 * 3. What everything came to, out of a side that came whole (`totalAcross`).
 *
 * A cut is a condition on the rows, and «every Monday» is no condition on a date: a side that starts
 * with a part of one (`part`) is not cut, and says so.
 */
export async function askPivot<T extends object>(
  ask: Ask<T>,
  { key, identity }: Pick<CollectionDefinition<T>, "key" | "identity">,
  question: Criteria<T>,
  { rows, columns, measures, order, limit, whereMeasures, subtotals }: AskedPivot,
  signal?: AbortSignal,
): Promise<CrossedAnswer<T>> {
  const { pagination: _page, ...whole } = question;
  /** The order as far as these levels go: by the field of one that is not among them, it says nothing. */
  const orderOf = (levels: readonly Level[]): readonly Sort[] => {
    const known = new Set([
      GROUP_COUNT,
      ...Object.keys(measures),
      ...levels.map(({ field }) => field),
    ]);
    return order.filter(({ field }) => known.has(field));
  };
  const grouped = async (
    levels: readonly Level[],
    of: Criteria<T>,
    more: { order?: readonly Sort[]; limit?: number; where?: Expression | undefined } = {},
  ): Promise<Page<Bucket<T>>> => {
    const page = groupsPageOf(levels, { limit: more.limit ?? MOST_LINES });
    const answer = await ask({
      ...of,
      grouping: {
        group_by: levels.map((level) => ({ ...level })),
        ...(Object.keys(measures).length === 0 ? {} : { measures: { ...measures } }),
        ...((more.order ?? []).length === 0 ? {} : { order: [...(more.order ?? [])] }),
        ...(more.where === undefined ? {} : { where_measures: more.where }),
        ...(page.groups === undefined ? {} : { pagination: page.groups }),
      },
      ...(page.rows === undefined ? {} : { pagination: page.rows }),
    } as Criteria<T>);
    if (!areGroups(answer.rows)) throw new NotGrouped(key);
    return { ...answer, rows: readyToOpen<T>(answer.rows) };
  };

  const [outermost, ...inner] = rows;
  if (outermost === undefined) throw new TypeError("A pivot says what its rows are");
  /**
   * What everything came to, of the side that came whole. When none did, of the shorter one, asked again
   * with nothing inside its groups and in one question: between two pages of it somebody may write.
   */
  const totalAcross = async (
    of: Criteria<T>,
    crossed: Page<Bucket<T>>,
    byColumn: Page<Bucket<T>> | undefined,
  ): Promise<Bucket<T>> => {
    const [column] = columns;
    const sides = [
      { level: outermost, page: crossed },
      ...(column && byColumn ? [{ level: column, page: byColumn }] : []),
    ];
    const whole = sides.find(({ page }) => cameWhole(page, MOST_LINES));
    if (whole !== undefined) return totalOf(whole.page, measures, of);
    signal?.throwIfAborted();
    const sizeOf = ({ groupsCount }: Page<unknown>) => groupsCount ?? MOST_ADDED_UP;
    const shorter = sides.reduce((one, other) =>
      sizeOf(other.page) < sizeOf(one.page) ? other : one,
    );
    if (sizeOf(shorter.page) <= MOST_ADDED_UP) {
      const all = await ask(
        levelQuestion(of, shorter.level, { limit: MOST_ADDED_UP }, { measures }),
      );
      if (!areGroups(all.rows)) throw new NotGrouped(key);
      const groupsCount = all.groupsCount ?? shorter.page.groupsCount;
      if (cameWhole({ ...all, groupsCount }, MOST_ADDED_UP))
        return totalOf(all, measures, of);
    }
    const part = totalOf(shorter.page, measures, of, false);
    const { count } = await ask({ ...rowsQuestion(part, 0), count: "exact" });
    return { ...part, count: count?.value ?? part.count };
  };
  /** Each level of rows that holds others: what it is in all comes with the ones inside it, and what
   *  it is in each column has to be asked. */
  const holding =
    subtotals && columns.length > 0 ? inner.map((_, at) => rows.slice(0, at + 1)) : [];
  const crossing = async (of: Criteria<T>, most?: number): Promise<CrossedAnswer<T>> => {
    const byRows = (levels: readonly Level[]) => {
      const sides = [...levels, ...columns];
      return grouped(sides, of, { order: orderOf(sides), limit: most });
    };
    const [crossed, byColumn, above] = await Promise.all([
      byRows(rows),
      columns.length === 0 ? undefined : grouped(columns, of),
      Promise.all(holding.map(byRows)),
    ]);
    const rowsCount = crossed.groupsCount ?? null;
    return {
      crossed: crossed.rows,
      above: above.map(({ rows: level }) => level),
      byColumn: byColumn?.rows ?? [],
      // Cut, the rows that came are every one it is asked of.
      total:
        most === undefined
          ? await totalAcross(of, crossed, byColumn)
          : totalOf(crossed, measures, of),
      rowsCount,
    };
  };
  const isCut = limit !== undefined || whereMeasures !== undefined;
  if (!isCut) return crossing(whole);

  if (outermost.part != null)
    throw new TypeError(
      `A pivot by "${outermost.field}" (${outermost.part}) is not cut: a part of a date is no condition on it`,
    );
  const first = await grouped([outermost], whole, {
    order: orderOf([outermost]),
    limit,
    where: whereMeasures,
  });
  const rowsCount = first.groupsCount ?? null;
  const came = first.rows.flatMap(({ criteria }) => criteria.selection ?? []);
  // A cut with no survivors must open no records. Dropping its filter opens the entire set.
  let shown: Criteria<T> = whole;
  if (first.rows.length === 0)
    shown = { ...whole, selection: criteriaOf<T>(NOTHING_CHOSEN, identity)! };
  else if (came.length > 0) shown = { ...whole, selection: { any: came } };
  if (first.rows.length === 0 || (inner.length === 0 && columns.length === 0))
    return {
      crossed: first.rows,
      above: [],
      byColumn: [],
      total: totalOf(first, measures, shown),
      rowsCount,
    };
  return { ...(await crossing(shown, first.rows.length)), rowsCount };
}

/** A pivot answered with nobody drawing, and how each of its figures reads. */
export type ReadPivot<T = AnyRecord> = Crossing<T> & { readonly figures: readonly Figure[] };

/**
 * A collection crossed by two sides — region by month, customer by payment —, over every row that
 * matches. Asked with nobody drawing: a report, a script, a test. On a screen, `usePivot`.
 *
 *     const byRegion = await readPivot(sales, {
 *       rows: "region",
 *       columns: [["sold_on", "month"]],
 *       measures: { Sold: measure.sum("amount") },
 *     });
 *     const [first] = byRegion.rows;
 *     first.names;                                             // ["North"], as a person reads it
 *     first.total.measures?.Sold;                              // of the region, in all
 *     byRegion.cellOf(first, byRegion.columns[0]!)?.measures;  // of the region, that month
 *     byRegion.total.measures?.Sold;                           // of them all
 */
export async function readPivot<T extends object, const Name extends string = never>(
  definition: CollectionDefinition<T>,
  axes: PivotAxes<NoInfer<T>, Name>,
  { criteria, locale, ...call }: PivotCall<NoInfer<T>> = {},
): Promise<ReadPivot<T>> {
  const meta = call.meta ?? definition.meta ?? null;
  const written = writtenOf((axes.measures ?? sumsOf(meta)) as PivotMeasures, meta);
  const asked = askedPivotOf(axes as PivotAxes, measuresOf(written, meta));
  const answer = await askPivot<T>(
    (question) => readCollection<T, Bucket<T>>(definition, question as never, call),
    definition,
    firstQuestion(definition, { criteria }),
    asked,
    call.signal,
  );
  return {
    ...crossingOf(answer, asked, workedOutOf(written), { meta, locale }),
    figures: figuresOf(written, meta, locale),
  };
}

/** How a pivot is read: what is asked of the collection first, and the language it is read in. */
export type PivotCall<T> = UseCaseCall & {
  readonly criteria?: Asking<T> | undefined;
  readonly locale?: string | undefined;
};
