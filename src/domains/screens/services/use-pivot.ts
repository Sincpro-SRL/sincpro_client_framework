"use client";

import {
  areGroups,
  type Figure,
  figuresOf,
  type Measures,
  measuresOf,
  NotGrouped,
  sumsOf,
} from "@sincpro/client-framework/domains/collections/entrypoints";
import { groupsPageOf } from "@sincpro/client-framework/domains/collections/entrypoints/internal";
import { changeNamesOf } from "@sincpro/client-framework/domains/contracts/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useWrites } from "@sincpro/client-framework/domains/screens/infrastructure/use-writes";
import type { Collection } from "@sincpro/client-framework/domains/screens/services/use-collection";
import {
  type AnyRecord,
  type Bucket,
  type Criteria,
  type Level,
  type Measure,
  readLevel,
  type WrittenLevel,
} from "@sincpro/criteria";
import { useCallback, useEffect, useMemo, useState } from "react";

/** The two fields a set is crossed by, and what is added up in each crossing. */
export type PivotAxes<T = AnyRecord> = {
  rows: WrittenLevel<T>;
  columns: WrittenLevel<T>;
  /** What is worked out of each crossing: fields, or figures of one's own by their name (`Measures`).
   *  Without it, the ones the model computes. */
  measures?: Measures<T> | undefined;
};

/**
 * A crossing as the server answered it: each group of rows with its columns, and the columns'
 * own totals.
 */
export type PivotReading<T> = {
  status: "idle" | "loading" | "ready" | "failed";
  /** Grouped by rows, then columns: a crossing is a row's group's group. */
  crossed: readonly Bucket<T>[];
  /** Grouped by the columns alone: each column's total. */
  columns: readonly Bucket<T>[];
  /** What was worked out of each, as it is drawn: its name, and its value in words. */
  figures: readonly Figure[];
  error: unknown;
  /** Asks the crossing again, as `Collection.reload` does its rows: after a failure. */
  reload: () => void;
};

/** The most groups an axis answers: a pivot of ten thousand rows is a list. */
const MAX_KEYS = 100;

/**
 * A list's set crossed by two fields — state by month, customer by payment — counted and added
 * up by the SERVER over every row that matches, never the page.
 *
 * Context: folding the rows in hand would answer «12 paid» for a set of 187. So the collection's question (scope, search, filter) goes to the server
 * twice: grouped by both axes (each crossing, and each row's total in the outer group), and by
 * the columns alone (each column's total). No cell is added up here.
 *
 *     const pivot = usePivot(collection, { rows: "state", columns: ["sold_on", "month"] });
 *     pivot.crossed   // [{ value: "paid", count: 187, measures, groups: [{ value: "2026-01", … }] }]
 *     pivot.columns   // [{ value: "2026-01", count: 340, measures }, …]
 *     pivot.figures   // [{ name: "amount", label: "Amount", textOf: (value) => "Bs 41,50" }]
 */
export function usePivot<T extends object>(
  collection: Collection<T>,
  axes: PivotAxes<NoInfer<T>> | null,
): PivotReading<T> {
  const { context } = useGlobalContext();
  const [asked, setAsked] = useState(0);
  const reload = useCallback(() => setAsked((times) => times + 1), []);
  const [state, setState] = useState<Omit<PivotReading<T>, "figures" | "reload">>({
    status: "idle",
    crossed: [],
    columns: [],
    error: null,
  });
  const { pagination: _page, ...unpaged } = collection.question;
  const question = JSON.stringify(unpaged);
  const { meta, locale } = collection;
  // As text: written where it is drawn, it is another object on every draw that says the same.
  const measured = JSON.stringify(
    measuresOf<AnyRecord>((axes?.measures ?? sumsOf(meta)) as Measures, meta),
  );
  const figures = useMemo(
    () => figuresOf(JSON.parse(measured) as Record<string, Measure>, meta, locale),
    [measured, meta, locale],
  );
  const shape =
    axes === null ? "" : JSON.stringify([readLevel(axes.rows), readLevel(axes.columns)]);
  const waiting = axes !== null && axes.measures === undefined && meta === null;
  // Written by anyone — a save, a use case, a panel beside: the crossing is counted again.
  const { definition, read } = collection;
  const writes = useWrites(changeNamesOf(definition));
  const { key } = definition;

  useEffect(() => {
    if (shape === "") {
      setState({ status: "idle", crossed: [], columns: [], error: null });
      return;
    }
    const aborter = new AbortController();
    setState((now) => ({ ...now, status: "loading", error: null }));
    if (waiting) return () => aborter.abort();
    const [rows, columns] = JSON.parse(shape) as [Level, Level];
    const grouped = (levels: readonly Level[]): Criteria<Bucket<T>> => {
      const page = groupsPageOf(levels, { limit: MAX_KEYS });
      return {
        ...(JSON.parse(question) as Criteria<T>),
        grouping: {
          group_by: levels.map((level) => ({ ...level })),
          ...(measured === "{}"
            ? {}
            : { measures: JSON.parse(measured) as Record<string, Measure> }),
          pagination: page.groups,
        },
        ...(page.rows === undefined ? {} : { pagination: page.rows }),
      } as never;
    };
    Promise.all([
      read<Bucket<T>>(grouped([rows, columns]), aborter.signal),
      read<Bucket<T>>(grouped([columns]), aborter.signal),
    ]).then(
      ([crossed, byColumn]) => {
        if (aborter.signal.aborted) return;
        // Records answered to a grouped question are not a crossing (`areGroups`).
        if (!areGroups(crossed.rows) || !areGroups(byColumn.rows))
          setState({
            status: "failed",
            crossed: [],
            columns: [],
            error: new NotGrouped(key),
          });
        else
          setState({
            status: "ready",
            crossed: crossed.rows,
            columns: byColumn.rows,
            error: null,
          });
      },
      (error: unknown) => {
        if (!aborter.signal.aborted)
          setState({ status: "failed", crossed: [], columns: [], error });
      },
    );
    return () => aborter.abort();
  }, [read, key, question, shape, measured, waiting, context, writes, asked]);

  return { ...state, figures, reload };
}
