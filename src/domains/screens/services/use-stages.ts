"use client";

import {
  type Figure,
  groupKeyOf,
  isGroupedAnswer,
  levelQuestion,
  type Measures,
  NotGrouped,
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
import { useCallback, useEffect, useState } from "react";

/** A stage and how many records stand in it. */
export type CountedStage = RecordStage & {
  /** `undefined` until it is counted, and when it could not be: never a zero nobody counted. */
  count: number | undefined;
  /** What was worked out of them, by its name (`measures`). None in an empty stage. */
  measures: Readonly<Record<string, unknown>> | undefined;
};

/** How many records stand in each stage, and how that reading went. */
export type StageCounts = {
  /** `idle` while there is nothing to count: its structure names no stage in that field. `loading`
   *  until the first count. Asked again, the counts on screen stay until the answer. */
  status: "idle" | "loading" | "ready" | "failed";
  /** Why they could not be counted, or `null`. */
  error: unknown;
  /** Counts them again. */
  reload: () => void;
  stages: readonly CountedStage[];
  /** What each stage works out, as it is drawn: its name, and its value in words. */
  figures: readonly Figure[];
};

/** What the last count answered, and how it went. */
type Counted<T> = Pick<StageCounts, "status" | "error"> & {
  /** The collection and the field it counted. */
  of: string;
  /** The groups it brought, by the stage each one is; `null` when it brought none. */
  groups: ReadonlyMap<string, Bucket<T>> | null;
  /** There were more groups than it brought: a stage that is not in it was not counted. */
  isCut: boolean;
};

const UNCOUNTED = { status: "loading", error: null, groups: null, isCut: false } as const;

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
  const { key } = definition;
  const of = JSON.stringify([key, field]);
  const [counted, setCounted] = useState<Counted<T> | null>(null);
  const [times, setTimes] = useState(0);
  const reload = useCallback(() => setTimes((now) => now + 1), []);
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
    const failed = (error: unknown) => {
      if (!aborter.signal.aborted) setCounted({ ...UNCOUNTED, of, status: "failed", error });
    };
    read<Bucket<T>>(
      levelQuestion(
        JSON.parse(question) as Criteria<T>,
        { field },
        { limit },
        { counted: true, measures },
      ) as never,
      aborter.signal,
    ).then((page) => {
      if (aborter.signal.aborted) return;
      // Records answered to a grouped question are not stages: nobody counted them.
      if (!isGroupedAnswer(page)) return failed(new NotGrouped(key));
      const groups = new Map(page.rows.map((one) => [groupKeyOf(one), one]));
      const isCut = (page.groupsCount ?? 0) > groups.size;
      setCounted({ of, status: "ready", error: null, groups, isCut });
    }, failed);
    return () => aborter.abort();
  }, [read, key, of, question, field, known, limit, measures, context, writes, times]);

  // What was counted last is of the field before until this one is.
  const { status, error, groups, isCut } = counted?.of === of ? counted : UNCOUNTED;
  // With no stage there is nothing to count. Whether there is one, its structure says when it comes.
  const isComing = meta === null && collection.status === "loading";
  return {
    status: known > 0 || isComing ? status : "idle",
    error,
    reload,
    stages: stagesOf(meta, field, { ...options, locale }).map((one) => {
      const answered = groups?.get(one.id);
      const [held] = withWorkedOut(answered === undefined ? [] : [answered], workedOut);
      return {
        ...one,
        count: groups === null ? undefined : (held?.count ?? (isCut ? undefined : 0)),
        measures: held?.measures,
      };
    }),
    figures,
  };
}
