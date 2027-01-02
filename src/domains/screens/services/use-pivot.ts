"use client";

import {
  type Crossing,
  type Figure,
  type GroupWords,
  type PivotAxes,
  type PivotMeasures,
  sumsOf,
} from "@sincpro/client-framework/domains/collections/entrypoints";
import {
  askedPivotOf,
  askPivot,
  type CrossedAnswer,
  crossingOf,
  type PivotShape,
  unnamedRecords,
  type WorkedOutFigures,
} from "@sincpro/client-framework/domains/collections/entrypoints/internal";
import { changeNamesOf } from "@sincpro/client-framework/domains/contracts/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useFigures } from "@sincpro/client-framework/domains/screens/infrastructure/use-figures";
import { useWrites } from "@sincpro/client-framework/domains/screens/infrastructure/use-writes";
import type { Collection } from "@sincpro/client-framework/domains/screens/services/use-collection";
import { useNamesOf } from "@sincpro/client-framework/domains/screens/services/use-name-of";
import type { Bucket, Criteria } from "@sincpro/criteria";
import { useCallback, useEffect, useMemo, useState } from "react";

/** A pivot on screen: its rows, its columns, where they meet, and how its reading stands. */
export type PivotReading<T> = Crossing<T> & {
  status: "idle" | "loading" | "ready" | "failed";
  /** What was worked out of each, as it is drawn: its name, and its value in words. */
  figures: readonly Figure[];
  error: unknown;
  /** Asks the crossing again, as `Collection.reload` does its rows: after a failure. */
  reload: () => void;
};

/** What was answered last, and what each side of it was split by. */
type Held<T> = {
  status: PivotReading<T>["status"];
  answer: CrossedAnswer<T>;
  shape: PivotShape;
  error: unknown;
};

const NOTHING = {
  crossed: [],
  above: [],
  byColumn: [],
  total: { field: "", value: null, count: 0, criteria: {} },
  rowsCount: null,
};
const UNREAD = {
  status: "idle",
  answer: NOTHING,
  shape: { rows: [], columns: [], subtotals: false },
  error: null,
};

/** What the figures made of others came to, in every line and every crossing. */
function saidBy<T>(
  { rows, columns, cellOf, total: everything }: Crossing<T>,
  names: readonly string[],
): string {
  if (names.length === 0) return "";
  const of = (one: Bucket<T> | undefined) => names.map((name) => one?.measures?.[name]);
  return JSON.stringify([
    of(everything),
    columns.map(({ total }) => of(total)),
    rows.map((row) => [of(row.total), columns.map((column) => of(cellOf(row, column)))]),
  ]);
}

/**
 * The rows, the columns and the crossings of an answer: the same object while they say the same. A figure
 * made with a function written where it is drawn is worked out on every draw, and a chart is not drawn
 * again for that.
 */
function useCrossing<T>(
  { answer, shape }: Pick<Held<T>, "answer" | "shape">,
  workedOut: WorkedOutFigures,
  words: GroupWords,
): Crossing<T> {
  const next = useMemo(
    () => crossingOf(answer, shape, workedOut, words),
    [answer, shape, workedOut, words],
  );
  const said = useMemo(
    () =>
      saidBy(
        next,
        workedOut.map(([name]) => name),
      ),
    [next, workedOut],
  );
  const [kept, keep] = useState({ answer, words, said, crossing: next });
  if (kept.answer === answer && kept.words === words && kept.said === said)
    return kept.crossing;
  keep({ answer, words, said, crossing: next });
  return next;
}

/** How its rows and its columns read: by the structure of its set, in the language of the screen, and
 *  the records that came with their key alone by their names, asked for together. */
function useWords<T>(
  { answer, shape }: Pick<Held<T>, "answer" | "shape">,
  { meta, locale }: Pick<Collection<object>, "meta" | "locale">,
): GroupWords {
  const nameOf = useNamesOf([
    ...unnamedRecords(answer.crossed, shape.rows, meta),
    ...unnamedRecords(answer.byColumn, shape.columns, meta),
  ]);
  return useMemo(() => ({ meta, locale, nameOf }), [meta, locale, nameOf]);
}

