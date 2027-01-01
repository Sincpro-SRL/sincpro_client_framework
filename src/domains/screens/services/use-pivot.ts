"use client";

import type { GroupLevel } from "@sincpro/client-framework/domains/collections/entrypoints";
import {
  areGroups,
  measuresOf,
  NotGrouped,
  sumsOf,
} from "@sincpro/client-framework/domains/collections/entrypoints";
import { namesOf } from "@sincpro/client-framework/domains/contracts/entrypoints/internal";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useWrites } from "@sincpro/client-framework/domains/screens/infrastructure/use-writes";
import type { Collection } from "@sincpro/client-framework/domains/screens/services/use-collection";
import type { AnyRecord, Bucket, Criteria, Measure } from "@sincpro/criteria";
import { useCallback, useEffect, useState } from "react";

/** The two fields a set is crossed by, and what is added up in each crossing. */
export type PivotAxes = {
  rows: GroupLevel;
  columns: GroupLevel;
  /** The fields added up in each crossing. Without it, the figures the model computes. */
  measures?: readonly string[];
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
  measures: readonly string[];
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
 *     const pivot = usePivot(collection, { rows: { field: "state" }, columns: { field: "payment" } });
 *     pivot.crossed   // [{ value: "paid", count: 187, measures, groups: [{ value: "cash", … }] }]
 *     pivot.columns   // [{ value: "cash", count: 340, measures }, …]
 */
export function usePivot<T extends AnyRecord>(
  collection: Collection<T>,
  axes: PivotAxes | null,
): PivotReading<T> {
  const { context } = useGlobalContext();
  const [asked, setAsked] = useState(0);
  const reload = useCallback(() => setAsked((times) => times + 1), []);
  const [state, setState] = useState<Omit<PivotReading<T>, "measures" | "reload">>({
    status: "idle",
    crossed: [],
    columns: [],
    error: null,
  });
  const { pagination: _page, ...unpaged } = collection.question;
  const question = JSON.stringify(unpaged);
  const measures = axes?.measures ?? sumsOf(collection.meta);
  const sums = measures.join(",");
  // Each by the function the model adds it up with (`total`), as text: compared by content.
  const measured =
    sums === "" ? "" : JSON.stringify(measuresOf(sums.split(","), collection.meta));
  const shape = axes === null ? "" : JSON.stringify([axes.rows, axes.columns]);
  const waiting = axes !== null && axes.measures === undefined && collection.meta === null;
  // Written by anyone — a save, a use case, a panel beside: the crossing is counted again.
  const { definition, read } = collection;
  const writes = useWrites(namesOf(definition.name, definition.search));
  const { key } = definition;

  useEffect(() => {
    if (shape === "") {
      setState({ status: "idle", crossed: [], columns: [], error: null });
      return;
    }
    const aborter = new AbortController();
    setState((now) => ({ ...now, status: "loading", error: null }));
    if (waiting) return () => aborter.abort();
    const [rows, columns] = JSON.parse(shape) as [GroupLevel, GroupLevel];
    const grouped = (levels: readonly GroupLevel[]): Criteria<Bucket<T>> =>
      ({
        ...(JSON.parse(question) as Criteria<T>),
        grouping: {
          group_by: levels.map((level) => ({ ...level })),
          ...(measured === ""
            ? {}
            : { measures: JSON.parse(measured) as Record<string, Measure> }),
          pagination: { limit: MAX_KEYS },
        },
        pagination: { limit: 1 },
      }) as never;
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

  return { ...state, measures, reload };
}
