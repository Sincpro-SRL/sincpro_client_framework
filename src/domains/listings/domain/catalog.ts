import { Money } from "@sincpro/client-framework/domains/common/domain/money";
import {
  instantOf,
  isDay,
  timeZoneNow,
  wallTimeOf,
} from "@sincpro/client-framework/domains/common/infrastructure/time";
import {
  clientCopy,
  fieldAt,
  fieldMetaOf,
  keyTextOf,
  relationFieldOf,
  textOf,
  valueAt,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import { relatedKeyOf } from "@sincpro/client-framework/domains/fields/entrypoints/internal";
import { type AnyRecord, choiceLabelOf, type Expression, type Meta } from "@sincpro/criteria";

/**
 * How a record's fields become the catalog faces: a day, a figure, a lane, a place.
 *
 * Context: web-ui's compare, queue, calendar and map take FUNCTIONS over `T`. The framework
 * is the one that knows the model, so it reads those functions from field names — never a
 * second copy of the record, never a fold of the page. A date is a local day; an amount is
 * the number behind the text; a choice's lanes keep the model's order, including an empty
 * one.
 */

/** A place on Earth, as the map contract reads it. */
export type CatalogPoint = { lat: number; lng: number };

/** A box on a drawing, in percent of the image. */
export type CatalogBox = { x: number; y: number; w: number; h: number };

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * The moment a value names. A `date` is a local day — `2026-03-01` is the 1st here, never
 * UTC midnight that can fall on the day before. An instant is the instant. Anything else
 * is missing.
 */
export function dateOf(value: unknown): Date | undefined {
  if (value instanceof Date) return Number.isNaN(+value) ? undefined : value;
  if (typeof value !== "string" || value === "") return undefined;
  const day = DAY.exec(value);
  if (day !== null) {
    if (!isDay(value)) return undefined;
    return new Date(value + "T00:00:00");
  }
  const instant = new Date(value);
  return Number.isNaN(+instant) ? undefined : instant;
}

/** The number behind a value: a figure, an exact decimal as text, or money's amount. */
export function amountOf(value: unknown): number | null {
  if (typeof value === "number") return !Number.isFinite(value) ? null : value;
  if (typeof value === "string" && value.trim() !== "") {
    const amount = Number(value);
    return !Number.isFinite(amount) ? null : amount;
  }
  if (Money.isMoney(value)) return amountOf(value.amount);
  if (typeof value === "object" && value !== null && "amount" in value)
    return amountOf(value.amount);
  return null;
}

/** Whether two records hold the same datum — the raw value, never the formatted text. */
export function sameValue(one: unknown, other: unknown): boolean {
  if (Object.is(one, other)) return true;
  if (one === null || other === null || one === undefined || other === undefined)
    return false;
  if (typeof one !== "object" || typeof other !== "object") return false;
  if (one instanceof Date || other instanceof Date)
    return one instanceof Date && other instanceof Date && +one === +other;
  if (Array.isArray(one) || Array.isArray(other))
    return (
      Array.isArray(one) &&
      Array.isArray(other) &&
      one.length === other.length &&
      one.every((value, index) => sameValue(value, other[index]))
    );
  const left = one as Record<string, unknown>,
    right = other as Record<string, unknown>;
  return (
    Object.keys(left).length === Object.keys(right).length &&
    Object.keys(left).every(
      (key) => Object.hasOwn(right, key) && sameValue(left[key], right[key]),
    )
  );
}

/**
 * A field's values as the lanes of a queue or the rows of a timeline: a choice's in the model's
 * order, an empty one too; then what `records` hold that is not among them — the records a
 * relation points at, each by its name —, and last, once, the ones that say nothing.
 *
 *     categoriesOf(saleMeta, "state", "es")               -> [{ id: "draft", label: "Borrador" }, …]
 *     categoriesOf(saleMeta, "customer_id", "es", sales)  -> [{ id: "C-1", label: "Globex" }, …]
 *
 * Without `records`, `undefined` for a field that is not a choice: only the page knows its values.
 *
 * Context: a timeline by person drew each one's key for a name, and the records of nobody were
 * not drawn at all — web-ui draws the rows it is given.
 */
export function categoriesOf(
  meta: Meta | null | undefined,
  name: string,
  locale?: string,
  records?: readonly AnyRecord[],
): { id: string; label: string }[] | undefined {
  const place = fieldAt(meta, name);
  const choices = place.meta?.fields[place.name]?.choices ?? [];
  if (records === undefined && choices.length === 0) return undefined;
  const lanes = new Map(
    choices.map((value) => [
      keyTextOf(value),
      choiceLabelOf(place.meta, place.name, value, locale),
    ]),
  );
  // A relation is read by the record it brings: its key says nothing to a person.
  const read = relationFieldOf(meta, name)?.relation ?? name;
  let isSomeEmpty = false;
  for (const record of records ?? []) {
    const id = categoryOf(meta, record, name);
    if (id === "") isSomeEmpty = true;
    else if (!lanes.has(id))
      lanes.set(id, textOf(meta, read, valueAt(meta, record, read), locale) ?? id);
  }
  if (isSomeEmpty) lanes.set("", clientCopy().list.noValue);
  return Array.from(lanes, ([id, label]) => ({ id, label }));
}

/** The category a record waits in: the field's value as text, a relation's as the key of the
 *  record it points at. Empty when it has none. */
export function categoryOf(
  meta: Meta | null | undefined,
  record: AnyRecord,
  name: string,
): string {
  return keyTextOf(relatedKeyOf(meta, record, name) ?? valueAt(meta, record, name));
}

/** A coordinate from two fields. `null` when either is missing: the record is unplaced. */
export function pointOf(
  meta: Meta | null | undefined,
  record: Readonly<Record<string, unknown>>,
  lat: string,
  lng: string,
): CatalogPoint | null {
  const north = amountOf(valueAt(meta, record, lat));
  const east = amountOf(valueAt(meta, record, lng));
  if (north === null || east === null || Math.abs(north) > 90 || Math.abs(east) > 180)
    return null;
  return { lat: north, lng: east };
}

/** A box from percent fields. Width and height default to 10. `null` when x or y is missing. */
export function boxOf(
  meta: Meta | null | undefined,
  record: Readonly<Record<string, unknown>>,
  x: string,
  y: string,
  width?: string,
  height?: string,
): CatalogBox | null {
  const left = amountOf(valueAt(meta, record, x));
  const top = amountOf(valueAt(meta, record, y));
  if (left === null || top === null) return null;
  return {
    x: left,
    y: top,
    w: (width === undefined ? null : amountOf(valueAt(meta, record, width))) ?? 10,
    h: (height === undefined ? null : amountOf(valueAt(meta, record, height))) ?? 10,
  };
}

/** Whether the field is a calendar day (not an instant). */
export function isDayField(meta: Meta | null | undefined, name: string): boolean {
  return fieldMetaOf(meta, name)?.type === "date";
}

/** Calendar libraries draw browser-local dates. Project the instant onto the
 * installed wall clock only at this boundary. */
export function calendarDateOf(value: unknown) {
  const date = dateOf(value);
  if (!date || (typeof value === "string" && isDay(value))) return date;
  const wall = wallTimeOf(date.toISOString(), timeZoneNow());
  if (wall === null) return undefined;
  const local = new Date(wall);
  local.setSeconds(date.getUTCSeconds(), date.getUTCMilliseconds());
  return local;
}

/** Half-open windows. A missing end behaves like an event at the start.
 * Dates stay days, datetime boundaries use the installed zone. */
export function periodOf(
  meta: Meta | null | undefined,
  fields: { start: string; end?: string },
  from: Date,
  to: Date,
): Expression {
  const boundary = (field: string, date: Date) => {
    const pad = (value: number) => String(value).padStart(2, "0");
    const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    return isDayField(meta, field) ? day : instantOf(day + "T00:00", timeZoneNow())!;
  };
  const starts: Expression = {
    field: fields.start,
    operator: ">=",
    value: boundary(fields.start, from),
  };
  return {
    all: [
      { field: fields.start, operator: "<", value: boundary(fields.start, to) },
      fields.end === undefined
        ? starts
        : {
            any: [
              starts,
              { field: fields.end, operator: ">", value: boundary(fields.end, from) },
            ],
          },
    ],
  };
}
