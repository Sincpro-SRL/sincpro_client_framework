"use client";

import type { GroupLevel } from "@sincpro/client-framework/domains/listings/entrypoints";
import {
  areGroups,
  measuresOf,
  NotGrouped,
  sumsOf,
} from "@sincpro/client-framework/domains/listings/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useWrites } from "@sincpro/client-framework/domains/screens/infrastructure/use-writes";
import {
  type Listing,
  listingKeyOf,
  readerOf,
} from "@sincpro/client-framework/domains/screens/services/use-listing";
import type { AnyRecord, Bucket, Criteria, Measure } from "@sincpro/criteria";
import { useCallback, useEffect, useMemo, useState } from "react";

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
  /** Asks the crossing again, as `Listing.reload` does its rows: after a failure. */
  reload: () => void;
};

/** The most groups an axis answers: a pivot of ten thousand rows is a list. */
const MAX_KEYS = 100;

/**
 * A list's set crossed by two fields — state by month, customer by payment — counted and added
 * up by the SERVER over every row that matches, never the page.
 *
 * Context: web-ui draws a pivot two ways: `spec` folds the rows IN HAND, `folded` draws one
 * already folded. Folding the page would answer «12 paid» for a set of 187 — the rule of
 * grouping (`AGENTS.md`). So the listing's question (scope, search, filter) goes to the server
 * twice: grouped by both axes (each crossing, and each row's total in the outer group), and by
 * the columns alone (each column's total). No cell is added up here.
 *
 *     const pivot = usePivot(listing, { rows: { field: "state" }, columns: { field: "payment" } });
 *     pivot.crossed   // [{ value: "paid", count: 187, measures, groups: [{ value: "cash", … }] }]
 *     pivot.columns   // [{ value: "cash", count: 340, measures }, …]
 */
export function usePivot<T extends AnyRecord>(
  listing: Listing<T>,
  axes: PivotAxes | null,
): PivotReading<T> {
  const { operations, context } = useGlobalContext();
  const [asked, setAsked] = useState(0);
  const reload = useCallback(() => setAsked((times) => times + 1), []);
  const [state, setState] = useState<Omit<PivotReading<T>, "measures" | "reload">>({
    status: "idle",
    crossed: [],
    columns: [],
    error: null,
  });
  const { pagination: _page, ...unpaged } = listing.question;
  const question = JSON.stringify(unpaged);
  const measures = axes?.measures ?? sumsOf(listing.meta);
  const sums = measures.join(",");
  // Each by the function the model adds it up with (`total`), as text: compared by content.
  const measured =
    sums === "" ? "" : JSON.stringify(measuresOf(sums.split(","), listing.meta));
  const shape = axes === null ? "" : JSON.stringify([axes.rows, axes.columns]);
  const waiting = axes !== null && axes.measures === undefined && listing.meta === null;
  // Written by anyone — a save, a use case, a panel beside: the crossing is counted again.
  const writes = useWrites(listing.entity);
  const entityKey = listing.entity.key;
  const read = useMemo(
    () => readerOf(operations, listing),
    // What it reads is its entity and input (`listingKeyOf`) under its definition.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [operations, listingKeyOf(listing), listing.meta],
  );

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
            error: new NotGrouped(entityKey),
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
  }, [read, entityKey, question, shape, measured, waiting, context, writes, asked]);

  return { ...state, measures, reload };
}
