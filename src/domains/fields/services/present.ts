import { isCollection } from "@sincpro/client-framework/domains/common/domain/collection";
import { Money } from "@sincpro/client-framework/domains/common/domain/money";
import {
  fieldAt,
  fieldMetaOf,
  fieldPathOf,
  valueAt,
} from "@sincpro/client-framework/domains/fields/domain/field-place";
import {
  identityFieldOf,
  recordKeyOf,
} from "@sincpro/client-framework/domains/fields/domain/identity";
import { relatedOf } from "@sincpro/client-framework/domains/fields/domain/related";
import { fieldAliasesOf } from "@sincpro/client-framework/domains/fields/domain/relation";
import {
  holdsRichText,
  richTextPlainOf,
} from "@sincpro/client-framework/domains/fields/domain/rich-text";
import {
  holdsFile,
  storedFileOf,
  storedFilesOf,
} from "@sincpro/client-framework/domains/fields/domain/stored-file";
import { clientCopy } from "@sincpro/client-framework/domains/fields/infrastructure/copy";
import {
  amountTextOf,
  compactTextOf,
  dayTextOf,
  instantTextOf,
  moneyTextOf,
  numberTextOf,
} from "@sincpro/client-framework/domains/fields/infrastructure/value-text";
import {
  type AnyRecord,
  choiceLabelOf,
  type FieldMeta,
  labelOf,
  type Meta,
} from "@sincpro/criteria";

/** A field as every piece shows it: its word, its help, and what kind of value it holds. */
export type FieldView = {
  name: string;
  label: string;
  help: string | undefined;
  type: FieldMeta["type"];
  kind: FieldMeta["kind"];
  /** Right-aligned, tabular: a number, or a money. */
  numeric: boolean;
  /** The server can order by it — never a nullable column. */
  sortable: boolean;
  required: boolean;
  readonly: boolean;
};

/** Present when a field is named that the model does not declare: drawn plain, never thrown. */
const UNKNOWN: FieldMeta = {
  type: "unknown",
  kind: "scalar",
  nullable: true,
  sortable: false,
  ops: [],
};

function fieldOf(meta: Meta | null | undefined, name: string): FieldMeta {
  return fieldMetaOf(meta, name) ?? UNKNOWN;
}

function helpOf(field: FieldMeta, locale: string | undefined): string | undefined {
  const help = field.help;
  if (help === undefined) return undefined;
  return (locale ? help[locale] : undefined) ?? help["default"];
}

/**
 * The word a screen shows for a field, by its name or by its path (`receipt.number`): the one its
 * model gives it. A key the model gives none reads as the relation it is — `customer_id` is
 * «Customer» —, and what the model says nothing of, as its name.
 */
export function fieldLabelOf(
  meta: Meta | null | undefined,
  name: string,
  locale?: string,
): string {
  const place = fieldAt(meta, name);
  const label = labelOf(place.meta, place.name, locale);
  if (label !== place.name) return label;
  const [, other] = fieldAliasesOf(place.meta, place.name);
  if (other === undefined) return label;
  const besides = labelOf(place.meta, other, locale);
  return besides === other ? label : besides;
}

/**
 * How a field is SHOWN, decided once from the model and nowhere else.
 *
 * Context: this is the part of "render from the metadata" that is the same in every
 * piece. A table column, a fact of a record and a search chip all need the word for the field, whether it is a
 * number, whether it orders, and the text a value reads as («Pagada», «12/03/2026», «sí»,
 * «3 elementos»). What they draw it WITH is theirs; what it SAYS is decided here, so they
 * cannot disagree.
 */
export function viewOf(
  meta: Meta | null | undefined,
  name: string,
  locale?: string,
): FieldView {
  const field = fieldOf(meta, name);
  return {
    name,
    label: fieldLabelOf(meta, name, locale),
    help: helpOf(field, locale),
    type: field.type,
    kind: field.kind,
    numeric:
      field.type === "integer" ||
      field.type === "number" ||
      field.widget === "money" ||
      isMoneyDefinition(field.definition),
    sortable: field.sortable,
    required: field.required ?? false,
    readonly: field.readonly ?? false,
  };
}

