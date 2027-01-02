import { isEmptyValue } from "@sincpro/client-framework/domains/fields/domain/empty-value";
import type { AnyRecord, FieldMeta, Fields, Meta } from "@sincpro/criteria";

/**
 * Where a field's name lives: in the record, or — written `receipt.number` — in a value the record
 * embeds. Every function that takes a field's name takes either.
 *
 * | Of a name     | What it answers                                                       |
 * | ------------- | --------------------------------------------------------------------- |
 * | `fieldAt`     | the definition it is a field of, and its name there                   |
 * | `fieldMetaOf` | what the model says of it                                             |
 * | `valueAt`     | what a record holds in it                                             |
 * | `changeAt`    | what writing it changes of the record: the embedded value, whole      |
 * | `fieldPathOf` | where the server points at it: `receipt/number`                       |
 *
 * A relation to one and its key are the same field: `fieldAliasesOf` (`core/relation`) answers both
 * names, and `isPlaceOf` whether what the model or the server names is the field a screen wrote.
 *
 * Context: a part of an embedded value was read by its path and written by hand — the form put the
 * value back together, the state and the refusal of a part were looked for under the wrong name —,
 * so what the server refused of `receipt/number` was said nowhere near it.
 */

/** One value less deep: how far into what a record embeds a name is checked. */
type Shallower = readonly [never, 0, 1];

/** Records of their own, by themselves or in a page of them as the framework answers one. */
type Many =
  readonly unknown[] | { readonly items: readonly unknown[]; readonly count: unknown };

/** A part of what a field embeds, by its path; none for a list, whose items are records. Past the
 *  last depth it is any text after the path: a type that holds itself would never end. */
type PartName<Name extends string, Held, Depth extends 0 | 1 | 2> = Held extends Many
  ? never
  : Held extends object
    ? string extends keyof Held
      ? never
      : Depth extends 0
        ? `${Name}.${string}`
        : `${Name}.${FieldName<Held, Shallower[Depth]>}`
    : never;

/**
 * The name of a field as every piece that takes one takes it: a field of the record, or a part of
 * a value it embeds.
 *
 *     FieldName<Sale>            ->  "id" | "customer_id" | "receipt" | "receipt.number" | …
 *     FieldName<T extends Fact>  ->  what every fact has: a template names those, whoever fills it
 *     FieldName<AnyRecord>       ->  string: nobody said which ones it has, as of any `object`
 *
 * Context: names were plain text, so `columns={["due_dat"]}` compiled and the list was drawn with an
 * empty column. The record's type comes from its contract; a name it does not have is an error where
 * it is written, and the ones it has are offered while writing.
 *
 * A name never says what the record is (`NoInfer`): from `["due_dat"]` the compiler would make up a
 * record that has a `due_dat`.
 */
export type FieldName<T, Depth extends 0 | 1 | 2 = 2> = NoInfer<
  [keyof T] extends [never]
    ? string
    : string extends keyof T
      ? string
      : | (keyof T & string)
        | {
            [Name in Fields<T>]-?: PartName<Name, NonNullable<T[Name]>, Depth>;
          }[Fields<T>]
>;

/**
 * What a field holds, by the name every piece takes: a field of the record, or a part of a value it
 * embeds.
 *
 *     FieldValue<Sale, "note">            ->  string
 *     FieldValue<Sale, "receipt.number">  ->  string
 *     FieldValue<AnyRecord, "note">       ->  unknown: nobody said what it holds
 */
export type FieldValue<T, Name extends string> = string extends keyof T
  ? unknown
  : Name extends keyof T
    ? T[Name]
    : Name extends `${infer Holder}.${infer Part}`
      ? Holder extends keyof T
        ? FieldValue<NonNullable<T[Holder]>, Part>
        : unknown
      : unknown;

/** The text of each value there is; any, when nobody said which ones. */
type TextOf<Value> = unknown extends Value
  ? string
  : Value extends null | undefined
    ? never
    : Value extends string
      ? Value | `${Value}`
      : Value extends number | boolean
        ? `${Value}`
        : string;

declare const undecided: unique symbol;
/** `true` of every value there is. Of a type parameter the compiler cannot tell. */
type IsKnown<Value> = [Value] extends [{ readonly [undecided]: true }] ? false : true;

/**
 * A value of a choice — a state, a priority — as what is said of each one names it: by its text.
 *
 *     ChoiceOf<"open" | "paid" | null>  ->  "open" | "paid"
 *     ChoiceOf<boolean>                 ->  "true" | "false"
 *     ChoiceOf<string>                  ->  string: nobody said which ones there are
 *     ChoiceOf<T["state"]>              ->  any text: a template over any record cannot tell yet
 */
