import {
  type Calculated,
  type CalculatedAs,
  type Compared,
  isWorkedOut,
  type WrittenFigure,
} from "@sincpro/client-framework/domains/collections/domain/calculated";
import type { Total } from "@sincpro/client-framework/domains/contracts/entrypoints";
import {
  BOOKKEEPING,
  fieldLabelOf,
  fieldMetaOf,
  numberTextOf,
  percentTextOf,
  shortTextOf,
  textOf,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import { compactTextOf } from "@sincpro/client-framework/domains/fields/entrypoints/internal";
import {
  type AnyRecord,
  type Fields,
  type Measure,
  measure,
  type MeasureFunction,
  type Meta,
} from "@sincpro/criteria";

/** What a figure may be made of: another, by its name, or how many rows there are. */
type Named<Name extends string> = NoInfer<Name> | "count";

/**
 * What is worked out of each group, over every row of it: fields, each by the function its
 * structure says (`total`), or figures of one's own under the name a person reads — measured, or made
 * of others (`calculated`).
 *
 *     measures: ["amount"]
 *     measures: {
 *       "Average ticket": measure.avg("amount"),
 *       Customers: measure.countDistinct("customer_id"),
 *     }
 *
 * Context: whose figures they are is said by whoever has the rows, and never learnt from a figure
 * (`NoInfer`): `measure.sum("amuont")` would be a structure that has an `amuont`. And they are a mapped
 * type and not a `Record`: while the names are still being worked out TypeScript does not look inside
 * one, and `measure.sum(…)` never learns which structure it adds up. Either way a field misspelt would
 * compile, and a class or an interface well written would not.
 */
export type Measures<T = AnyRecord, Name extends string = string> =
  | readonly (Fields<NoInfer<T>> & Name)[]
  | { readonly [Figure in Name]: Measure<NoInfer<T>> | Calculated<Named<Name>> };

/** The same where a whole level is in hand, and a group may be told among the others of it: what part of
 *  it (`shareOf`), how much more than the one before (`growthOf`). Written as `Measures` is, for the same
 *  reasons. */
export type PivotMeasures<T = AnyRecord, Name extends string = string> =
  | readonly (Fields<NoInfer<T>> & Name)[]
  | {
      readonly [Figure in Name]:
        Measure<NoInfer<T>> | Calculated<Named<Name>> | Compared<Named<Name>>;
    };

const TOTALS: ReadonlySet<string> = new Set(["sum", "avg", "min", "max"]);

/**
 * How a structure adds a field up (`total: "sum"` of `field.number`, `Presentation.totals` on the
 * server), as one of the functions a screen draws: `undefined` when it says nothing, or names one
 * nobody here draws.
 */
export function fieldTotalOf(meta: Meta | null | undefined, name: string): Total | undefined {
  const total = fieldMetaOf(meta, name)?.total;
  if (typeof total !== "string") return undefined;
  // `mean` is the same function by another name.
  const said = total === "mean" ? "avg" : total;
  return TOTALS.has(said) ? (said as Total) : undefined;
}

/**
 * What a group ADDS UP TO — «Total 1.204.933,00» beside «Pagadas · 187» — summed by the server
 * over every row of the group, never the page.
 *
 * Context: a count says how many; whoever groups invoices by state wants to know how much. Which
 * fields add up is the domain's: the model says it with `total` (sincpro_framework's
 * `Presentation.totals`), and those are the default. A model that says nothing falls back to
 * the figure a record computes: an exact number that is read-only (a total, a subtotal, a
 * balance). What a person types — a discount, a percentage, a limit — is not added up: a sum of
 * percentages means nothing. A screen names its own.
 */
export function sumsOf(meta: Meta | null | undefined): string[] {
  if (!meta) return [];
  const totalled = Object.keys(meta.fields).filter(
    (name) => fieldTotalOf(meta, name) !== undefined,
  );
  if (totalled.length > 0) return totalled;
  return Object.entries(meta.fields)
    .filter(
      ([name, field]) =>
        !BOOKKEEPING.has(name) &&
        (field.type === "number" || field.type === "integer") &&
        field.exact === true &&
        field.readonly === true,
    )
    .map(([name]) => name);
}

/** The fold a group may ask for this field: the model's `total`, a sum when it names none.
 *  None when the field publishes `aggregates` and that function is not among them — a `Money`
 *  publishes none, and summing it would add two currencies. A field that publishes no list did
 *  not say: the server checks it, and a refusal is its message. */
function foldOf(meta: Meta | null | undefined, field: string): Measure | undefined {
  const asked = fieldTotalOf(meta, field) ?? "sum";
  const allowed = meta == null ? undefined : fieldMetaOf(meta, field)?.aggregates;
  if (allowed !== undefined && !allowed.includes(asked)) return undefined;
  switch (asked) {
    case "avg":
      return measure.avg(field);
    case "min":
      return measure.min(field);
    case "max":
      return measure.max(field);
    default:
      return measure.sum(field);
  }
}

/** Every figure asked for, by its name. Of a field, by the function the model adds it up with (`total`),
 *  a sum when it names none, and nothing its `aggregates` do not take; one of one's own goes as it
 *  was written. */
export function writtenOf<T = AnyRecord>(
  asked: PivotMeasures<T>,
  meta?: Meta | null,
): Readonly<Record<string, WrittenFigure>> {
  if (!Array.isArray(asked)) return asked as Readonly<Record<string, WrittenFigure>>;
  return Object.fromEntries(
    (asked as readonly string[]).flatMap((field) => {
      const fold = foldOf(meta, field);
      return fold === undefined ? [] : [[field, fold] as const];
    }),
  );
}

/** The ones whoever has the rows is asked for, and says whether it works them out. The ones made of
 *  others are worked out here. */
export function measuresOf<T = AnyRecord>(
  asked: PivotMeasures<T>,
  meta?: Meta | null,
): Record<string, Measure> {
  return Object.fromEntries(
    Object.entries(writtenOf(asked, meta)).filter(
      (one): one is [string, Measure] => !isWorkedOut(one[1]),
    ),
  );
}

/** What was worked out of a group, as it is drawn: what it is called, and its value in words. */
export type Figure = {
  /** Its name among what a group holds (`bucket.measures`). */
  readonly name: string;
  /** What a person reads: its field's label, or the name it was asked under. */
  readonly label: string;
  /** Two groups together are the sum of theirs: of a sum and a count, never of an average. */
  readonly isAdditive: boolean;
  /** «Bs 1.204.933,00»; `null` when there is none. */
  readonly textOf: (value: unknown) => string | null;
  /** «Bs 1,2 M», where room is short. */
  readonly shortTextOf: (value: unknown) => string | null;
};

const COUNTS: ReadonlySet<MeasureFunction> = new Set(["count", "count_distinct"]);
const ADDITIVE: ReadonlySet<MeasureFunction> = new Set(["sum", "count"]);

type Texts = Pick<Figure, "textOf" | "shortTextOf">;

/** How many is a whole number, whatever the field it was counted over holds. */
const countTexts = (locale: string | undefined): Texts => ({
  textOf: (value) => numberTextOf(value, locale),
  shortTextOf: (value) => compactTextOf(Number(value), locale),
});

/** How a figure made of others reads, when it says so itself. */
const CALCULATED: Readonly<Record<CalculatedAs, (locale: string | undefined) => Texts>> = {
  number: countTexts,
  percent: (locale) => {
    const textOf = (value: unknown) => percentTextOf(value, locale);
    return { textOf, shortTextOf: textOf };
  },
  growth: (locale) => {
    const textOf = (value: unknown) => percentTextOf(value, locale, { signed: true });
    return { textOf, shortTextOf: textOf };
  },
};

/**
 * How what was worked out reads — its name, its value with its field's currency and decimals —, for
 * whoever draws a group, a crossing or a stage.
 *
 *     const [average] = figuresOf({ "Average ticket": measure.avg("amount") }, saleMeta, "es-BO");
 *     `${average.label} ${average.textOf(bucket.measures["Average ticket"])}`   // «Average ticket Bs 41,50»
 */
export function figuresOf(
  written: Readonly<Record<string, WrittenFigure>>,
  meta: Meta | null | undefined,
  locale?: string,
): readonly Figure[] {
  /** How one reads: by its field, by what it says of itself, or as the first it is made of. */
  const textsOf = (one: WrittenFigure | undefined): Texts => {
    // «count» is no figure of one's own: how many rows.
    if (one === undefined) return countTexts(locale);
    if (isWorkedOut(one))
      return one.as === undefined
        ? textsOf(written[one.from[0] ?? ""])
        : CALCULATED[one.as](locale);
    const { function: folds, field } = one;
    if (COUNTS.has(folds)) return countTexts(locale);
    return {
      textOf: (value) => textOf(meta, field, value, locale),
      shortTextOf: (value) => shortTextOf(meta, field, value, locale),
    };
  };
  return Object.entries(written).map(([name, one]): Figure => ({
    name,
    label: fieldMetaOf(meta, name) === undefined ? name : fieldLabelOf(meta, name, locale),
    isAdditive: !isWorkedOut(one) && ADDITIVE.has(one.function),
    ...textsOf(one),
  }));
}

/** What a group's figures read as: «Total 1.204.933,00 · Saldo 12,50». */
export function detailOf(
  figures: readonly Figure[],
  values: Readonly<Record<string, unknown>> | undefined,
): string | undefined {
  const parts = figures.flatMap(({ name, label, textOf: written }) => {
    const text = written(values?.[name]);
    return text === null ? [] : [`${label} ${text}`];
  });
  return parts.length === 0 ? undefined : parts.join(" · ");
}