/** Whether a field is ONE value, however it travels: a scalar, a file, a money — an amount and its
 *  currency are never read apart. */
function isOneValue(field: FieldMeta): boolean {
  return (
    field.kind === "scalar" ||
    holdsFile(field) ||
    (field.many !== true && isMoneyDefinition(field.definition))
  );
}

/**
 * The fields a screen shows when it names none: every one that is one value, in the order the
 * model declares them. Relations and other value objects are left out — they are not a column,
 * they are a page of their own (`RecordLines`) or a section.
 */
export function defaultFields(meta: Meta | null | undefined): string[] {
  if (!meta) return [];
  return Object.entries(meta.fields)
    .filter(([, field]) => isOneValue(field))
    .map(([name]) => name);
}

/** The bookkeeping every framework entity carries, as a service and as a device spell it; shown on
 *  demand, never by default. */
export const BOOKKEEPING: ReadonlySet<string> = new Set([
  "version",
  "updated_at",
  "updatedAt",
]);

/**
 * What the framework writes on every record of its own, in a service and in a device's tables: when
 * and by whom it was made and last changed, its version, when it went to the trash. A record's audit
 * and its activity say these; a form, a list inside a record and a record's facts never repeat them.
 */
export const STAMPS: ReadonlySet<string> = new Set([
  "version",
  "created_at",
  "createdAt",
  "created_by",
  "createdBy",
  "updated_at",
  "updatedAt",
  "updated_by",
  "updatedBy",
  "archived_at",
  "archivedAt",
]);

/**
 * The name a record holds: the field its model displays, as text; else the one it came with under a
 * conventional name (`display_name`, `name`). `null` when it holds none — a draft with no number
 * yet —, for where its key would say nothing: a tab, a heading, a sentence about several.
 */
export function nameHeldBy(
  meta: Meta | null | undefined,
  record: object,
  locale?: string,
): string | null {
  const display = meta?.display;
  const displayed = display
    ? textOf(meta, display, valueAt(meta, record, display), locale)
    : null;
  if (displayed !== null) return displayed;
  const values = record as AnyRecord;
  const conventional = values["display_name"] ?? values["name"];
  return typeof conventional === "string" && conventional !== "" ? conventional : null;
}

/**
 * The name a record is read by: the one it holds (`nameHeldBy`), else its key. `""` when it has
 * neither.
 *
 *     recordNameOf(invoiceMeta, invoice, "es")            -> "F-2026-0004"
 *     recordNameOf(null, { id: "BO", name: "Bolivia" })   -> "Bolivia"
 *     recordNameOf(noteMeta, { id: "N-9", name: "" })     -> "N-9"
 *
 * Context: a link, a choice, a tab, a crumb and a many2one each answered this on their own and
 * did not agree: a record whose model the contract does not describe read as its key though its
 * name had come with it, and a choice named by a date wrote it as the server sends it.
 */
export function recordNameOf(
  meta: Meta | null | undefined,
  record: object,
  locale?: string,
): string {
  return nameHeldBy(meta, record, locale) ?? recordKeyOf(meta, record);
}

/** A definition of exactly an amount and a currency: a money, whatever the entity calls it. */
export function isMoneyDefinition(definition: Meta | null | undefined): boolean {
  const parts = Object.keys(definition?.fields ?? {});
  return parts.length === 2 && parts.includes("amount") && parts.includes("currency");
}

/**
 * A value object read through its definition: «N.º de recibo: 0042 · Concepto: Cuota» — each
 * field by its label, in the order the definition declares them, the empty ones left out. A
 * money stays a money; a list of values reads as how many there are.
 */
