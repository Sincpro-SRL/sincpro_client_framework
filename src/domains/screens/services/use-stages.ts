"use client";

import type { EntityOperations } from "@sincpro/client-framework/domains/entities/entrypoints";
import {
  groupKeyOf,
  isGroupedAnswer,
  levelQuestion,
  measuresOf,
} from "@sincpro/client-framework/domains/listings/entrypoints";
import {
  type RecordStage,
  type StagesAsked,
  stagesOf,
} from "@sincpro/client-framework/domains/records/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useWrites } from "@sincpro/client-framework/domains/screens/infrastructure/use-writes";
import {
  type Listing,
  listingKeyOf,
  readerOf,
} from "@sincpro/client-framework/domains/screens/services/use-listing";
import type { AnyRecord, Bucket, Criteria, Measure } from "@sincpro/criteria";
import { useEffect, useMemo, useState } from "react";

/** A stage and how many records stand in it. */
export type CountedStage = RecordStage & {
  /** `undefined` until it is counted, and when it could not be: never a zero nobody counted. */
  count: number | undefined;
  /** What they add up to, by field (`sums`): the backend's figures. None in an empty stage. */
  measures: Readonly<Record<string, unknown>> | undefined;
};

/** How many records stand in each stage, and how that reading went. */
export type StageCounts = {
  stages: readonly CountedStage[];
  /** The first count is on its way. Asked again, the counts on screen stay until the answer. */
  loading: boolean;
};

/** Values of old records the model does not name any more, counted beside its stages. */
const RETIRED_VALUES = 20;

/**
 * How many records of a list stand in each stage of their way — «Invoice 4 · Packing list 3 ·
 * Shipped 0» —, counted by the SERVER, all of them in ONE grouped question.
 *
 *     const { stages } = useStages(listing, "state", { exits: ["cancelled"] });
 *
 * `sums` names the fields each stage adds up in that same question — how many AND how much.
 *
 * Context: an application showed its process as a figure per state, over a list of states copied
 * from the backend: one added there was missing here, in silence. To ask once instead of once per
 * figure it had to bend a pivot into a single column, and it added up the amounts there too. The stages are the model's, in its order, the empty ones too — «nobody is waiting
 * there» is an answer. It counts the list's own search without its pin (`listing.searched`), so
 * looking at one stage does not empty the others, and it follows every write and the process's
 * context.
 */
export function useStages<
  T extends AnyRecord,
  Operations extends EntityOperations = EntityOperations,
>(
  listing: Listing<T, Operations>,
  field: string,
  options: Pick<StagesAsked, "exits" | "only"> & {
    /** The fields added up in each stage, by the server (as `EntityList sums`). None by default. */
    sums?: readonly string[] | undefined;
  } = {},
): StageCounts {
  const { operations, context } = useGlobalContext();
  const { meta, locale } = listing;
  const [counts, setCounts] = useState<ReadonlyMap<string, Bucket<T>> | null>(null);
  // There were more groups than the answer brought: a stage that is not in it was not counted.
  const [isCut, setIsCut] = useState(false);
  const [loading, setLoading] = useState(true);
  const writes = useWrites(listing.entity);

  const { pagination: _page, order: _order, ...asked } = listing.searched ?? listing.question;
  // By its content: the listing builds its question on every render.
  const question = JSON.stringify(asked);
  // A group per value, one for the records with none, and room for the values the model no longer
  // names and old records still hold: each takes a group, and could leave a stage out.
  const known = stagesOf(meta, field).length;
  const limit = known + 1 + RETIRED_VALUES;
  const measures = JSON.stringify(measuresOf(options.sums ?? [], meta));
  const read = useMemo(
    () => readerOf(operations, listing),
    // What it reads is its entity and input (`listingKeyOf`) under its definition.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [operations, listingKeyOf(listing), meta],
  );

  useEffect(() => {
    // The model says which stages there are: before it, there is nothing to count.
    if (known === 0) return;
    const aborter = new AbortController();
    const answered = (
      next: ReadonlyMap<string, Bucket<T>> | null,
      groups?: number | null,
    ) => {
      if (aborter.signal.aborted) return;
      setCounts(next);
      setIsCut((groups ?? 0) > (next?.size ?? 0));
      setLoading(false);
    };
    read<Bucket<T>>(
      levelQuestion(
        JSON.parse(question) as Criteria<T>,
        { field },
        { limit },
        { counted: true, measures: JSON.parse(measures) as Record<string, Measure> },
      ) as never,
      aborter.signal,
    ).then(
      (page) =>
        answered(
          isGroupedAnswer(page)
            ? new Map(page.rows.map((one) => [groupKeyOf(one), one]))
            : null,
          page.groupsCount,
        ),
      // Why it could not be read, the list says; a figure says it was not counted.
      () => answered(null),
    );
    return () => aborter.abort();
  }, [read, question, field, known, limit, measures, context, writes]);

  return {
    stages: stagesOf(meta, field, { ...options, locale }).map((one) => ({
      ...one,
      count:
        counts === null ? undefined : (counts.get(one.id)?.count ?? (isCut ? undefined : 0)),
      measures: counts?.get(one.id)?.measures,
    })),
    loading,
  };
}