/**
 * A list's set crossed by two sides — state by month, region and product by quarter —, counted and
 * worked out by whoever has the rows over every one that matches, never the page.
 *
 * Context: folding the rows in hand would answer «12 paid» for a set of 187. So the collection's
 * question (scope, search, filter) is asked twice: grouped by both sides — each crossing, and what each
 * row is in all — and by the columns alone. No cell is added up here.
 *
 *     const { rows, columns, cellOf, figures } = usePivot(collection, {
 *       rows: "state",
 *       columns: [["sold_on", "month"]],
 *     });
 *     rows.map((row) => columns.map((column) => cellOf(row, column)?.measures?.amount));
 *     rows[0].names     // ["Paid"]: what it is called, and every group it is inside of
 *     rows[0].total     // { value: "paid", count: 187, measures, criteria }: that state, in all
 *     total             // { count: 340, measures }: every state
 *     figures[0]        // { name: "amount", label: "Amount", textOf: (value) => "Bs 41,50" }
 *
 * - With no `columns`, each row has its own figures: what was collected of each state, in one
 *   question.
 * - Several levels a side: `["region", "product"]`. Each line knows the ones it is inside of (`path`),
 *   and with `subtotals` each region is a line too, before its products.
 * - The ten that sold most: `order: "-Sold", limit: 10`. Only some: `whereMeasures`.
 * - A figure made of others, once they are answered: a margin (`calculated`), what part each one is
 *   (`shareOf`), how much more than the month before (`growthOf`).
 */
export function usePivot<T extends object, const Name extends string = never>(
  collection: Collection<T>,
  axes: PivotAxes<NoInfer<T>, Name> | null,
): PivotReading<T> {
  const { context } = useGlobalContext();
  const [times, setTimes] = useState(0);
  const reload = useCallback(() => setTimes((now) => now + 1), []);
  const [held, setHeld] = useState<Held<T>>(UNREAD as Held<T>);
  const { definition, meta, read } = collection;
  const { key, identity } = definition;
  // The first level hides descendants. A pinned filter already reads the tree flat.
  const { pagination: _page, ...unpaged } = collection.tree?.isShown
    ? (collection.searched ?? collection.question)
    : collection.question;
  const question = JSON.stringify(unpaged);
  const { measures, workedOut, figures } = useFigures(
    collection,
    (axes?.measures ?? sumsOf(meta)) as PivotMeasures,
  );
  // Written where it is drawn, it is another object on every draw: by what it says.
  const asked =
    axes === null ? "" : JSON.stringify(askedPivotOf(axes as PivotAxes, measures));
  const waiting = axes !== null && axes.measures === undefined && meta === null;
  // Written by anyone — a save, a use case, a panel beside: the crossing is counted again.
  const writes = useWrites(changeNamesOf(definition));

  useEffect(() => {
    if (asked === "") {
      setHeld(UNREAD as Held<T>);
      return;
    }
    const aborter = new AbortController();
    setHeld((now) => ({ ...now, status: "loading", error: null }));
    if (waiting) return () => aborter.abort();
    const pivot = JSON.parse(asked) as ReturnType<typeof askedPivotOf>;
    askPivot<T>(
      (one) => read<Bucket<T>>(one as never, aborter.signal),
      { key, identity },
      JSON.parse(question) as Criteria<T>,
      pivot,
      aborter.signal,
    ).then(
      (answer) => {
        if (!aborter.signal.aborted)
          setHeld({ status: "ready", answer, shape: pivot, error: null });
      },
      (error: unknown) => {
        if (!aborter.signal.aborted)
          setHeld({ ...(UNREAD as Held<T>), status: "failed", error });
      },
    );
    return () => aborter.abort();
  }, [read, key, identity, question, asked, waiting, context, writes, times]);

  const crossing = useCrossing(held, workedOut, useWords(held, collection));
  const { status, error } = held;
  return { ...crossing, status, error, figures, reload };
}
