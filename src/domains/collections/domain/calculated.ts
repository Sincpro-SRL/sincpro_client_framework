import { type AnyRecord, type Bucket, GROUP_COUNT, type Measure } from "@sincpro/criteria";
import {
  changeFromPrevious,
  cumulative,
  type Derivation,
  percentOfTotal,
} from "@sincpro/criteria/analysis";

/** How a figure made of others reads: a part of a whole («35 %»), how much it grew («+12 %»), or a
 *  number. */
export type CalculatedAs = "percent" | "growth" | "number";

/** What one group worked out of each figure asked for, in their order; `null` where there is none. */
type Values = readonly (number | null)[];

/**
 * A figure made of others, once they are answered: a margin, a ticket per visit.
 *
 * Context: it is made of totals, never of rows. A margin worked out sale by sale and averaged is another
 * number — an average of averages —; of what was sold and what it cost, each added up over every
 * row of the group by whoever has them, it is the group's.
 */
export type Calculated<From extends string = string> = {
  /** The figures it is made of, by their names; `"count"` is how many rows. */
  readonly from: readonly From[];
  /** How it reads. Without it, as the first figure it is made of. */
  readonly as?: CalculatedAs | undefined;
  /** What it is for a group, of its own figures. */
  readonly work: (own: Values) => number | null;
};

/**
 * A figure that says what a group is among the others of its level: what part of it, how much more
 * than the one before. It needs the whole level, so it is worked out where the whole level is: in a
 * pivot.
 */
export type Compared<From extends string = string> = Omit<Calculated<From>, "work"> & {
  /** What it is for a group, among every one of its level in the order they are drawn: one of
   *  `@sincpro/criteria/analysis`, or one's own. */
  readonly among: Derivation;
};

/** A figure nobody has to be asked for. */
type WorkedOut = Calculated | Compared;

/**
 * A figure made of others of its group: `work` is handed the value of each one named, in that order,
 * and is not called when one of them has none.
 *
 *     measures: {
 *       Sold: measure.sum("amount"),
 *       Cost: measure.sum("cost"),
 *       Profit: calculated(["Sold", "Cost"], (sold, cost) => sold - cost),
 *       Margin: calculated(["Profit", "Sold"], (profit, sold) => profit / sold, "percent"),
 *     }
 *
 * It may be made of another calculated one, written before it. What cannot be worked out — nothing was
 * sold, and it is divided by that — is no figure, never a zero.
 */
export function calculated<const From extends readonly string[]>(
  from: From,
  work: (...own: { -readonly [At in keyof From]: number }) => number,
  as?: CalculatedAs,
): Calculated<From[number]> {
  return {
    from,
    as,
    work: (own) =>
      own.some((one) => one === null)
        ? null
        : work(...(own as { -readonly [At in keyof From]: number })),
  };
}

/**
 * A figure that compares a group with the others of its level, in the order they are drawn: `among` is
 * one of `@sincpro/criteria/analysis`, or one's own.
 *
 *     measures: {
 *       Sold: measure.sum("amount"),
 *       Place: compared(["Sold"], rank(), "number"),
 *       "Of the best": compared(
 *         ["Sold"],
 *         (one, level) => numberOf(one, "Sold") / Math.max(...level.map((other) => numberOf(other, "Sold"))),
 *         "percent",
 *       ),
 *     }
 */
export function compared<const From extends readonly string[]>(
  from: From,
  among: Derivation,
  as?: CalculatedAs,
): Compared<From[number]> {
  return { from, as, among };
}

/** What part each group is of its level: «35 %» of what is shown beside it. */
export function shareOf<From extends string>(figure: From): Compared<From> {
  return compared([figure], percentOfTotal(figure), "percent");
}

/** Each group's with every one before it: what was sold from the first month up to this one. */
export function runningOf<From extends string>(figure: From): Compared<From> {
  return compared([figure], cumulative(figure));
}

/** How much more, or less, than the group before: «+12 %». The first one has none to be compared with. */
export function growthOf<From extends string>(figure: From): Compared<From> {
  return compared([figure], changeFromPrevious(figure), "growth");
}

/** What was written of a figure, whoever works it out. */
export type WrittenFigure = Measure | WorkedOut;

/** Whether a figure is made of others, instead of measured. */
export function isWorkedOut(written: WrittenFigure): written is WorkedOut {
  return "from" in written;
}

/** The figures made of others, each with its name, in the order they are worked out. */
export type WorkedOutFigures = readonly (readonly [name: string, figure: WorkedOut])[];

/** The figures made of others. One made of what nothing before it works out is a mistake of who wrote
 *  it, and is said as it is written. */
export function workedOutOf(
  written: Readonly<Record<string, WrittenFigure>>,
): WorkedOutFigures {
  const known = new Set<string>([GROUP_COUNT]);
  for (const [name, one] of Object.entries(written)) if (!isWorkedOut(one)) known.add(name);
  return Object.entries(written).flatMap(([name, one]) => {
    if (!isWorkedOut(one)) return [];
    const unknown = one.from.find((other) => !known.has(other));
    if (unknown !== undefined)
      throw new TypeError(
        `"${name}" is made of "${unknown}", which nothing written before it works out`,
      );
    known.add(name);
    return [[name, one] as const];
  });
}

function valueIn({ count, measures }: Pick<Bucket, "count" | "measures">, name: string) {
  const value = name === GROUP_COUNT ? count : measures?.[name];
  const number = value === null || value === undefined ? NaN : Number(value);
  return Number.isFinite(number) ? number : null;
}

/**
 * The groups of one level, each with the figures made of others beside the ones it was answered
 * with. What is below them stays as it came.
 */
export function withWorkedOut<T = AnyRecord>(
  level: readonly Bucket<T>[],
  figures: WorkedOutFigures,
): readonly Bucket<T>[] {
  return figures.reduce<readonly Bucket<T>[]>(
    (done, [name, figure]) =>
      done.map((bucket, at) => {
        const worked =
          "work" in figure
            ? figure.work(figure.from.map((one) => valueIn(bucket, one)))
            : figure.among(bucket as Bucket, done as readonly Bucket[], at);
        const value = Number.isFinite(worked) ? worked : null;
        return { ...bucket, measures: { ...bucket.measures, [name]: value } };
      }),
    level,
  );
}
