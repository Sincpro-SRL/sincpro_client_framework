"use client";

import type { SummaryFields } from "@sincpro/client-framework/domains/contracts/entrypoints";
import { knownModelOf } from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  type RecordSummary,
  summaryOf,
} from "@sincpro/client-framework/domains/records/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import type { AnyRecord, Meta } from "@sincpro/criteria";
import { useCallback } from "react";

/** What says which fields of a record are its summary: a collection, a record or an entity. */
type Summarized = {
  readonly key: string;
  readonly meta?: Meta | undefined;
  readonly summary: SummaryFields;
};

/**
 * The summary of any record of a structure, read with what this application already knows of it
 * (a list or a record of it was read, or `metas` preloaded it) and in its language.
 *
 * Context: a function, not a summary, so a list of N rows asks once and summarizes each row.
 * The structure is looked up on every call: it may arrive after the first render (the first page
 * of a list brings it), and the next render of whoever holds the rows reads it.
 *
 *     const summarize = useSummaryOf(contactos);
 *     <RecordCard {...cardOf(summarize(row))} />
 */
export function useSummaryOf(
  of: Summarized,
): (record: AnyRecord, meta?: Meta | null) => RecordSummary {
  const { metas, locale } = useGlobalContext();
  return useCallback(
    (record, meta) =>
      summaryOf(meta ?? knownModelOf(metas, of) ?? null, record, {
        fields: of.summary,
        locale,
      }),
    [metas, of, locale],
  );
}
