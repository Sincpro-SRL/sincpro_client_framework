/**
 * Records put in their order by hand: which field is the position, when the rows on screen may
 * be dragged, and what a drop writes.
 *
 *     const reordering = reorderingOf(meta, collection.order);   // undefined: no grip
 *     const moves = movesFor(rows, keyOf, reordering, "h7", "h2");
 *     // [{ id: "h7", value: 1500 }] — one Edit of one record
 *
 * Context: sincpro_framework has no reorder Command and needs none (sincpro_framework#390). The
 * position is a plain integer field the model marks with the widget `handle`
 * (`presentation(widgets=lambda h: {h.orden: "handle"})`), the order comes from the criteria,
 * and a move is one normal `Edit` of the record moved. So the rule lives here, once, read from
 * what the backend publishes — not in each application's screen.
 *
 * WHEN — the active order (the Search's, else the model's `default_order`) holds the handle
 * field ascending. The sorts before it are the GROUP (`album_id,orden`: a photo moves within its
 * album); the ones after it only break ties. Sorted by anything else, the order shown is not the
 * one being changed, and there is no grip.
 *
 * WHAT — the new position goes between its neighbours of the same group, with gaps of `GAP`:
 * halfway when there is room, a gap above the first or below the last. Without room (ties, such
 * as a set never ordered — all `0` —, or neighbours one apart) the group on screen is respaced in
 * its new order: one Edit per row whose value changes. Rare, not atomic, and re-running it
 * converges.
 */

import { valueAt } from "@sincpro/client-framework/domains/fields/entrypoints";
import { type AnyRecord, type Meta, parseOrder, type Sort } from "@sincpro/criteria";

/** The widget that marks a field as the record's position by hand. */
export const HANDLE_WIDGET = "handle";

/** The room left between two positions: a thousand moves between them before a respacing. */
export const GAP = 1000;

/** What a list ordered by hand is ordered by, and among which rows a row may move. */
export type Reordering = {
  /** The position field. */
  handle: string;
  /** The fields a row keeps while it moves: it only lands among rows with the same values. */
  group: readonly string[];
};

/** One write a drop asks for: the record and its new position. */
export type Move = { id: string; value: number };

/** The field the model marks as the position, if any. */
export function handleOf(meta: Meta | null | undefined): string | undefined {
  if (meta == null) return undefined;
  return Object.entries(meta.fields).find(([, field]) => field.widget === HANDLE_WIDGET)?.[0];
}

/** Whether the rows in `order` (the Search's; empty, the model's own) may be dragged, and
 *  within which group. */
export function reorderingOf<T>(
  meta: Meta | null | undefined,
  order: readonly Sort<T>[],
): Reordering | undefined {
  const handle = handleOf(meta);
  if (handle === undefined || meta == null) return undefined;
  const active: readonly { field: string; descending?: boolean }[] =
    order.length > 0 ? order : parseOrder(meta.default_order ?? "");
  const at = active.findIndex((sort) => sort.field === handle);
  if (at < 0 || active[at]?.descending === true) return undefined;
  return { handle, group: active.slice(0, at).map((sort) => sort.field) };
}

const positionOf = (row: object, handle: string): number => {
  const value = Number((row as AnyRecord)[handle]);
  return Number.isFinite(value) ? value : 0;
};

/**
 * The writes that put `id` in front of `before` (`null`: after the last row) among `rows` — the
 * rows on screen, in their order. `"elsewhere"` when the row would land outside its group;
 * `[]` when it is dropped where it already is.
 *
 * 1. The landing place among the rest of the rows, and its neighbours there.
 * 2. A neighbour of another group does not count; with none of its own, it is elsewhere.
 * 3. Final: halfway between the two, a gap past the one, or — without room — the group respaced.
 */
export function movesFor<T extends object>(
  rows: readonly T[],
  keyOf: (row: T) => string,
  { handle, group }: Reordering,
  id: string,
  before: string | null,
): Move[] | "elsewhere" {
  const index = rows.findIndex((row) => keyOf(row) === id);
  const moved = rows[index];
  const following = rows[index + 1];
  // Dropped where it already is: in front of itself or of the row that follows it.
  const stays =
    before === id ||
    (following === undefined ? before === null : before === keyOf(following));
  if (moved === undefined || stays) return [];
  const groupOf = (row: T) =>
    JSON.stringify(group.map((field) => valueAt(null, row, field) ?? null));
  const own = groupOf(moved);
  const rest = rows.filter((row) => keyOf(row) !== id);
  const at = before === null ? rest.length : rest.findIndex((row) => keyOf(row) === before);
  if (at < 0) return [];
  const above = rest[at - 1];
  const below = rest[at];
  const previous = above !== undefined && groupOf(above) === own ? above : undefined;
  const next = below !== undefined && groupOf(below) === own ? below : undefined;
  if (previous === undefined && next === undefined) return "elsewhere";

  const low = previous === undefined ? undefined : positionOf(previous, handle);
  const high = next === undefined ? undefined : positionOf(next, handle);
  if (low === undefined && high !== undefined) return [{ id, value: high - GAP }];
  if (high === undefined && low !== undefined) return [{ id, value: low + GAP }];
  if (low !== undefined && high !== undefined && high - low > 1)
    return [{ id, value: Math.floor((low + high) / 2) }];

  const placed = [...rest.slice(0, at), moved, ...rest.slice(at)].filter(
    (row) => groupOf(row) === own,
  );
  return placed.flatMap((row, index) => {
    const value = (index + 1) * GAP;
    return positionOf(row, handle) === value ? [] : [{ id: keyOf(row), value }];
  });
}

/** `rows` with `id` in front of `before` (`null`: the end) — what the screen shows while the
 *  writes travel. */
export function placed<T>(
  rows: readonly T[],
  keyOf: (row: T) => string,
  id: string,
  before: string | null,
): T[] {
  const moved = rows.find((row) => keyOf(row) === id);
  if (moved === undefined) return [...rows];
  const rest = rows.filter((row) => keyOf(row) !== id);
  const at = before === null ? rest.length : rest.findIndex((row) => keyOf(row) === before);
  return at < 0 ? [...rows] : [...rest.slice(0, at), moved, ...rest.slice(at)];
}
