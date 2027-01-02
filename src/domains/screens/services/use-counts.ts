"use client";

import {
  type CollectionDefinition,
  readCollection,
} from "@sincpro/client-framework/domains/collections/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useLatest } from "@sincpro/client-framework/domains/screens/infrastructure/use-latest";
import { type AnyRecord, type Expression, type Filter, readFilter } from "@sincpro/criteria";
import { useEffect, useState } from "react";

/** One question to count: the ones of `collection` that `where` keeps. */
export type CountAsked = { collection: CollectionDefinition; where: Filter };

/**
 * How many each question keeps, asked together — a record's smart buttons («Sus pagos 4», «Cuotas
 * pendientes 2»), as many as the record has. `null` while it is asked, or when one was not
 * answered.
 *
 *     const [paid, pending] = useCounts([
 *       { collection: payments, where: ["member_id", "=", id] },
 *       { collection: dues, where: pendingOf(id) },
 *     ]);
 *
 * Context: `useCount` is one collection, so a screen counted one question per hook — and a
 * record's links, whose number and questions depend on the record, ended as hooks an application
 * passed as data. The questions here are data, read again when they or the process's context
 * change.
 */
export function useCounts(asked: readonly CountAsked[]): readonly (number | null)[] {
  const { operations, context } = useGlobalContext();
  const key = JSON.stringify(
    asked.map(({ collection, where }) => [collection.key, readFilter(where)]),
  );
  const collections = useLatest(asked.map((one) => one.collection));
  const [counted, setCounted] = useState<{ key: string; values: (number | null)[] }>();
  useEffect(() => {
    const questions = JSON.parse(key) as [string, Expression][];
    if (questions.length === 0) return;
    let current = true;
    void Promise.all(
      questions.map(([, where], at) =>
        readCollection<object, AnyRecord>(
          collections.current[at]!,
          { selection: where, count: "exact", pagination: { limit: 1 } },
          { operations },
        ).then(
          (page) => page.count?.value ?? null,
          () => null,
        ),
      ),
    ).then((values) => {
      if (current) setCounted({ key, values });
    });
    return () => void (current = false);
  }, [operations, key, context, collections]);
  return counted?.key === key ? counted.values : asked.map(() => null);
}
