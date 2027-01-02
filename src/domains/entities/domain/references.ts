import type { NewRecord } from "@sincpro/client-framework/domains/records/entrypoints";
import {
  type AnyRecord,
  ARCHIVED,
  type Archived,
  type Expression,
  type Filter,
  readExpression,
  readFilter,
} from "@sincpro/criteria";

/**
 * Where the workspace opens an entity — its list, one record, a new one, a chooser —: a composer
 * `ResourceRef`, structurally, since nothing here imports the composer.
 *
 * Context: named as composer names it. `EntityRef` is sincpro_framework's word for something
 * else — a record of any bounded context written as one text (`billing.Invoice:01a1…`), what a
 * payload carries —, and two types of one name cannot both be public.
 */
export type ResourceRef = {
  domain: string;
  kind: string;
  id?: string;
  params?: Readonly<Record<string, string>>;
};

/**
 * The params that say what a reference without an id is for: `new` is the form of a record
 * that does not exist yet, `pick` is the list opened to choose one. Params, because they are
 * what a composer reference carries and survives a reload with.
 */
export const NEW_PARAM = "new";
export const PICK_PARAM = "pick";
/** What was typed where the chooser was asked for: its list opens on that search. */
export const QUERY_PARAM = "q";
/** The list a record was opened from (its `Trail`): «3 / 64» and the arrows to its neighbours. */
export const TRAIL_PARAM = "from";
/** What a new record starts with, as JSON: one param keeps each value's type (a number stays
 *  a number), where a param per field would turn all of them into text. */
export const WITH_PARAM = "with";
/** What a chooser may offer at all, or what a list opened under a cut shows (`listRef`), as
 *  JSON: the cut — its criteria, the keys it excludes, its named list's scope — that the list
 *  it opens ANDs under everything. */
export const SCOPE_PARAM = "scope";
/** Whose a list opened under a cut is (`listRef(cut, name)`): «María» of «Payments · María». */
export const SCOPE_NAME_PARAM = "of";
/** Which records of an archivable entity a chooser offers, or a list opened under a cut shows
 *  (`chooserRef(query, scope, archived)`, `listRef(cut, name, archived)`): the criteria's `archived` —
 *  `excluded`, `only`, `included` —, apart from the cut because in a criteria it is a part of its own,
 *  never a condition of the selection. */
export const ARCHIVED_PARAM = "archived";

/**
 * What a new record's reference says it starts with (`newRef(values)`), or nothing.
 *
 * Context: a reference survives a reload and a link, so its params can be anything a person
 * typed in the address bar — a value that is not a JSON object is not a start, never an error.
 */
export function startingValuesOf(ref: Pick<ResourceRef, "params">): AnyRecord {
  const written = ref.params?.[WITH_PARAM];
  if (written === undefined) return {};
  try {
    const read: unknown = JSON.parse(written);
    return read !== null && typeof read === "object" && !Array.isArray(read)
      ? (read as AnyRecord)
      : {};
  } catch {
    return {};
  }
}

/**
 * The cut a chooser's reference carries (`chooserRef(query, scope)`), or nothing.
 *
 * Context: a picker that may offer only some records — the contacts of the chosen customer, the
 * tenants a project is not shared with yet — opened the workspace's chooser on the WHOLE
 * entity, and offered the rest. The cut travels in the reference, so it survives a reload; read
 * from an address bar it is untyped, so it is read the way criteria reads a filter from outside
 * (`readExpression`), and one that does not read is no cut, never an error. It narrows what is
 * OFFERED; the server still decides what may be stored.
 */
export function scopeOfRef(ref: Pick<ResourceRef, "params">): Expression | undefined {
  const written = ref.params?.[SCOPE_PARAM];
  if (written === undefined) return undefined;
  try {
    return readExpression(JSON.parse(written));
  } catch {
    return undefined;
  }
}

/**
 * Which records of an archivable entity a reference asks for (`chooserRef(query, scope, archived)`,
 * `listRef(cut, name, archived)`), or nothing — the list's own default then.
 *
 * Context: a picker over a named list whose scope asks `archived` — a trash, «every customer» —
 * opened the entity's chooser with the scope's selection alone, and offered the live records
 * only. Read from an address bar it is untyped: a value the engine does not know is none, never
 * an error.
 */
