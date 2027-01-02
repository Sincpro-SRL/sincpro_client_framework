import type { CollectionDefinition } from "@sincpro/client-framework/domains/collections/domain/collection";
import { readCollection } from "@sincpro/client-framework/domains/collections/services/reads";
import type { UseCaseCall } from "@sincpro/client-framework/domains/contracts/entrypoints";
import { keyTextOf } from "@sincpro/client-framework/domains/fields/entrypoints";
import { type AnyRecord, type Criteria, resumingFrom } from "@sincpro/criteria";

/**
 * Where a record was opened from: the page of the list it was a row of, so the record can go
 * to the previous and the next one — «3 / 64» and two arrows — without going back to the list.
 *
 * Context: Odoo keeps the ids of the whole search in the client to page through records. That
 * caps at what was loaded. Here the trail keeps ONE page and the server's cursors around it: at
 * the edge of the page it asks the server for the neighbouring page, with the same question —
 * scope, search, filter, order — so the record after the last of page 4 000 is one request, as
 * cheap as the first. Over a list of millions the arrows never stop at the page.
 */
export type Trail = {
  /** The collection listed, asked for its neighbouring pages. */
  collection: CollectionDefinition;
  /** What its search takes beside the criteria: the record a list lives under. */
  params: Readonly<Record<string, unknown>>;
  /** The list's question, without a page: what the neighbouring pages are asked with. */
  question: Criteria;
  /** The field the ids are read from. */
  key: string;
  /** The ids of the page on screen, in order. */
  ids: readonly string[];
  /** Where that page starts in the whole set, counting from 0. */
  offset: number;
  /** Rows per page: the cursors belong to pages of this size, and only to them. */
  size: number;
  /** The cursors that start each page up to this one (`null`: the first page). */
  cursors: readonly (string | null)[];
  /** The cursor that starts the next page; `null` when this is the last. */
  after: string | null;
  /** How many there are in all, when the server counted them. */
  total: number | null;
};

/** This page load's mark: drawn once per load of this module, never sent anywhere. */
const PAGE_LOAD = Math.random().toString(36).slice(2, 8);

/**
 * The key a list's trail is kept by — and the `from` the records opened from it carry in their
 * link: the list's React id (`useId()`), marked with this page load.
 *
 * Context: React's ids start over on every load, and a workspace restores its links from the
 * URL. Unmarked, a record restored after a reload could name the trail of whichever new list
 * happened to get the same id, and show its «3 / 64» and walk its rows. Marked, an old link
 * names no trail of this load, and the record simply shows none. The key never reaches the
 * HTML (a row opens its record on a click), so it cannot differ between server and browser.
 */
export function trailKeyOf(listId: string): string {
  return `trail:${PAGE_LOAD}${listId}`;
}

/** Where a record stands in its trail: «3 of 64», 1-based. */
export function placeOf(trail: Trail, id: string): { index: number; total: number } | null {
  const at = trail.ids.indexOf(id);
  if (at < 0) return null;
  const index = trail.offset + at + 1;
  return { index, total: Math.max(trail.total ?? 0, trail.offset + trail.ids.length, index) };
}

async function page(
  trail: Trail,
  cursor: string | null,
  call: UseCaseCall,
): Promise<{ ids: string[]; after: string | null }> {
  const sized: Criteria = {
    ...trail.question,
    pagination: { ...trail.question.pagination, limit: trail.size },
  };
  const answer = await readCollection<object, AnyRecord>(
    trail.collection,
    resumingFrom(sized, cursor),
    { ...call, params: trail.params },
  );
  return {
    ids: answer.rows.map((row) => keyTextOf(row[trail.key])),
    after: answer.cursor,
  };
}

/**
 * The record next to `id` (`step` 1) or before it (`step` -1), with the trail moved to its page
 * when it lies on the neighbouring one. `null` at either end of the set.
 */
export async function stepIn(
  trail: Trail,
  id: string,
  step: 1 | -1,
  call: UseCaseCall = {},
): Promise<{ id: string; trail: Trail } | null> {
  const at = trail.ids.indexOf(id);
  if (at < 0) return null;
  const there = trail.ids[at + step];
  if (there !== undefined) return { id: there, trail };
  if (step === 1) {
    if (trail.after === null) return null;
    const next = await page(trail, trail.after, call);
    const [first] = next.ids;
    if (first === undefined) return null;
    return {
      id: first,
      trail: {
        ...trail,
        ids: next.ids,
        offset: trail.offset + trail.ids.length,
        cursors: [...trail.cursors, trail.after],
        after: next.after,
      },
    };
  }
  if (trail.cursors.length < 2) return null;
  const cursors = trail.cursors.slice(0, -1);
  const before = await page(trail, cursors[cursors.length - 1] ?? null, call);
  const last = before.ids[before.ids.length - 1];
  if (last === undefined) return null;
  return {
    id: last,
    trail: {
      ...trail,
      ids: before.ids,
      offset: Math.max(0, trail.offset - before.ids.length),
      cursors,
      after: trail.cursors[trail.cursors.length - 1] ?? null,
    },
  };
}
