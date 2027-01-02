import {
  instantOf,
  timeZoneNow,
  wallTimeOf,
} from "@sincpro/client-framework/domains/common/infrastructure/time";
import type { Expression, Meta } from "@sincpro/criteria";

/**
 * A filter's moments, on the clock of the business while a person writes them and as instants
 * when they travel.
 *
 *     filterInWallTime(created_at >= "2026-03-12T14:30:00Z")  ->  created_at >= "2026-03-12T10:30"
 *     filterInInstants(created_at >= "2026-03-12T10:30")      ->  created_at >= "2026-03-12T14:30:00Z"
 *
 * Context: every date and time on screen is on the zone in use (`timeZoneNow`), and the criteria
 * builder writes one with the platform's own control, whose text says no zone. The server reads a
 * moment with no zone in UTC, so «since 10:30» asked in La Paz brought what there was since 6:30 —
 * and a filter that held an instant opened in the builder with that box empty.
 */

/** A date and time as text: to the minute, its seconds, and its zone when it says it. */
const MOMENT = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;

type Written = { minute: string; seconds: string; zone: string | undefined };

/** The filter with `change` over each date and time it compares: of a field the model says is
 *  one, or that it says nothing of — a relation whose model is not in hand. */
function withMoments(
  filter: Expression,
  meta: Meta | null | undefined,
  change: (written: Written) => string | null,
): Expression {
  if ("all" in filter)
    return { all: filter.all.map((one) => withMoments(one, meta, change)) };
  if ("any" in filter)
    return { any: filter.any.map((one) => withMoments(one, meta, change)) };
  if ("negate" in filter) return { negate: withMoments(filter.negate, meta, change) };
  if ("through" in filter) {
    const definition = meta?.fields[filter.through]?.definition;
    return { ...filter, selection: withMoments(filter.selection, definition, change) };
  }
  if ((meta?.fields[filter.field]?.type ?? "datetime") !== "datetime") return filter;
  const changed = <Value>(value: Value): Value | string => {
    const read = typeof value === "string" ? MOMENT.exec(value) : null;
    if (read === null) return value;
    const [, minute = "", seconds = "", zone] = read;
    return change({ minute, seconds, zone }) ?? value;
  };
  const { value } = filter;
  return { ...filter, value: Array.isArray(value) ? value.map(changed) : changed(value) };
}

/** The filter as a person reads and writes it: its instants on the clock in use. */
export function filterInWallTime(
  filter: Expression,
  meta: Meta | null | undefined,
): Expression {
  return withMoments(filter, meta, ({ minute, seconds, zone = "Z" }) => {
    const wall = wallTimeOf(minute + zone, timeZoneNow());
    // Whole minutes are written as the control writes them.
    return wall && wall + (Number(seconds.slice(1)) === 0 ? "" : seconds);
  });
}

/** The filter as it travels: what a person wrote on the clock in use, as the instants it is. */
export function filterInInstants(
  filter: Expression,
  meta: Meta | null | undefined,
): Expression {
  return withMoments(filter, meta, ({ minute, seconds, zone }) => {
    const instant = zone === undefined ? instantOf(minute, timeZoneNow()) : null;
    return instant && instant.replace(/:00\.000Z$/, `${seconds || ":00"}Z`);
  });
}
