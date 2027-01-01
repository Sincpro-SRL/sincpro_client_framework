import type { FieldStates } from "@sincpro/client-framework/domains/records/domain/field-state";
import type { Advice } from "@sincpro/client-framework/domains/records/domain/refusals";
import type { AnyRecord } from "@sincpro/criteria";

/**
 * What a change makes of the rest of a record, while a person types: the values it computes, each
 * field's state — whether it is seen, written, asked for; a list's lines in `items` — and what the
 * domain warns of. What is not said stays as it was. sincpro_framework's `ResponsePreviewEntity`.
 */
export type Preview = { values?: AnyRecord; states?: FieldStates; warnings?: Advice[] };
