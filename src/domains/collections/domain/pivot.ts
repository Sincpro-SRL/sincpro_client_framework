import {
  withWorkedOut,
  type WorkedOutFigures,
} from "@sincpro/client-framework/domains/collections/domain/calculated";
import type { Ordering } from "@sincpro/client-framework/domains/collections/domain/collection";
import {
  groupNameOf,
  type GroupWords,
} from "@sincpro/client-framework/domains/collections/domain/group-names";
import { groupKeyOf } from "@sincpro/client-framework/domains/collections/domain/groups";
import type { PivotMeasures } from "@sincpro/client-framework/domains/collections/domain/totals";
import {
  type AnyRecord,
  type Bucket,
  type Fields,
  type Filter,
  type GroupField,
  type Level,
  readLevel,
  type WrittenLevel,
} from "@sincpro/criteria";

/**
 * A side of a pivot: a field by its name, a level, or several levels, the outermost first —
 * `["region", "product"]`, `[["sold_on", "year"], ["sold_on", "quarter"]]`.
 */
export type PivotAxis<T = AnyRecord> = GroupField<T> | Level<T> | readonly WrittenLevel<T>[];

/** What a figure is called: by one of those asked for or, when none was, by a field its structure adds
 *  up. */
type Figure<T, Name extends string> = [Name] extends [never] ? Fields<T> : NoInfer<Name>;

/** What its rows may be put in order by: a figure, how many there are, or the field of a level. */
type Placing<T, Name extends string> = Readonly<
  Record<Figure<T, Name> | "count" | GroupField<T>, unknown>
>;

/**
 * What a set is crossed by, what is worked out where a row meets a column, and which rows come.
 *
 *     {
 *       rows: ["region", "product"],
 *       columns: [["sold_on", "quarter"]],
 *       measures: { Sold: measure.sum("amount"), Share: shareOf("Sold") },
 *       order: "-Sold",
 *       limit: 10,                            // the ten regions that sold most, with all their products
 *       subtotals: true,                      // and what each of the ten sold in all
 *     }
 */
export type PivotAxes<T = AnyRecord, Name extends string = string> = {
  rows: PivotAxis<T>;
  /** Without them each row has its own figures, and nothing crosses it. */
  columns?: PivotAxis<T> | undefined;
  /** What is worked out of each crossing: fields, or figures of one's own by their name. Without it,
   *  the ones the model computes. */
  measures?: PivotMeasures<T, Name> | undefined;
  /** How the rows come: by a measured figure — `"-Sold"` —, by `"count"`, or by a level's own field.
   *  Without it, by the value of each. The columns always come by theirs. */
  order?: Ordering<Placing<T, Name>> | undefined;
  /** The most rows of the outermost level, with everything inside them. What it says of a column is
   *  then of the rows that came. */
  limit?: number | undefined;
  /** Only the rows of the outermost level that hold it: `["Sold", ">", 1000]`. */
  whereMeasures?: Filter<Readonly<Record<Figure<T, Name> | "count", unknown>>> | undefined;
  /** Also a line for each group that holds others, on either side: each region before its products,
   *  each year after its quarters. */
  subtotals?: boolean | undefined;
};

/** The levels of a side, as they are asked; none of one that is not there. */
export function axisLevels<T>(axis: PivotAxis<T> | undefined): readonly Level<T>[] {
  if (axis === undefined) return [];
  const isSeveral = Array.isArray(axis);
  const levels = (isSeveral ? axis : [axis]) as readonly WrittenLevel<T>[];
  return levels.map((one) => readLevel<T>(one));
}

/** A row or a column of a pivot. */
export type PivotLine<T = AnyRecord> = {
  /** What tells it from the others of its side. */
  readonly key: string;
  /** The groups it is inside of, the outermost first, and its own last. */
  readonly path: readonly Bucket<T>[];
  /** What each of them is called, as a person reads it: `["North", "Bread"]`, `["2026", "November"]`. */
  readonly names: readonly string[];
  /** Its own group: how many rows, what was worked out over every one of them, and the question
   *  that opens it. */
  readonly total: Bucket<T>;
  /** It holds others that are lines too: a region, among its products. Only when `subtotals` were
   *  asked for. */
  readonly isSubtotal: boolean;
};

/** What each side of a pivot is split by, the outermost first: what a value is read with. */
export type PivotLevels = {
  readonly rows: readonly Level[];
  readonly columns: readonly Level[];
};

/** A set crossed by two sides, as it was answered: never added up from what is drawn. */
export type Crossing<T = AnyRecord> = {
  readonly levels: PivotLevels;
  readonly rows: readonly PivotLine<T>[];
  /** None when nothing crosses the rows. */
  readonly columns: readonly PivotLine<T>[];
  /** Where a row meets a column; `undefined` where nothing fell. */
  readonly cellOf: (row: PivotLine<T>, column: PivotLine<T>) => Bucket<T> | undefined;
  /** Everything that was crossed, as one group: what each figure came to, and the question that opens
   *  it. A figure that cannot be told from those of its groups — an average, a median, how many
   *  different ones — is `null`. */
  readonly total: Bucket<T>;
  /** How many rows the outermost level makes in all, with the ones that did not come; `null` when
   *  nobody said. */
  readonly rowsCount: number | null;
};

