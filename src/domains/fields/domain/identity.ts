import type { AnyRecord, Meta } from "@sincpro/criteria";

/**
 * What says which field tells a record from another: its structure, or a definition of a collection,
 * a record or an entity — that knows it before the structure arrives.
 */
export type KeySource =
  Meta | { readonly identity: string; readonly meta?: Meta | undefined };

export function metadataOf(source: KeySource | null | undefined): Meta | undefined {
  return source && "fields" in source ? source : source?.meta;
}

/**
 * The field a record is fetched by: the natural key its model names (`get_id`, an entity's
 * `DEFAULT_GET_ID` — an account's `code`), else its identity.
 *
 *     keyFieldOf(invoiceMeta)   -> "id"
 *     keyFieldOf(accountMeta)   -> "code"
 *     keyFieldOf(null)          -> "id"     the definition has not arrived
 *
 * Context: the same expression was written in twenty places, and a list wrote another one — its
 * rows opened, and were chosen, by their identity —: a row of an entity with a natural key asked
 * the server for a record it finds by its code. It is NOT what another record points at it by
 * (`identityFieldOf`).
 */
export function keyFieldOf(source: KeySource | null | undefined): string {
  return metadataOf(source)?.get_id || source?.identity || "id";
}

/** The field that says which record it is to the others: what a many2one holds (`identified_by`), a
 *  tree's child of its parent, and what a line of a record is matched by when it is saved. */
export function identityFieldOf(meta: KeySource | null | undefined): string {
  return meta?.identity || "id";
}

/** The field that names a record on a table, a row or a bar: the one its model displays, else its
 *  key. As text, with every other fallback, it is `recordNameOf`. */
export function nameFieldOf(meta: Meta | null | undefined): string {
  return meta?.display || keyFieldOf(meta);
}

/**
 * A value as the text that tells it from another: `""` for none, a structure by what it holds.
 *
 *     keyTextOf("BO")   -> "BO"
 *     keyTextOf(7)      -> "7"
 *     keyTextOf(null)   -> ""
 *
 * Context: written by hand in each place, a value that was not there keyed as «undefined» and
 * every structure as «[object Object]»: two of them were one.
 */
export function keyTextOf(value: unknown): string {
  if (value === null || value === undefined) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** The key of one record, as text — of one that came without the field its model names, the `id`
 *  every record carries —; `""` for one that has none yet. */
export function recordKeyOf(meta: KeySource | null | undefined, record: object): string {
  const values = record as AnyRecord;
  return keyTextOf(values[keyFieldOf(meta)] ?? values["id"]);
}
