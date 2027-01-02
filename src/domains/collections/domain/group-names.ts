import {
  clientCopy,
  fieldLabelOf,
  isEmptyValue,
  keyTextOf,
  partTextOf,
  periodTextOf,
  relationFieldOf,
  textOf,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import type { Bucket, FieldMeta, Grain, Level, Meta } from "@sincpro/criteria";

/** A field a set may be split by, as a person is offered it: its words, and the cuts of a date. */
export type GroupableField = {
  /** Its name, or a step into the record it points at: `customer.city`. */
  readonly field: string;
  readonly label: string;
  /** Of a date: the periods it may be cut by, the longest first. */
  readonly grains?: readonly Grain[];
};

/** The cuts a date offers, the longest first. */
const DATE_GRAINS: readonly Grain[] = ["year", "quarter", "month", "week", "day"];

/** Whether a set may be split by a field: a value the structure marks, or a record it points at — one
 *  that points at several is refused by name. By its identity each group would be of one, and the version
 *  means nothing to a person. */
function splits(field: FieldMeta, name: string, identity: string): boolean {
  if (field.groupable !== true || name === identity || name === "version") return false;
  if (field.kind === "scalar") return true;
  return field.kind === "relation" && field.type === "many2one" && field.many !== true;
}

/** One field as it is offered, or one step into the record it points at (`customer.country`). No deeper:
 *  whoever groups walks one, and a second step is another question. */
function offeredAs(
  meta: Meta,
  path: string,
  locale: string | undefined,
): GroupableField | undefined {
  const [first = "", child, ...deeper] = path.split(".");
  const field = meta.fields[first];
  if (field === undefined || deeper.length > 0 || !splits(field, first, meta.identity))
    return undefined;
  const label = fieldLabelOf(meta, first, locale);
  if (child === undefined) return { field: path, label, ...grainsOf(field) };
  const inside = field.definition?.fields[child];
  if (field.definition == null || inside === undefined) return undefined;
  if (!splits(inside, child, field.definition.identity)) return undefined;
  const own = fieldLabelOf(field.definition, child, locale);
  return { field: path, label: `${label} › ${own}`, ...grainsOf(inside) };
}

function grainsOf({ type }: FieldMeta): Pick<GroupableField, "grains"> {
  return type === "date" || type === "datetime" ? { grains: DATE_GRAINS } : {};
}

/**
 * The fields a set may be split by, in the words of its structure: its own values, a record each one
 * points at, and one step into that record (`customer.city`, «Customer › City»).
 *
 *     groupableOf(saleMeta, "es")               // every one the structure offers, in its order
 *     groupableOf(saleMeta, "es", ["state"])    // the ones a screen chooses, in its order
 *
 * One the structure does not let split it is not offered, whoever names it.
 *
 * Context: sincpro_framework marks a field groupable by its type, so a log offered «group by»
 * `correlation_id`. Which of them mean something to a person is the structure's to say; until it does, the
 * screen names them, and never a list of technical names kept here.
 */
export function groupableOf(
  meta: Meta | null | undefined,
  locale?: string,
  only?: readonly string[],
): GroupableField[] {
  if (meta == null) return [];
  const paths =
    only ??
    Object.entries(meta.fields).flatMap(([name, { definition }]) => [
      name,
      ...Object.keys(definition?.fields ?? {}).map((child) => `${name}.${child}`),
    ]);
  return paths.flatMap((path) => offeredAs(meta, path, locale) ?? []);
}

/** One record, by the aggregate it is of and its key. */
export type NamedRecord = { readonly target: string; readonly id: string };

/** What a group is read with: the structure of its set, the language, and what the records are called
 *  whose key alone is in hand (`useNamesOf`). */
export type GroupWords = {
  readonly meta?: Meta | null | undefined;
  readonly locale?: string | undefined;
  readonly nameOf?: ((target: string, id: string) => string | undefined) | undefined;
};

/** Where a field grouped by is said: in the structure of the set, or in that of the record it steps into
 *  (`customer.country`). */
function holderOf(
  meta: Meta | null | undefined,
  path: string,
): { meta: Meta | null | undefined; name: string } {
  const [first = "", ...rest] = path.split(".");
  const definition = rest.length === 0 ? undefined : meta?.fields[first]?.definition;
  return definition == null ? { meta, name: path } : holderOf(definition, rest.join("."));
}

/** The aggregate whose records the groups of a field are, when each one holds only its key
 *  (`customer_id`). */
function aggregateOf(meta: Meta | null | undefined, path: string): string | undefined {
  const held = holderOf(meta, path);
  const relation = relationFieldOf(held.meta, held.name);
  return relation !== undefined && !relation.many && relation.key === held.name
    ? relation.target
    : undefined;
}

/** The records some groups are of that came with their key and no name, to be asked for together. */
export function unnamedRecords<T>(
  groups: readonly Bucket<T>[],
  [level, ...below]: readonly Level[],
  meta: Meta | null | undefined,
): readonly NamedRecord[] {
  if (level === undefined) return [];
  const target = aggregateOf(meta, level.field);
  return groups.flatMap((group) => [
    ...(target === undefined || isEmptyValue(group.value)
      ? []
      : [{ target, id: keyTextOf(group.value) }]),
    ...unnamedRecords(group.groups ?? [], below, meta),
  ]);
}

/**
 * What a group is called, as a person reads it: «Paid», «November 2026», «Wednesday».
 *
 *     groupNameOf(bucket, [{ field: "sold_on", grain: "month" }], { meta, locale: "es" })
 *     // "Noviembre de 2026"
 *
 * `levels` are the ones it was split by, the outermost first and its own last: a month inside its year is
 * «November», since the year is said above.
 *
 * 1. Of the records that hold nothing in that field: «No value».
 * 2. A period, or a part of a date, by how its level cuts it.
 * 3. A record: by what it is called, when somebody knows (`nameOf`), or as whoever answered named it
 *    (`display`). One that came with no name because the person may not read it says so, never its key.
 * 4. Any other value, by the words of its field: «Paid» for `paid`. A key whose record nobody names is
 *    its key.
 *
 * Context: the server sends `display: null` for a value of the row's own too, and only of a relation does
 * it mean that the person may not read it. Split by `customer_id`, every group said «No access».
 */
export function groupNameOf(
  { field, value, display }: Pick<Bucket, "field" | "value" | "display">,
  levels: readonly Level[],
  { meta, locale, nameOf }: GroupWords = {},
): string {
  const words = clientCopy().list;
  const key = keyTextOf(value);
  if (isEmptyValue(value)) return words.noValue;
  const level = levels.at(-1);
  if (level?.grain != null) {
    const inside = levels
      .slice(0, -1)
      .flatMap((one) => (one.field === level.field && one.grain ? [one.grain] : []));
    return periodTextOf(level.grain, value, locale, inside) ?? key;
  }
  if (level?.part != null) return partTextOf(level.part, value, locale) ?? key;
  const target = aggregateOf(meta, field);
  const known = target === undefined ? undefined : nameOf?.(target, key);
  if (known !== undefined) return known;
  if (display) return display;
  const held = holderOf(meta, field);
  if (display === null && held.meta?.fields[held.name]?.kind === "relation")
    return words.noAccess;
  return textOf(held.meta, held.name, value, locale) || key;
}
