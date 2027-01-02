"use client";

import { branchQuestion } from "@sincpro/client-framework/domains/collections/entrypoints/internal";
import { changeNamesOf } from "@sincpro/client-framework/domains/contracts/entrypoints";
import { keyTextOf, recordKeyOf } from "@sincpro/client-framework/domains/fields/entrypoints";
import { identityFieldOf } from "@sincpro/client-framework/domains/fields/entrypoints/internal";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useLatest } from "@sincpro/client-framework/domains/screens/infrastructure/use-latest";
import { useWrites } from "@sincpro/client-framework/domains/screens/infrastructure/use-writes";
import type { Collection } from "@sincpro/client-framework/domains/screens/services/use-collection";
import type { AnyRecord } from "@sincpro/criteria";
import { useEffect, useInsertionEffect, useRef, useState } from "react";

/**
 * What hangs from each record of a list, as far as it was read, and how to open, close and read
 * more of it.
 */
export type TreeBranches<T> = {
  /** What hangs from a record, as far as it was read; `undefined` while nobody read it. */
  childrenOf: (row: T) => readonly T[] | undefined;
  /** Whether it holds others: what was read says it, else the field the server keeps
   *  (`ListTree.holds`); without one, every record may. */
  hasChildren: (row: T) => boolean;
  /** How many hang from it in all, as the server counted them. */
  countOf: (row: T) => number | undefined;
  /** Whether `more` brings some: the server has others and the branch has room for them. */
  hasMore: (row: T) => boolean;
  /** The records that are open, by id. */
  open: ReadonlySet<string>;
  /** Opens a record and reads what hangs from it, or closes it. */
  toggle: (row: T) => void;
  /** Reads the next page of what hangs from a record. */
  more: (row: T) => void;
  /** Reads the open branches again, as `collection.reload` does the first level. */
  reload: () => void;
  /** Every record in hand below the first level. */
  rows: readonly T[];
  /** An open record on screen holds more than its branch grows to: it is searched, not read
   *  on. */
  capped: boolean;
  /** Why the last branch could not be read, or `null`: it closed again, to be opened anew. */
  error: unknown;
};

type Branch<T> = { rows: readonly T[]; count: number | undefined };

/** What the branches in hand were read by. */
type Asked = { read: unknown; question: string; writes: number; context: unknown };

/** How much of a branch is read at a time, and how far it grows. */
export type TreeOptions = {
  /** How many records of a branch are read at a time. The collection's by default. */
  pageSize?: number;
  /** The most records ONE branch grows to: past it the list is searched, as a list is. 500 by
   *  default. */
  maxRows?: number;
};

/**
 * What hangs from each record of a collection whose records hang from one another, read from the
 * SERVER as each one opens.
 *
 *     const cuentas = useCollection(cuentasContables, { tree: "parent_id" });
 *     const arbol = useTree(cuentas);          // or { pageSize: 20, maxRows: 200 }
 *     arbol.toggle(fila)        // opens it: the first page of what hangs from it
 *     arbol.childrenOf(fila)    // those read so far
 *
 * Context: a chart of accounts, the places of a warehouse, the categories of a catalogue: a flat
 * page says nothing of where a record is, and reading the whole tree to draw it is the table of
 * fifty thousand rows this package exists to avoid. So the collection's own rows are the first
 * level (`CollectionOptions.tree`) and each branch is one more question, in the list's order and
 * under its scope. What is open stays open, and is read again, when anyone writes, when the
 * order changes and when the company does.
 */