export type ChoiceOf<Value> =
  TextOf<Value> | ([IsKnown<Value>] extends [true] ? never : string);

/** One record of the list a field holds: `LineOf<Sale, "lines">` is a line of a sale, whether the
 *  field holds them or a page of them. */
export type LineOf<T, Name extends string> =
  NonNullable<FieldValue<T, Name>> extends
    | readonly (infer Line extends object)[]
    | { readonly items: readonly (infer Line extends object)[] }
    ? Line
    : AnyRecord;

/** Several fields of a record, each by its name and with what it holds: `{ "receipt.number": "0042" }`. */
export type FieldValues<T> = { [Name in FieldName<T>]?: FieldValue<T, Name> | null };

/** The field of the record and the rest of the path: `receipt.number` → `receipt`, `number`. */
function stepOf(name: string): { holder: string; part: string } {
  const dot = name.indexOf(".");
  return { holder: name.slice(0, dot), part: name.slice(dot + 1) };
}

const isRecord = (value: unknown): value is AnyRecord =>
  typeof value === "object" && value !== null;

/**
 * Where a name lives: a field of the model, or — written `recibo.numero` — a field of the
 * definition of a value it embeds. A name the model does not know lives in the model itself.
 */
export function fieldAt(
  meta: Meta | null | undefined,
  name: string,
): { meta: Meta | null | undefined; name: string } {
  if (!name.includes(".") || meta?.fields[name] !== undefined) return { meta, name };
  const { holder, part } = stepOf(name);
  const field = meta?.fields[holder];
  if (field?.kind !== "embedded" || field.many === true || !field.definition)
    return { meta, name };
  return fieldAt(field.definition, part);
}

/** What the model says of a name — a field, or a field of an embedded value — if it says it. */
export function fieldMetaOf(
  meta: Meta | null | undefined,
  name: string,
): FieldMeta | undefined {
  const place = fieldAt(meta, name);
  return place.meta?.fields[place.name];
}

/** The value a name holds in a record: a field, or a field of an embedded value
 *  (`recibo.numero`). */
export function valueAt(
  meta: Meta | null | undefined,
  record: object | null | undefined,
  name: string,
): unknown {
  if (record === null || record === undefined) return undefined;
  const values = record as AnyRecord;
  if (!name.includes(".") || meta?.fields[name] !== undefined || Object.hasOwn(record, name))
    return values[name];
  const { holder, part } = stepOf(name);
  const held = values[holder];
  return isRecord(held) ? valueAt(meta?.fields[holder]?.definition, held, part) : undefined;
}

/**
 * What writing `next` at `name` changes of a record: that field — or, for a part of an embedded
 * value, the value it is in, which is written back whole.
 *
 *     changeAt(meta, sale, "note", "Fragile")          -> { note: "Fragile" }
 *     changeAt(meta, sale, "receipt.number", "0042")   -> { receipt: { …sale.receipt, number: "0042" } }
 *
 * One the record may do without, left with nothing in it, is `null`: a number typed by mistake and
 * erased is no receipt, and not one that lacks its number.
 */
export function changeAt(
  meta: Meta | null | undefined,
  record: object,
  name: string,
  next: unknown,
): AnyRecord {
  if (fieldAt(meta, name).meta === meta) return { [name]: next };
  const { holder, part } = stepOf(name);
  const held = (record as AnyRecord)[holder];
  const whole = isRecord(held) ? held : {};
  const field = meta?.fields[holder];
  const written = { ...whole, ...changeAt(field?.definition, whole, part, next) };
  const isNone = field?.nullable === true && Object.values(written).every(isEmptyValue);
  return { [holder]: isNone ? null : written };
}

/** A record with several of its fields written, each by its name — a part of an embedded value
 *  over what the record holds in the rest of it. */
export const recordWith = (
  meta: Meta | null | undefined,
  record: object,
  values: AnyRecord,
): AnyRecord =>
  Object.entries(values).reduce<AnyRecord>(
    (now, [name, next]) => ({ ...now, ...changeAt(meta, now, name, next) }),
    record as AnyRecord,
  );

/** Where the server points at a field (`pathOf`): `receipt.number` is `receipt/number`. */
export const fieldPathOf = (name: string): string => name.replaceAll(".", "/");

/** The name a screen gives the place the server points at: `receipt/number` is `receipt.number`. */
export const fieldNameOf = (path: string): string => path.replaceAll("/", ".");

/** Whether a place the server points at is `holder`, or is inside it: `lines/1/qty` is in
 *  `lines`. */
export const isWithin = (place: string, holder: string): boolean =>
  place === holder || place.startsWith(`${holder}/`);