function embeddedText(
  field: FieldMeta,
  value: unknown,
  locale: string | undefined,
): string | null {
  const definition = field.definition;
  // A money — by its value, or by a definition of an amount and a currency — is one, or nothing:
  // an amount that is not one never reads as «amount: 1,50 · currency: BOB».
  if (Money.isMoney(value) || isMoneyDefinition(definition))
    return moneyTextOf(value, locale);
  if (Array.isArray(value))
    return value.length === 0 ? null : clientCopy().value.items(value.length, true);
  if (!definition || typeof value !== "object" || value === null) return null;
  const parts = Object.keys(definition.fields)
    .map((name) => {
      const text = textOf(definition, name, (value as AnyRecord)[name], locale);
      return text === null ? null : `${fieldLabelOf(definition, name, locale)}: ${text}`;
    })
    .filter((part): part is string => part !== null);
  return parts.length === 0 ? null : parts.join(" · ");
}

/**
 * The text a value reads as. `null` when there is nothing to read — the caller draws its own
 * «empty» (a dash in a fact, nothing in a cell).
 *
 *     textOf(meta, "state", "paid", "es")            -> "Pagada"     (choice_labels)
 *     textOf(meta, "active", true, "es")              -> "sí"
 *     textOf(meta, "due", "2026-03-12", "es")         -> "12/03/2026" («12 mar 2026» literal)
 *     textOf(meta, "total", "1150.5", "es")           -> "1150,5"     (exact: digits kept)
 *     textOf(meta, "price", { amount: "19.9", currency: "BOB" }, "es") -> "19,90 Bs"
 *     textOf(meta, "monto", "25", "es")               -> "Bs 25,00"  (widget money, BOB installed)
 *     textOf(meta, "recibo", {numero: "0042", …})     -> "N.º de recibo: 0042 · …"
 *     textOf(meta, "recibo.numero", "0042")           -> "0042"
 *     textOf(meta, "lines", {items, count: {value: 30}}) -> "30 elementos"
 */
export function textOf(
  meta: Meta | null | undefined,
  name: string,
  value: unknown,
  locale?: string,
): string | null {
  if (value === null || value === undefined || value === "") return null;
  const place = fieldAt(meta, name);
  if (place.meta !== meta) return textOf(place.meta, place.name, value, locale);
  const field = fieldOf(meta, name);
  const copy = clientCopy();

  if (field.choices && field.choices.length > 0)
    return choiceLabelOf(meta, name, value, locale);

  // A file reads as the name it was sent with — never its storage key, never its JSON.
  if (holdsFile(field)) {
    const files = field.many === true ? storedFilesOf(value) : [storedFileOf(value)];
    return files.map((file) => file?.name).join(", ") || null;
  }

  // Formatted text reads as its words where there is one line: never its tags.
  if (holdsRichText(field) && typeof value === "string")
    return richTextPlainOf(value) || null;

  // An amount the model draws as money is money, though it travels bare.
  if (field.widget === "money" && field.kind === "scalar") {
    const amount = amountTextOf(value, locale);
    if (amount !== null) return amount;
  }

  switch (field.type) {
    case "boolean":
      return value ? copy.value.yes : copy.value.no;
    case "date":
      return dayTextOf(value, locale);
    case "datetime":
      return instantTextOf(value, locale);
    case "integer":
    case "number":
      return numberTextOf(value, locale);
    case "text[]":
      return Array.isArray(value)
        ? value.length === 0
          ? null
          : value.join(", ")
        : String(value);
    case "one2many":
    case "many2many": {
      const related = relatedOf(value);
      return copy.value.items(related.count.value, related.count.exact);
    }
    case "many2one":
      return typeof value === "object"
        ? recordNameOf(field.definition, value, locale) || null
        : String(value);
    case "embedded":
      // A value object reads through its definition; a money, the one every ERP holds, as one.
      return embeddedText(field, value, locale);
    default:
      return typeof value === "object" ? JSON.stringify(value) : String(value);
  }
}