export function archivedOfRef(ref: Pick<ResourceRef, "params">): Archived | undefined {
  const written = ref.params?.[ARCHIVED_PARAM];
  return (ARCHIVED as readonly string[]).includes(written ?? "")
    ? (written as Archived)
    : undefined;
}

/**
 * Whose a list opened under a cut is (`listRef(cut, name)`), or nothing: what its heading, its
 * tab and its breadcrumb say beside the list's name.
 *
 * Context: a cut that travels without a name reads as the whole list — «Payments» showing one
 * member's. The name travels beside the cut, in the reference, so a reload and a link keep it;
 * an empty one is none.
 */
export function scopeNameOf(ref: Pick<ResourceRef, "params">): string | undefined {
  const name = ref.params?.[SCOPE_NAME_PARAM];
  return name === undefined || name === "" ? undefined : name;
}

/** Where an entity is opened, as its name says it. */
export type References = {
  /** Its list; with an id, one record. */
  ref(id?: string): ResourceRef;
  /** Its blank form, starting from `values` when it starts from something. */
  newRef(values?: AnyRecord): ResourceRef;
  /**
   * Its list, opened to choose one, searched on `query` and under `scope` — the cut of what may be
   * chosen here (`scopeOfRef`) —, on the records `archived` says: a picker over a trash, or over
   * «every one», offers them in the workspace too.
   */
  chooserRef<T extends object = AnyRecord>(
    query?: string,
    scope?: Filter<T>,
    archived?: Archived,
  ): ResourceRef;
  /**
   * Its list under a cut: «María's payments», «March's dues». Opened at the URL too, the cut with
   * it; the list ANDs it under everything, and `name` is what says whose it is. `archived` is for a
   * cut of other records than the ones in use: what a figure of the trash counted.
   */
  listRef<T extends object = AnyRecord>(
    cut: Filter<T>,
    name?: string,
    archived?: Archived,
  ): ResourceRef;
};

/** The references of what is opened as `kind` of `domain`. */
export function referencesOf(domain: string, kind: string): References {
  return {
    ref: (id) => ({ domain, kind, ...(id === undefined || id === "" ? {} : { id }) }),
    newRef: (values) => ({
      domain,
      kind,
      params: {
        [NEW_PARAM]: "1",
        ...(values === undefined || Object.keys(values).length === 0
          ? {}
          : { [WITH_PARAM]: JSON.stringify(values) }),
      },
    }),
    chooserRef: (query, scope, archived) => ({
      domain,
      kind,
      params: {
        [PICK_PARAM]: "1",
        ...(query === undefined || query.trim() === ""
          ? {}
          : { [QUERY_PARAM]: query.trim() }),
        ...(scope === undefined ? {} : { [SCOPE_PARAM]: JSON.stringify(readFilter(scope)) }),
        ...(archived === undefined ? {} : { [ARCHIVED_PARAM]: archived }),
      },
    }),
    listRef: (cut, name, archived) => ({
      domain,
      kind,
      params: {
        [SCOPE_PARAM]: JSON.stringify(readFilter(cut)),
        ...(name === undefined || name.trim() === "" ? {} : { [SCOPE_NAME_PARAM]: name }),
        ...(archived === undefined ? {} : { [ARCHIVED_PARAM]: archived }),
      },
    }),
  };
}

/**
 * What a reference opens of its entity, as `useRecord` takes it: a record's id, or a new one with
 * what it starts with.
 *
 *     openedBy(dues.ref("c-7"))                       ->  "c-7"
 *     openedBy(dues.newRef({ state: "open" }))        ->  { new: { state: "open" } }
 */
export function openedBy<T extends object = AnyRecord>(
  ref: Pick<ResourceRef, "id" | "params">,
): string | NewRecord<T> {
  return ref.id === undefined || ref.id === ""
    ? { new: startingValuesOf(ref) as Partial<T> }
    : ref.id;
}
