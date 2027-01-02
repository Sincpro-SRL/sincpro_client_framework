"use client";

import {
  type Figure,
  groupKeyOf,
  isGroupedAnswer,
  levelQuestion,
  type Measures,
} from "@sincpro/client-framework/domains/collections/entrypoints";
import { withWorkedOut } from "@sincpro/client-framework/domains/collections/entrypoints/internal";
import { changeNamesOf } from "@sincpro/client-framework/domains/contracts/entrypoints";
import type { ChoiceOf } from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  type RecordStage,
  stagesOf,
} from "@sincpro/client-framework/domains/records/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useFigures } from "@sincpro/client-framework/domains/screens/infrastructure/use-figures";
import { useWrites } from "@sincpro/client-framework/domains/screens/infrastructure/use-writes";
import type { Collection } from "@sincpro/client-framework/domains/screens/services/use-collection";
import type { Bucket, Criteria, Fields } from "@sincpro/criteria";
import { useEffect, useState } from "react";

/** A stage and how many records stand in it. */
export type CountedStage = RecordStage & {
  /** `undefined` until it is counted, and when it could not be: never a zero nobody counted. */
  count: number | undefined;
  /** What was worked out of them, by its name (`measures`). None in an empty stage. */
  measures: Readonly<Record<string, unknown>> | undefined;
};

/** How many records stand in each stage, and how that reading went. */
export type StageCounts = {
  stages: readonly CountedStage[];
  /** What each stage works out, as it is drawn: its name, and its value in words. */
  figures: readonly Figure[];
  /** The first count is on its way. Asked again, the counts on screen stay until the answer. */
  loading: boolean;
};

/** Values of old records the model does not name any more, counted beside its stages. */
const RETIRED_VALUES = 20;

/**
 * How many records of a list stand in each stage of their way — «Invoice 4 · Packing list 3 ·
 * Shipped 0» —, counted by the SERVER, all of them in ONE grouped question.
 *
 *     const { stages } = useStages(collection, "state", { exits: ["cancelled"] });
 *
 * `measures` is what each stage works out in that same question — how many AND how much.
 *
 * Context: an application showed its process as a figure per state, over a list of states copied
 * from the backend: one added there was missing here, in silence. To ask once instead of once per
 * figure it had to bend a pivot into a single column, and it added up the amounts there too. The stages are the model's, in its order, the empty ones too — «nobody is waiting
 * there» is an answer. It counts the list's own search without its pin (`collection.searched`), so
 * looking at one stage does not empty the others, and it follows every write and the process's
 * context.
 */
export function useStages<T extends object, Name extends Fields<NoInfer<T>>>(
  collection: Collection<T>,
  field: Name,
  options: {
    /** The values that are ways out, not stages. */
    exits?: readonly ChoiceOf<T[Name]>[] | undefined;
    /** Exactly these stages, in this order. */
    only?: readonly ChoiceOf<T[Name]>[] | undefined;
    /** What is worked out of each stage: fields, or figures of one's own by their name. None by
     *  default. */
    measures?: Measures<T> | undefined;
  } = {},
): StageCounts {
  const { context } = useGlobalContext();
  const { definition, meta, locale, read } = collection;
  const [counts, setCounts] = useState<ReadonlyMap<string, Bucket<T>> | null>(null);
  // There were more groups than the answer brought: a stage that is not in it was not counted.
  const [isCut, setIsCut] = useState(false);
  const [loading, setLoading] = useState(true);
  const writes = useWrites(changeNamesOf(definition));

  const {
    pagination: _page,
    order: _order,
    ...asked
  } = collection.searched ?? collection.question;
  // By its content: the question is built on every render.
  const question = JSON.stringify(asked);
  // A group per value, one for the records with none, and room for the values the model no longer
  // names and old records still hold: each takes a group, and could leave a stage out.
  const known = stagesOf(meta, field).length;
  const limit = known + 1 + RETIRED_VALUES;
  const { measures, workedOut, figures } = useFigures(
    collection,
    (options.measures ?? []) as Measures,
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
        { counted: true, measures },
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
    stages: stagesOf(meta, field, { ...options, locale }).map((one) => {
      const answered = counts?.get(one.id);
      const [held] = withWorkedOut(answered === undefined ? [] : [answered], workedOut);
      return {
        ...one,
        count: counts === null ? undefined : (held?.count ?? (isCut ? undefined : 0)),
        measures: held?.measures,
      };
    }),
    figures,
    loading,
  };
}
