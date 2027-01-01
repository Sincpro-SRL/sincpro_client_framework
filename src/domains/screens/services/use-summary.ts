"use client";

import type { Records } from "@sincpro/client-framework/domains/entities/entrypoints";
import { knownModelOf } from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  type RecordSummary,
  summaryOf,
} from "@sincpro/client-framework/domains/records/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import type { AnyRecord, Meta } from "@sincpro/criteria";
import { useCallback } from "react";

/**
 * The summary of any record of an entity, read with the model this application already knows
 * for it (a list or a record of it was read, or `metas` preloaded it) and in its language.
 *
 * Context: a function, not a summary, so a list of N rows asks once and summarizes each row.
 * The model is looked up on every call: it may arrive after the first render (the first page
 * of a list brings it), and the next render of whoever holds the rows reads it.
 *
 *     const summarize = useSummaryOf(contactos);
 *     <RecordCard {...cardOf(summarize(row))} />
 */
export function useSummaryOf<T extends AnyRecord>(
  entity: Records<T>,
): (record: AnyRecord, meta?: Meta | null) => RecordSummary {
  const { metas, locale } = useGlobalContext();
  return useCallback(
    (record, meta) =>
      summaryOf(meta ?? knownModelOf(metas, entity) ?? null, record, {
        fields: entity.summary,
        locale,
      }),
    [metas, entity, locale],
  );
}
