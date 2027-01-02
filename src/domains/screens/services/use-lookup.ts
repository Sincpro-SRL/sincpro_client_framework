"use client";

import {
  type Asking,
  askingOf,
  isCollectionDefinition,
} from "@sincpro/client-framework/domains/collections/entrypoints";
import {
  askCollection,
  rootKeyOf,
} from "@sincpro/client-framework/domains/collections/entrypoints/internal";
import type { MetaOf } from "@sincpro/client-framework/domains/contracts/entrypoints";
import {
  keyFieldOf,
  knownModelOf,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  lookupOf,
  type LookupOption,
} from "@sincpro/client-framework/domains/records/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useLatest } from "@sincpro/client-framework/domains/screens/infrastructure/use-latest";
import {
  type Collection,
  type CollectionFrom,
  useCollection,
} from "@sincpro/client-framework/domains/screens/services/use-collection";
import { type AnyRecord, type Criteria, merge, type Meta } from "@sincpro/criteria";
import { useCallback, useEffect, useRef, useState } from "react";

/** The records that may be chosen, as they are searched, and the chosen ones by name. */
export type Lookup = Pick<Collection, "status" | "error" | "reload"> & {
  options: LookupOption[];
  text: string;
  search: (text: string) => void;
  /** There is a literal search template: typing asks whoever has them. Without one the
   *  options are filtered where they are. */
  searchable: boolean;
  /** The options are the answer to what is typed: neither being typed nor asked. Until
   *  then, that nobody is called so is not known. */
  answered: boolean;
  hasMore: boolean;
  more: () => void;
  /** The chosen record as a choice, whether or not it is among `options`. */
  chosen: LookupOption | undefined;
  /** The chosen records of a many2many (`values`), in their order, each as a choice — those
   *  not known yet are asked of the server in one question. */
  chosenAll: LookupOption[];
  /**
   * The records of these keys, each by its key: the ones already seen, and the rest asked of the
   * server in one question. What a chooser answers is a key; this is the record behind it. A key
   * that could not be read is not in the map — never an error.
   */
  recordsOf: (ids: readonly string[]) => Promise<ReadonlyMap<string, AnyRecord>>;
};

/** Ten: what a dropdown shows without scrolling, and what Odoo's many2one asks for. */
const FIRST = 10;

/** What may be chosen: the screen's own cut, without the keys it excludes. */
export function excluding<T extends object>(
  criteria: Criteria<T> | undefined,
  exclude: readonly string[] | undefined,
  meta: Meta | null | undefined,
): Criteria<T> | undefined {
  if (exclude === undefined || exclude.length === 0 || meta == null) return criteria;
  const out = {
    selection: {
      field: keyFieldOf(meta),
      operator: "not in",
      value: [...exclude],
    },
  } as Criteria<T>;
  return criteria === undefined ? out : merge<T>(criteria, out);
}

/**
 * The ones of a collection as choices — the literal search of a many2one.
 *
 * Context: it is a collection like any other — its own search template fills with what
 * is typed, debounced, asked of whoever has them — whose rows are read as choices (`lookupOf`). It
 * opens on the first TEN in its own order (what Odoo's many2one shows, and what fits
 * a dropdown); typing asks the server, so the record 123 455 of 200 000 is found by its name
 * though it was never among the ten. Never the table.
 *
 * The chosen record usually is NOT on the page on screen — a search narrowed it, or it lies
 * past the first ten — so its name is kept: from the options it was seen among, or asked of
 * the server once by its key (`chosen`).
 *
 * `exclude` leaves keys out of the choices — the tenants a project is already shared with — and
 * the SERVER leaves them out (`not in` under `criteria`), so the ten are ten that may be chosen.
 * It needs the field they are keyed by: until their structure is known the first ten come
 * unexcluded, and the reading starts over when it arrives.
 */