/**
 * A number where room is short — a chart's axis, beside a sparkline: the same value `textOf`
 * reads, to the thousand or the million, money still in its currency.
 *
 *     shortTextOf(meta, "monto", 120000, "es-BO")   -> "Bs 120 k"   (widget money, BOB installed)
 *     shortTextOf(meta, "bytes", 79691776, "es")    -> "79,7 M"
 *     shortTextOf(meta, "state", "paid", "es")      -> "Pagada"     (not a number: as textOf)
 *
 * Context: without it an axis wrote the bare number, and a money lost its currency under every tick.
 */
export function shortTextOf(
  meta: Meta | null | undefined,
  name: string,
  value: unknown,
  locale?: string,
): string | null {
  const field = fieldOf(meta, name);
  const money = field.widget === "money" && field.kind === "scalar";
  const number = value === null || value === undefined || value === "" ? NaN : Number(value);
  if ((!money && field.type !== "number" && field.type !== "integer") || Number.isNaN(number))
    return textOf(meta, name, value, locale);
  return compactTextOf(number, locale, { money }) ?? textOf(meta, name, value, locale);
}

/**
 * The value a column orders and groups on: the raw scalar, never the text. ISO dates order
 * as text; a decimal that travels as text orders as a number.
 */
export function sortKeyOf(
  meta: Meta | null | undefined,
  name: string,
  value: unknown,
): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  const field = fieldOf(meta, name);
  if (field.type === "number" || field.type === "integer") {
    const number = Number(value);
    return Number.isNaN(number) ? null : number;
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean")
    return value;
  if (field.type === "one2many" || field.type === "many2many")
    return relatedOf(value).count.value;
  return textOf(meta, name, value);
}

/**
 * How a person calls a place inside a record, named as the server points at it (`lines/33/qty`) or
 * as a screen writes it (`receipt.number`): «Email», «Lines 34 · Quantity», «Receipt · Number». A
 * line is counted from one, found by its identity or its position (`linePlacesOf`). `undefined` for
 * a place the model does not have: a name of the server's is nobody's label.
 */
export function placeLabelOf(
  meta: Meta | null | undefined,
  place: string,
  values: object,
  locale?: string,
): string | undefined {
  const [head = "", ...rest] = fieldPathOf(place).split("/");
  const field = meta?.fields[head];
  if (field === undefined) return undefined;
  const label = fieldLabelOf(meta, head, locale);
  const held = (values as AnyRecord)[head];
  const inside = (path: readonly string[], within: unknown): string => {
    const part =
      path.length === 0
        ? undefined
        : placeLabelOf(field.definition, path.join("/"), recordIn(within), locale);
    return part === undefined ? "" : ` · ${part}`;
  };
  if (!Array.isArray(held) && !isCollection(held)) return `${label}${inside(rest, held)}`;
  const [at = "", ...inLine] = rest;
  const { items } = relatedOf<AnyRecord>(held);
  const identity = identityFieldOf(field.definition);
  const found = items.findIndex((line) => String(line[identity]) === at);
  const index = found === -1 && at !== "" ? Number(at) : found;
  const line = index >= 0 ? `${label} ${String(index + 1)}` : label;
  return `${line}${inside(inLine, items[index])}`;
}

/** Several places by the words a person knows them by — what a record lacks (`missingOf`) —, without
 *  the ones its model does not have. */
export function placeLabelsOf(
  meta: Meta | null | undefined,
  places: readonly string[],
  values: object,
  locale?: string,
): string[] {
  return places.flatMap((place) => placeLabelOf(meta, place, values, locale) ?? []);
}

/** What a value holds by name: nothing, when it is not one of several fields. */
const recordIn = (value: unknown): AnyRecord =>
  typeof value === "object" && value !== null ? (value as AnyRecord) : {};