export function useTree<T extends object>(
  collection: Collection<T>,
  options: TreeOptions = {},
): TreeBranches<T> {
  const { context } = useGlobalContext();
  const { definition, meta, read } = collection;
  const writes = useWrites(changeNamesOf(definition));
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [branches, setBranches] = useState<ReadonlyMap<string, Branch<T>>>(new Map());
  const [error, setError] = useState<unknown>(null);

  const tree = collection.tree;
  const idOf = (row: T) => recordKeyOf(meta ?? definition, row);
  const { pageSize = collection.page.size, maxRows = 500 } = options;

  // What is awaited of each record: the answer to an older question says nothing.
  const awaited = useRef(new Map<string, object>());
  const readBranch = (parent: T, limit: number) => {
    if (tree === undefined) return;
    const id = idOf(parent);
    const own = {};
    awaited.current.set(id, own);
    const isAwaited = () => awaited.current.get(id) === own;
    // A record points at its parent by its identity, whatever key it is opened by.
    const pointed = keyTextOf((parent as AnyRecord)[identityFieldOf(meta ?? definition)]);
    const question = branchQuestion(
      collection.searched ?? collection.question,
      tree,
      pointed,
      limit,
    );
    read<T>(question).then(
      (page) => {
        if (!isAwaited()) return;
        const count = page.count?.value ?? undefined;
        setBranches((map) => new Map(map).set(id, { rows: page.rows, count }));
      },
      (reason: unknown) => {
        if (!isAwaited()) return;
        setError(reason);
        // Closed and forgotten: opened again, it is asked again.
        setOpen((ids) => new Set([...ids].filter((one) => one !== id)));
        setBranches((map) => new Map([...map].filter(([one]) => one !== id)));
      },
    );
  };

  /** Every record in hand under these, branch by branch. */
  const under = (level: readonly T[]): T[] =>
    level.flatMap((row) => {
      const held = open.has(idOf(row)) ? branches.get(idOf(row))?.rows : undefined;
      return held === undefined ? [] : [...held, ...under(held)];
    });
  const isShown = tree?.isShown === true;
  const rows = isShown ? under(collection.rows) : [];

  // The same tree asked again: each open branch on screen keeps its rows until the answer replaces
  // them. One that is closed, or open on another page, is forgotten — opened later, read fresh.
  const question = JSON.stringify(collection.searched ?? collection.question);
  // What the tree last showed.
  const onScreen = useRef<readonly T[]>([]);
  useInsertionEffect(() => {
    if (isShown) onScreen.current = [...collection.rows, ...rows];
  });
  const readAgain = useLatest(() => {
    // What was on its way answers to the question of before.
    awaited.current.clear();
    const seen = onScreen.current.filter((row) => open.has(idOf(row)));
    const ids = new Set(seen.map(idOf));
    setBranches((map) => new Map([...map].filter(([id]) => ids.has(id))));
    setOpen(ids);
    for (const row of seen)
      readBranch(row, Math.max(pageSize, branches.get(idOf(row))?.rows.length ?? 0));
  });
  // Searched, the list is flat: nothing is asked of a tree nobody sees, and it comes back as it
  // was — read again only if something changed meanwhile.
  const asked = useRef<Asked | null>(null);
  useEffect(() => {
    if (!isShown) return;
    const last = asked.current;
    asked.current = { read, question, writes, context };
    if (
      last !== null &&
      (last.read !== read ||
        last.question !== question ||
        last.writes !== writes ||
        last.context !== context)
    )
      readAgain.current();
  }, [isShown, read, question, writes, context, readAgain]);

  /** A branch at its ceiling with more on the server. */
  const isCapped = (id: string) => {
    const held = branches.get(id);
    return held?.count !== undefined && held.rows.length >= maxRows && held.count > maxRows;
  };

  return {
    childrenOf: (row) => branches.get(idOf(row))?.rows,
    hasChildren: (row) => {
      const held = branches.get(idOf(row));
      if (held !== undefined) return held.rows.length > 0;
      return tree?.holds === undefined ? true : Boolean((row as AnyRecord)[tree.holds]);
    },
    countOf: (row) => branches.get(idOf(row))?.count,
    hasMore: (row) => {
      const held = branches.get(idOf(row));
      return held !== undefined && held.rows.length < Math.min(maxRows, held.count ?? 0);
    },
    open,
    toggle: (row) => {
      const id = idOf(row);
      setError(null);
      const next = new Set(open);
      if (next.delete(id)) return setOpen(next);
      setOpen(next.add(id));
      if (!branches.has(id)) readBranch(row, pageSize);
    },
    more: (row) => {
      const inHand = branches.get(idOf(row))?.rows.length ?? 0;
      readBranch(row, Math.min(maxRows, inHand + pageSize));
    },
    reload: () => readAgain.current(),
    rows,
    capped:
      isShown &&
      [...collection.rows, ...rows].some((row) => open.has(idOf(row)) && isCapped(idOf(row))),
    error: isShown ? error : null,
  };
}