export function useLookup<T extends object>(
  /** The collection, or a named list of it: «active customers» chooses only those. */
  from: CollectionFrom<T>,
  options: {
    /** The structure of rows in hand, or of a source: what names one, what is searched in them. A
     *  collection already defined says its own. */
    meta?: MetaOf<T> | undefined;
    pageSize?: number;
    /**
     * Which ones may be chosen at all — the contacts OF the chosen customer, the warehouses
     * OF the branch. Applied under whatever is typed; a new scope starts over.
     */
    criteria?: Asking<T> | undefined;
    /** The key of the chosen one, to keep its name (`chosen`). */
    value?: string | undefined;
    /** The keys chosen in a many2many, to keep their names (`chosenAll`). */
    values?: readonly string[] | undefined;
    /** Keys never offered — those already chosen elsewhere. */
    exclude?: readonly string[] | undefined;
  } = {},
): Lookup {
  const { metas, context, locale, operations } = useGlobalContext();
  const root = isCollectionDefinition(from) ? rootKeyOf(from) : "";
  const described = isCollectionDefinition(from) ? from.meta : options.meta;
  // The key field to exclude by comes with the structure: known already, or with the first
  // answer — then this renders again and the reading starts over without the excluded.
  const [learned, learnMeta] = useState(() => ({
    root,
    meta: knownModelOf(metas, { key: root, meta: described }),
  }));
  const keyed =
    learned.root === root
      ? learned.meta
      : knownModelOf(metas, { key: root, meta: described });
  const under = options.criteria && askingOf<T>(options.criteria);
  const scope = excluding(under, options.exclude, keyed);
  // «More», not pages: a choice list grows downwards, and its ceiling keeps it light.
  const collection = useCollection(from, {
    paging: "more",
    // What is chosen may hang from anywhere.
    tree: false,
    pageSize: options.pageSize ?? FIRST,
    criteria: scope,
    meta: options.meta,
  });
  const { definition, meta, read } = collection;
  const asked = useLatest(definition);
  const { summary } = definition;
  useEffect(() => {
    if (keyed === undefined && meta !== null) learnMeta({ root, meta });
  }, [keyed, meta, root]);
  const rows = collection.rows as readonly AnyRecord[];
  const choices = lookupOf(meta ?? definition, rows, summary, locale);

  // Every choice seen is remembered: the chosen are named even after the page moved on.
  const seen = useRef(new Map<string, LookupOption>());
  for (const one of choices) seen.current.set(one.id, one);
  const [, setNamed] = useState(0);
  const value = options.value ?? "";
  const wanted = options.values ?? (value === "" ? [] : [value]);
  const missing = wanted.filter((id) => !seen.current.has(id));
  const missingKey = missing.join("\u0000");

  /** The ones never seen, asked by their keys in one question and remembered. */
  const learn = useCallback(
    async (keys: readonly string[], meta: Meta, signal?: AbortSignal) => {
      const key = keyFieldOf(meta);
      const criteria: Criteria = {
        selection:
          keys.length === 1
            ? { field: key, operator: "=", value: keys[0] ?? "" }
            : { field: key, operator: "in", value: [...keys] },
        pagination: { limit: keys.length },
      };
      // Apart from what it always asks: one chosen before has a name, though nobody may choose it now.
      const page = await askCollection<object, AnyRecord>(asked.current, criteria, {
        signal,
        operations,
        meta,
      });
      for (const one of lookupOf(meta, page.rows, summary, locale))
        seen.current.set(one.id, one);
    },
    [asked, operations, summary, locale],
  );

  // Chosen but never seen (a form opened on a saved record): their names, asked ONCE by key.
  useEffect(() => {
    if (missingKey === "" || meta === null) return;
    const aborter = new AbortController();
    learn(missingKey.split("\u0000"), meta, aborter.signal)
      .then(() => setNamed((count) => count + 1))
      .catch(() => undefined); // unnamed is not an error: the field shows its key
    return () => aborter.abort();
    // `read` is another function when whoever has them is another.
  }, [learn, read, meta, missingKey, context]);

  const model = meta ?? keyed;
  const recordsOf = useCallback(
    async (ids: readonly string[]) => {
      const unseen = ids.filter((id) => seen.current.get(id)?.record === undefined);
      if (unseen.length > 0 && model !== undefined)
        await learn(unseen, model).catch(() => undefined);
      const found = new Map<string, AnyRecord>();
      for (const id of ids) {
        const record = seen.current.get(id)?.record;
        if (record !== undefined) found.set(id, record);
      }
      return found;
    },
    [learn, model],
  );

  const known = value === "" ? undefined : seen.current.get(value);
  const chosenAll = wanted.map((id) => seen.current.get(id) ?? { id, label: id });

  const { status, error, reload } = collection;
  return {
    status,
    error,
    reload,
    options: choices,
    text: collection.text,
    search: collection.search,
    searchable: meta?.search != null,
    answered: status === "ready" && !collection.isTyping,
    hasMore: collection.hasMore,
    more: collection.more,
    chosen: known,
    chosenAll,
    recordsOf,
  };
}
