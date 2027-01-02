import {
  fieldAliasesOf,
  fieldPathOf,
  keyFieldOf,
  valueAt,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  errorAt,
  type FieldState,
} from "@sincpro/client-framework/domains/records/entrypoints";
import type { RecordReading } from "@sincpro/client-framework/domains/screens/services/use-record";
import type { AnyRecord, Meta } from "@sincpro/criteria";

/**
 * What holds the fields of a form: a record being edited, or one of its lines in its dialog.
 *
 * Context: a line's dialog drew its fields with a chain of its own, and what the record's form had
 * learned — a file is no text box, a rich text is not its tags, a check says its own refusal — was
 * missing there. Read through this, a field of a line IS a field of a form.
 */
export type FieldsHolder = {
  meta: Meta | null;
  locale: string | undefined;
  /** As on screen. */
  values: AnyRecord;
  state: (name: string) => FieldState;
  /** What the server refused of a field — by either name of a relation —, or of anything under
   *  it. */
  refusalOf: (name: string) => string | undefined;
  /** Where the server points at a field: `receipt/number`, `lines/2/qty`. */
  pathOf: (name: string) => string;
  set: (name: string, value: unknown) => void;
  /** A record chosen in a relation stays beside its key: a line travels whole, and its cell names
   *  what was chosen at once. A record's own form writes the key alone. */
  keepsChosen: boolean;
  /** Whose they are, for what is sent apart from the record (`UploadAbout`). */
  owner: string;
  ownerId: string | null;
};

/** The fields of a record being edited. */
export function fieldsOfRecord<T extends object>(record: RecordReading<T>): FieldsHolder {
  const { meta, locale, definition, id: storedId } = record;
  const { edit } = record as RecordReading<AnyRecord>;
  // A new one has an id before it is stored, the one it was given here (`newEntityId`).
  const id = storedId === "" ? edit.values[keyFieldOf(meta ?? definition)] : storedId;
  return {
    meta,
    locale,
    values: edit.values,
    state: edit.state,
    refusalOf: (name) => errorAt(edit.errors, ...fieldAliasesOf(meta, name)),
    pathOf: fieldPathOf,
    set: edit.set,
    keepsChosen: false,
    owner: meta?.aggregate || (definition.name ?? definition.key),
    ownerId: id === null || id === undefined || id === "" ? null : String(id),
  };
}

/**
 * One field as a form has it now: plain values, and handles that stay the same while the edit
 * does.
 *
 * Context: every field took the whole record, which is another object after each keystroke, so a
 * letter typed in one drew all of them — and the lists inside the record with them. Read apart, a
 * field that says the same is not drawn again: only the one being typed in is, however many the
 * form has.
 */
export type FieldReading = Pick<
  FieldsHolder,
  "meta" | "locale" | "set" | "owner" | "ownerId"
> & {
  /** Its name, or its path inside a value the record embeds: `receipt.number`. */
  name: string;
  /** Where the server points at it. */
  path: string;
  value: unknown;
  /** What the server refused of it, or of anything under it. */
  error: string | undefined;
  isReadonly: boolean;
  isRequired: boolean;
};

/**
 * What one field of a form says now, for whoever draws it: a browser, a phone, a test.
 *
 *     const { isVisible, ...title } = readField(fieldsOfRecord(ticket), "title");
 *     // title.value, title.error, title.isReadonly, title.isRequired, title.set("title", "…")
 */
export function readField(
  { meta, locale, values, state, refusalOf, pathOf, set, owner, ownerId }: FieldsHolder,
  name: string,
): FieldReading & { isVisible: boolean } {
  const { visible, readonly, required } = state(name);
  return {
    isVisible: visible,
    isReadonly: readonly,
    isRequired: required,
    meta,
    locale,
    name,
    path: pathOf(name),
    value: valueAt(meta, values, name),
    error: refusalOf(name),
    set,
    owner,
    ownerId,
  };
}
