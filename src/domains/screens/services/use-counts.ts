"use client";

import type { RecordsWith } from "@sincpro/client-framework/domains/entities/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useLatest } from "@sincpro/client-framework/domains/screens/infrastructure/use-latest";
import { readPage } from "@sincpro/client-framework/domains/server/entrypoints";
import type { Expression } from "@sincpro/criteria";
import { useEffect, useState } from "react";

/** One question to count: the records of `entity` that `where` keeps. */
export type CountAsked = { entity: RecordsWith<"search">; where: Expression };

/**
 * How many records each question keeps, asked together — a record's smart buttons («Sus pagos 4»,
 * «Cuotas pendientes 2»), as many as the record has. `null` while it is asked, or when the server
 * did not answer one.
 *
 *     const [pagos, cuotas] = useCounts([
 *       { entity: pagos, where: { field: "colegiado_id", operator: "=", value: id } },
 *       { entity: cuotas, where: pendientesDe(id) },
 *     ]);
 *
 * Context: `useCount` is a listing of one, so a screen counted one question per hook — and a
 * record's links, whose number and questions depend on the record, ended as hooks an application
 * passed as data (`useEnlaces`). The questions here are data, read again when they or the
 * process's context change.
 */
export function useCounts(asked: readonly CountAsked[]): readonly (number | null)[] {
  const { operations, context } = useGlobalContext();
  // The questions by their content: a new array of the same questions asks nothing again.
  const key = JSON.stringify(asked.map((one) => [one.entity.key, one.where]));
  // The entities of the questions now: the key says which, the latest render says what they are.
  const entities = useLatest(asked.map((one) => one.entity));
  const [counted, setCounted] = useState<{ key: string; values: (number | null)[] }>();
  useEffect(() => {
    const questions = JSON.parse(key) as [string, Expression][];
    if (questions.length === 0) return;
    let current = true;
    void Promise.all(
      questions.map(([, where], at) =>
        readPage(operations, entities.current[at]!, {
          selection: where,
          count: "exact",
          pagination: { limit: 1 },
        }).then(
          (page) => page.count?.value ?? null,
          () => null,
        ),
      ),
    ).then((values) => {
      if (current) setCounted({ key, values });
    });
    return () => void (current = false);
  }, [operations, key, context, entities]);
  return counted?.key === key ? counted.values : asked.map(() => null);
}
