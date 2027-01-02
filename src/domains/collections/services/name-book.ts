import type { CollectionDefinition } from "@sincpro/client-framework/domains/collections/domain/collection";
import { readCollection } from "@sincpro/client-framework/domains/collections/services/reads";
import {
  isOperation,
  type MetaStore,
  type OperationTransport,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import {
  keyFieldOf,
  knownModelOf,
  recordKeyOf,
  recordNameOf,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import type { Change } from "@sincpro/client-framework/domains/server/entrypoints";
import type { AnyRecord, Criteria } from "@sincpro/criteria";

/** The names of records by their keys, each asked once. */
export type NameBook = {
  /** The name of the one of `collection` whose key is `id`; `undefined` when it has none to read or
   *  it failed. */
  nameOf(collection: CollectionDefinition, id: string): Promise<string | undefined>;
  /** A write landed: forget the names it may have changed. */
  changed(change: Change): void;
};

/** The most keys one request asks for. */
const SLICE = 100;

type Waiting = Map<string, (name: string | undefined) => void>;

type Shelf = {
  collection: CollectionDefinition;
  names: Map<string, Promise<string | undefined>>;
};

/** Whether a collection is searched on its own — not only under a record of another one, which an
 *  operation names among its `targets`. */
export function searchedAlone({ search, name }: CollectionDefinition): boolean {
  if (!isOperation(search)) return true;
  return Object.keys(search.targets).every((one) => one === name);
}

/**
 * The names of records by their keys — what a cell, a fact or a chip that holds only a key shows
 * — asked in ONE request per collection, however many of them ask at once.
 *
 * Context: a page of 50 rows naming 50 tenants asked 50 requests, one per cell, so screens showed
 * the key instead of the name (ROADMAP: «asking for a name per row does not scale»). Here every
 * key asked in the same tick waits together, and one page answers them all — the collection's own
 * search, narrowed to those keys (`in`), in slices of `SLICE` so no page is asked without a
 * ceiling. A name is kept for the book's life, shared by every place that shows it, and forgotten
 * when a write touches them (`changed`: a rename). Unnamed is no error — the place shows the
 * key —; a request that fails is not kept, so the next place asks again. One searched only
 * under another record (its `search` names a record of another model) has no list to ask by key:
 * it stays unnamed.
 *
 *     const names = nameBook(operations, metas);
 *     await names.nameOf(tenants, "acme")   ->  "ACME S.R.L."
 */
export function nameBook(
  operations: OperationTransport | undefined,
  metas: MetaStore,
): NameBook {
  /** By collection key: itself, and by record key the name, asked or answered. */
  const known = new Map<string, Shelf>();
  /** By collection key: the keys waiting for the next request, and how to answer each. */
  const asking = new Map<string, { collection: CollectionDefinition; waiting: Waiting }>();

  async function ask(key: string): Promise<void> {
    const batch = asking.get(key);
    if (batch === undefined) return;
    asking.delete(key);
    const { collection, waiting } = batch;
    const meta = knownModelOf(metas, collection);
    const field = keyFieldOf(meta ?? collection);
    const keys = [...waiting.keys()];
    for (let at = 0; at < keys.length; at += SLICE) {
      const slice = keys.slice(at, at + SLICE);
      const criteria: Criteria = {
        selection: { field, operator: "in", value: slice },
        pagination: { limit: slice.length },
      };
      try {
        const page = await readCollection<object, AnyRecord>(collection, criteria, {
          operations,
          meta: meta ?? null,
        });
        const described = page.meta ?? meta;
        const named = new Map(
          page.rows.map((row) => {
            const key = recordKeyOf(described ?? collection, row);
            return [key, recordNameOf(described, row) || key];
          }),
        );
        for (const id of slice) waiting.get(id)?.(named.get(id));
      } catch {
        for (const id of slice) {
          known.get(key)?.names.delete(id);
          waiting.get(id)?.(undefined);
        }
      }
    }
  }

  return {
    nameOf(collection, id) {
      if (!searchedAlone(collection) || id === "") return Promise.resolve(undefined);
      const { key } = collection;
      const shelf: Shelf = known.get(key) ?? { collection, names: new Map() };
      known.set(key, shelf);
      const kept = shelf.names.get(id);
      if (kept !== undefined) return kept;
      const name = new Promise<string | undefined>((answer) => {
        const batch = asking.get(key);
        if (batch !== undefined) return void batch.waiting.set(id, answer);
        asking.set(key, { collection, waiting: new Map([[id, answer]]) });
        // Every key asked in this tick goes in the same request.
        queueMicrotask(() => void ask(key));
      });
      shelf.names.set(id, name);
      return name;
    },
    changed(change) {
      for (const [key, { collection }] of [...known])
        if (collection.name !== undefined && change.entities.includes(collection.name))
          known.delete(key);
    },
  };
}