/** What whoever has the rows answered of a pivot. */
export type CrossedAnswer<T = AnyRecord> = {
  /** Grouped by the rows, then by the columns. */
  crossed: readonly Bucket<T>[];
  /** The levels of the rows that hold others, each grouped by the columns: the outermost alone, then
   *  with the one inside it. None when no subtotal meets a column. */
  above: readonly (readonly Bucket<T>[])[];
  /** Grouped by the columns alone: what each one is in all. */
  byColumn: readonly Bucket<T>[];
  total: Bucket<T>;
  rowsCount: number | null;
};

/** What a pivot is split by, and whether a group that holds others is a line of its own. */
export type PivotShape = PivotLevels & { readonly subtotals: boolean };

const NOTHING_FELL = {} as const;

/** Where the line of a group that holds others goes; nowhere, when nobody asked for it. */
type SubtotalsPlace = "before" | "after" | undefined;

/** A line before anybody reads it. */
type UnnamedLine<T> = Omit<PivotLine<T>, "names">;

/** The lines a side makes: each group of its deepest level, with the ones it is inside of, and those
 *  ones too where they were asked for. */
function linesOf<T>(
  level: readonly Bucket<T>[],
  depth: number,
  subtotals?: SubtotalsPlace,
  above: readonly Bucket<T>[] = [],
): readonly UnnamedLine<T>[] {
  return level.flatMap((total): readonly UnnamedLine<T>[] => {
    const path = [...above, total];
    const isSubtotal = depth > 1;
    const own = { key: JSON.stringify(path.map(groupKeyOf)), path, total, isSubtotal };
    if (!isSubtotal) return [own];
    const inside = linesOf(total.groups ?? [], depth - 1, subtotals, path);
    if (subtotals === undefined) return inside;
    return subtotals === "before" ? [own, ...inside] : [...inside, own];
  });
}

/** The lines of a side, each with what the groups of its path are called. */
function namedLines<T>(
  lines: readonly UnnamedLine<T>[],
  levels: readonly Level[],
  words: GroupWords,
): readonly PivotLine<T>[] {
  return lines.map((line) => ({
    ...line,
    names: line.path.map((group, at) => groupNameOf(group, levels.slice(0, at + 1), words)),
  }));
}

/** Every column of a row, in the order the columns come, with nothing where nothing fell: what a
 *  figure that looks at the one before reads. */
function everyColumn<T>(
  found: readonly Bucket<T>[],
  columns: readonly Bucket<T>[],
): readonly Bucket<T>[] {
  const own = new Map(found.map((one) => [groupKeyOf(one), one]));
  return columns.map(({ field, value, groups = [] }) => {
    const one = own.get(groupKeyOf({ value }));
    const below = everyColumn(one?.groups ?? [], groups) as Bucket<T>[];
    return one === undefined
      ? { field, value, count: 0, criteria: NOTHING_FELL, groups: below }
      : { ...one, groups: below };
  });
}

/** The figures made of others, level by level as deep as its side goes. */
function workedOutTo<T>(
  level: readonly Bucket<T>[],
  figures: WorkedOutFigures,
  depth: number,
): readonly Bucket<T>[] {
  const done = withWorkedOut(level, figures);
  if (depth <= 1) return done;
  return done.map((bucket) => ({
    ...bucket,
    groups: [...workedOutTo(bucket.groups ?? [], figures, depth - 1)],
  }));
}

/**
 * The rows and the columns of an answer, and where they meet.
 *
 * 1. Each side is a line per group of its deepest level, inside the ones above it. With subtotals those
 *    are lines too: a row comes before what is inside it, a column after.
 * 2. A figure made of others is worked out once its whole level is in hand: a row among the rows, a
 *    column among the columns, and a crossing among those of its row, in the order the columns come.
 * 3. Where nothing fell there is no crossing: a hole is not a zero.
 * 4. Each line says what it is called, in the words of its structure.
 */
export function crossingOf<T = AnyRecord>(
  { crossed, above, byColumn, total, rowsCount }: CrossedAnswer<T>,
  { rows: down, columns: across, subtotals }: PivotShape,
  figures: WorkedOutFigures = [],
  words: GroupWords = {},
): Crossing<T> {
  const acrossLines = (level: readonly Bucket<T>[]) =>
    linesOf(
      workedOutTo(level, figures, across.length),
      across.length,
      subtotals ? "after" : undefined,
    );
  const columns = across.length === 0 ? [] : acrossLines(byColumn);
  const rows = linesOf(
    workedOutTo(crossed, figures, down.length),
    down.length,
    subtotals ? "before" : undefined,
  );
  const cells = new Map<string, Bucket<T>>();
  /** What fell in each column of the groups of a level. */
  const cross = (level: readonly Bucket<T>[], depth: number) => {
    for (const row of linesOf(level, depth))
      for (const one of acrossLines(everyColumn(row.total.groups ?? [], byColumn)))
        if (one.total.criteria !== NOTHING_FELL) cells.set(`${row.key}${one.key}`, one.total);
  };
  if (columns.length > 0) {
    above.forEach((level, at) => cross(level, at + 1));
    cross(crossed, down.length);
  }
  const [everything = total] = withWorkedOut([total], figures);
  return {
    levels: { rows: down, columns: across },
    rows: namedLines(rows, down, words),
    columns: namedLines(columns, across, words),
    cellOf: (row, column) => cells.get(`${row.key}${column.key}`),
    total: everything,
    rowsCount,
  };
}
