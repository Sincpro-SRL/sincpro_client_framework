import type { Dropped, Meta, Page } from "@sincpro/criteria";

/**
 * The keys of sincpro_framework's answer that are not its record: the envelope. What is left is
 * the record's own field, named after its model (`issue`, `issues`).
 */
export const ENVELOPE_KEYS = [
  "cursor",
  "count",
  "model_version",
  "dropped",
  "draft",
  "missing",
] as const;

export type EnvelopeKey = (typeof ENVELOPE_KEYS)[number];

const ENVELOPE = new Set<string>(ENVELOPE_KEYS);

/**
 * The caller's draft of a record (sincpro_framework's `DraftState`): the version the next edit
 * names, the stored version it started from, and whether the record moved on since (`stale`).
 * `values` only when a server answers them apart from the record — sincpro_framework answers the
 * record FROM the draft instead.
 */
export type Draft = {
  values?: Record<string, unknown>;
  version: number;
  origin_version?: number;
  saved_at?: string;
  stale?: boolean;
};

/** One record as sincpro_framework answers it (`ResponseRecord`): the record, its model. */
export type One<T> = {
  record: T;
  meta: Meta | null;
  dropped: Dropped[];
  /** What this caller kept of an edit between requests (sincpro_framework `Drafts`). */
  draft: Draft | null;
};

/** An answer that is not the one record it was asked for: none, or more than one field of its own. */
export class RecordNotAnswered extends Error {
  static readonly failureKind = "unknown_outcome";

  constructor(
    readonly from: string,
    readonly own: readonly string[],
  ) {
    super(
      `${from} answered ${own.length} fields of its own (${own.join(", ")}); a record answers one`,
    );
    this.name = "RecordNotAnswered";
  }
}

/** The fields of an answer that are not its envelope. */
export function ownFieldsOf(answer: Readonly<Record<string, unknown>>): string[] {
  return Object.keys(answer).filter((key) => !ENVELOPE.has(key));
}

/**
 * One record as a `Get` answers it — the one field of its own, beside the envelope —, with the
 * definition of its model, what was dropped of it and the caller's draft.
 *
 *     recordOf({ issue: { id: "i1" }, model_version: "3", draft: null }, meta, "project.QueryGetIssue")
 *       ->  { record: { id: "i1" }, meta, dropped: [], draft: null }
 *
 * Context: the same reading over every wire — REST's `one`, an entity's `get` over any
 * `OperationTransport` —, as criteria's `pageFrom` reads a page whatever brought it.
 */
export function recordOf<T>(answer: unknown, meta: Meta | null, from: string): One<T> {
  const fields = (answer ?? {}) as Readonly<Record<string, unknown>>;
  const own = ownFieldsOf(fields);
  const [key] = own;
  if (own.length !== 1 || key === undefined) throw new RecordNotAnswered(from, own);
  return {
    record: fields[key] as T,
    meta,
    dropped: (fields["dropped"] as Dropped[] | undefined) ?? [],
    draft: (fields["draft"] as Draft | undefined) ?? null,
  };
}

/**
 * What a question of many is answered with: a page — the rows it asked for, what goes on after them
 * (`cursor`) and how many there are (`count`) —, or an array, which is EVERY row there is: whoever
 * asked then searches, orders, pages and groups them itself.
 */
export type RowsAnswer<Row> = readonly Row[] | (Pick<Page<Row>, "rows"> & Partial<Page<Row>>);

/** An answer as a whole page: what it does not say is that there is nothing of it. */
export function pageOf<Row>(
  answer: Exclude<RowsAnswer<Row>, readonly Row[]>,
  meta: Meta | null,
): Page<Row> {
  return { cursor: null, count: null, dropped: [], ...answer, meta: answer.meta ?? meta };
}
