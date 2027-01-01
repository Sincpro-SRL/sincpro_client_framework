import type { GroupLevel } from "@sincpro/client-framework/domains/collections/domain/collection";
import type { Sort } from "@sincpro/criteria";

/** One thing the search bar holds — a filter, a literal search —, as the bar wrote it: how it
 *  reads and what it asks. Plain data, kept and put back whole. */
export type SavedFilter = { id: string; label: string } & Readonly<Record<string, unknown>>;

/** How a person arranged a table's columns, by field: their order, their widths in pixels, which
 *  ones stay at the left while the rest scrolls, and which they took off or brought. Only what was
 *  changed: a column added since appears where the code puts it. */
export type SavedLayout = {
  readonly order?: readonly string[];
  readonly widths?: Readonly<Record<string, number>>;
  readonly pinned?: readonly string[];
  readonly hidden?: readonly string[];
  readonly shown?: readonly string[];
};

/**
 * A list as a person left it, under a name: what narrows it, how it is grouped and ordered, and
 * the face it is looked at in, with its columns. It holds the QUESTION, never its records: opened tomorrow, it
 * answers with tomorrow's.
 */
export type SavedView = {
  id: string;
  name: string;
  filters: readonly SavedFilter[];
  levels: readonly GroupLevel[];
  order: readonly Sort[];
  /** The face: `table`, `board`, or one of the screen's own. */
  face: string;
  /** How they arranged the table's columns, when they did. */
  layout?: SavedLayout | undefined;
  /** Every column on screen, by field, of a view kept before 6.0. It is read, and kept in `layout`
   *  the next time the view is: whole, it hid the columns the list gained since. */
  columns?: readonly string[] | undefined;
  /** The one the list opens on. One per list, at most. */
  initial?: boolean;
};

/** What a view keeps of how the list is looked at, beside what it asks. */
export type SavedLook = Pick<SavedView, "face" | "columns" | "layout">;

/**
 * Where a person's views are kept — the application's to answer: its backend, so that they
 * follow the person to another computer, or this browser (`browserSavedViews`).
 *
 * `list` names the list: a named list's key, else its entity's. Whose they are is not asked
 * here: the application knows who is signed in, and builds the store for them.
 *
 * Context: the whole set is written at once. A person has a handful per list, and «this one is
 * the initial now» changes two of them: one write leaves no half.
 */
export type SavedViews = {
  read: (list: string) => Promise<readonly SavedView[]>;
  write: (list: string, views: readonly SavedView[]) => Promise<void>;
};

/** The views with this one in: in the place of the one of the same name, else last. */
export function withView(views: readonly SavedView[], view: SavedView): readonly SavedView[] {
  const same = (one: SavedView) =>
    one.name.trim().toLocaleLowerCase() === view.name.trim().toLocaleLowerCase();
  const before = views.find(same);
  // Replaced, it is still the one the list opens on: «Manage views…» is what takes that off.
  const next =
    before === undefined
      ? view
      : { ...view, id: before.id, ...(before.initial ? { initial: true } : {}) };
  const placed =
    before === undefined
      ? [...views, next]
      : views.map((one) => (one === before ? next : one));
  return next.initial === true ? withInitial(placed, next.id) : placed;
}

/** The views with this one as the only one the list opens on; `null`: none. */
export function withInitial(
  views: readonly SavedView[],
  id: string | null,
): readonly SavedView[] {
  return views.map(({ initial: _was, ...one }) =>
    one.id === id ? { ...one, initial: true } : one,
  );
}

function isSavedView(one: unknown): one is SavedView {
  if (typeof one !== "object" || one === null) return false;
  const kept = one as Readonly<Record<keyof SavedView, unknown>>;
  return (
    [kept.id, kept.name, kept.face].every((text) => typeof text === "string") &&
    [kept.filters, kept.levels, kept.order].every((list) => Array.isArray(list))
  );
}

/** What was kept, as views: anything that is not one — another version's, a hand's — is left
 *  out rather than breaking the list. */
export function viewsFrom(kept: unknown): readonly SavedView[] {
  return Array.isArray(kept) ? (kept as unknown[]).filter(isSavedView) : [];
}
