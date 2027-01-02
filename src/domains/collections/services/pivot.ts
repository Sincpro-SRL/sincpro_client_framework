import { workedOutOf } from "@sincpro/client-framework/domains/collections/domain/calculated";
import {
  type CollectionDefinition,
  orderingOf,
} from "@sincpro/client-framework/domains/collections/domain/collection";
import {
  areGroups,
  groupsPageOf,
  NotGrouped,
} from "@sincpro/client-framework/domains/collections/domain/groups";
import {
  axisLevels,
  type CrossedAnswer,
  type Crossing,
  crossingOf,
  type PivotAxes,
} from "@sincpro/client-framework/domains/collections/domain/pivot";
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
  type CriteriaLike,
  type Expression,
  type Filter,
  type Level,
  type Measure,
  type Page,
  plain,
  readFilter,
  type Sort,
} from "@sincpro/criteria";

/** The most rows, and the most columns, of an outermost level: a pivot of ten thousand rows is a
 *  list. */
const MOST_LINES = 100;

/** A pivot as it is asked. */
export type AskedPivot = {
  rows: readonly Level[];
  columns: readonly Level[];
  measures: Readonly<Record<string, Measure>>;
  order: readonly Sort[];
  limit: number | undefined;
  whereMeasures: Expression | undefined;
};

/** What was written of a pivot, as it is asked: the figures made of others are worked out after. */
export function askedPivotOf<T>(
  axes: PivotAxes<T>,
  measures: Readonly<Record<string, Measure>>,
): AskedPivot {
  const { order, limit, whereMeasures } = axes;
  return {
    rows: axisLevels(axes.rows) as readonly Level[],
    columns: axisLevels(axes.columns) as readonly Level[],
    measures,
    order: orderingOf(order) as readonly Sort[],
    limit,
    whereMeasures: whereMeasures && readFilter(whereMeasures as Filter),
  };
}

type Ask<T> = (question: Criteria<T>) => Promise<Page<Bucket<T>>>;

/**
 * Asks a pivot of whoever has the rows: each crossing with its row's totals, and the columns' own.
 *
 * 1. Cut — to so many, or to those whose figures hold something —, the rows that come are asked
 *    first, and everything else is asked of them: what a column says is of what is shown.
 * 2. The set grouped by both sides, and by the columns alone. Nothing is added up here: an average of
 *    averages is not an average.
 *
 * A cut is a condition on the rows, and «every Monday» is no condition on a date: a side that starts
 * with a part of one (`part`) is not cut, and says so.
 */
export async function askPivot<T extends object>(
  ask: Ask<T>,
  key: string,
  question: Criteria<T>,
  { rows, columns, measures, order, limit, whereMeasures }: AskedPivot,
): Promise<CrossedAnswer<T>> {
  const { pagination: _page, ...whole } = question;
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
    return answer;
  };

  const [outermost, ...inner] = rows;
  if (outermost === undefined) throw new TypeError("A pivot says what its rows are");
  const isCut = limit !== undefined || whereMeasures !== undefined;
  const sides = [...rows, ...columns];
  if (!isCut) {
    const [crossed, byColumn] = await Promise.all([
      grouped(sides, whole, { order }),
      columns.length === 0 ? undefined : grouped(columns, whole),
    ]);
    return {
      crossed: crossed.rows,
      byColumn: byColumn?.rows ?? [],
      rowsCount: crossed.groupsCount ?? null,
    };
  }

  if (outermost.part != null)
    throw new TypeError(
      `A pivot by "${outermost.field}" (${outermost.part}) is not cut: a part of a date is no condition on it`,
    );
  const first = await grouped([outermost], whole, { order, limit, where: whereMeasures });
  const rowsCount = first.groupsCount ?? null;
  if (first.rows.length === 0 || (inner.length === 0 && columns.length === 0))
    return { crossed: first.rows, byColumn: [], rowsCount };
  const shown = {
    ...whole,
    selection: {
      any: first.rows.flatMap(({ criteria }) => criteria.selection ?? []),
    },
  } as Criteria<T>;
  const [crossed, byColumn] = await Promise.all([
    grouped(sides, shown, { order, limit: first.rows.length }),
    columns.length === 0 ? undefined : grouped(columns, shown),
  ]);
  return { crossed: crossed.rows, byColumn: byColumn?.rows ?? [], rowsCount };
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
 *     first.total.measures?.Sold;                              // of the region, in all
 *     byRegion.cellOf(first, byRegion.columns[0]!)?.measures;  // of the region, that month
 */
export async function readPivot<T extends object, const Name extends string = string>(
  definition: CollectionDefinition<T>,
  axes: PivotAxes<NoInfer<T>, Name>,
  { criteria, locale, ...call }: PivotCall<NoInfer<T>> = {},
): Promise<ReadPivot<T>> {
  const meta = call.meta ?? definition.meta ?? null;
  const written = writtenOf((axes.measures ?? sumsOf(meta)) as PivotMeasures, meta);
  const asked = askedPivotOf(axes as PivotAxes, measuresOf(written, meta));
  const answer = await askPivot<T>(
    (question) => readCollection<T, Bucket<T>>(definition, question as never, call),
    definition.key,
    criteria === undefined ? {} : plain<T>(criteria),
    asked,
  );
  return {
    ...crossingOf(answer, asked, workedOutOf(written)),
    figures: figuresOf(written, meta, locale),
  };
}

/** How a pivot is read: what is asked of the collection first, and the language its figures read in. */
export type PivotCall<T> = UseCaseCall & {
  readonly criteria?: CriteriaLike<T> | undefined;
  readonly locale?: string | undefined;
};
