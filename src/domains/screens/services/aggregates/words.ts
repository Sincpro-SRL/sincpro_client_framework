import {
  clientCopy,
  nameHeldBy,
  placeLabelOf,
  placeLabelsOf,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  explain,
  fieldErrorsOf,
  type RecordDefinition,
  refusalOf,
} from "@sincpro/client-framework/domains/records/entrypoints";
import type { AnyRecordReading } from "@sincpro/client-framework/domains/screens/services/aggregates/declaration";
import type { Aggregates } from "@sincpro/client-framework/domains/screens/services/aggregates/use-aggregates";
import type { RecordReading } from "@sincpro/client-framework/domains/screens/services/use-record";
import { nameOf } from "@sincpro/criteria";

/*
 * What a screen of several aggregates tells a person about them: what each is called, what a save waits
 * for and what the last one left undone. A browser and a phone draw the same sentence.
 */

/** A record, as far as it takes to call it by its name. */
type Named = Pick<RecordReading<object>, "id" | "isNew" | "meta" | "record" | "locale"> & {
  definition: Pick<RecordDefinition, "name">;
};

/**
 * What a record is called in a sentence about several: what it is, and which one.
 *
 *     aggregateNameOf(records.invoice)   -> "Invoice F-118"
 *     aggregateNameOf(records.invoice)   -> "Invoice"          // new, or still without a number
 *
 * A name that already says what it is does not say it twice («Invoice F-118», never «Invoice Invoice
 * F-118»). One whose structure nobody said is called by what it was defined with, or by its key.
 */
export function aggregateNameOf({
  definition,
  id,
  isNew,
  meta,
  record,
  locale,
}: Named): string {
  const model = nameOf(meta, locale) || (definition.name ?? "");
  const held = isNew || record === null ? "" : nameHeldBy(meta, record, locale);
  const own = held ?? (model === "" ? id : "");
  return own.toLowerCase().startsWith(model.toLowerCase()) ? own : `${model} ${own}`.trim();
}

/**
 * The required fields a save waits for, as a person calls them: and whose each one is, when the save
 * stores more than one.
 *
 *     missingOfAggregates(aggregates)   -> ["Tax number (Invoice F-118)"]
 */
export function missingOfAggregates({ missing, pending }: Aggregates): string[] {
  return missing.flatMap(({ reading, fields }) => {
    const labels = placeLabelsOf(reading.meta, fields, reading.edit.values, reading.locale);
    return pending.length > 1
      ? labels.map((label) => `${label} (${aggregateNameOf(reading)})`)
      : labels;
  });
}

/** Why one was refused: somebody stored it first, what was said of its fields — nothing of the ones
 *  written again since —, or of the whole. */
function reasonOf({ edit, meta, locale }: AnyRecordReading): string {
  if (edit.conflict) return clientCopy().record.conflict;
  if (edit.failure == null) return "";
  if (Object.keys(fieldErrorsOf(edit.failure)).length === 0) return refusalOf(edit.failure);
  return Object.entries(edit.errors)
    .map(([place, message]) => {
      const label = placeLabelOf(meta, place, edit.values, locale);
      return label === undefined ? message : `${label}: ${message}`;
    })
    .join(" ");
}

/** Why one use case for all was refused: what was said of it and of any field, which no form on screen
 *  says; or, when nobody said anything, what kind of refusal it was. */
function reasonOfAll(failure: unknown): string {
  if (failure == null) return "";
  const ofFields = Object.values(fieldErrorsOf(failure));
  // What was said of a field says already what happened.
  return ofFields.length === 0
    ? refusalOf(failure)
    : [explain(failure).sentence, ...ofFields].filter(Boolean).join(" ");
}

/**
 * What the last save left undone, in a sentence: the ones it stored, the one it did not and why. `null`
 * when it left nothing, and once what it left was discarded.
 *
 *     refusalOfAggregates(aggregates)
 *     // "Saved: Sale 42. Not saved: Invoice F-118. Tax number: digits only."
 *
 * Stored by one use case for all (`store`), none was: it names them all.
 */
export function refusalOfAggregates({ answer, pending }: Aggregates): string | null {
  if (answer === undefined || answer.isComplete) return null;
  const { refused, saved, failure } = answer;
  const left = refused === null ? pending : pending.filter((one) => one === refused);
  // An empty required field is said beside the save, which waits for it.
  if (left.length === 0 || (refused?.edit.missing.length ?? 0) > 0) return null;
  const said = clientCopy().record.refusedTogether(
    left.map(aggregateNameOf),
    saved.map(aggregateNameOf),
  );
  return `${said} ${refused === null ? reasonOfAll(failure) : reasonOf(refused)}`.trim();
}
