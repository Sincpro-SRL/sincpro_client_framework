"use client";

import {
  type AnyRecord,
  type Archived,
  type Criteria,
  type Filter,
  readFilter,
} from "@sincpro/criteria";
import { createContext, type ReactNode, useContext } from "react";

/**
 * A cut that every list of ONE entity reads under, given by whoever holds the screen.
 *
 * Context: a chooser opened by a picker (`chooserRef(query, scope)`) is the entity's own list
 * view — the application's or the default — and that view opens its collection itself
 * (`useCollection(entity.collection)`): nothing between the reference and it could narrow it, so
 * the chooser offered records the picker excluded. The view that holds the list says the cut
 * (`entityView`, from the reference) and `useCollection` ANDs it under the list's own scope for
 * that entity only — a list of another entity inside the same view is not touched. Like any
 * scope it narrows what is offered; the server still decides what may be stored.
 */
export type ListScope = {
  key: string;
  selection?: Filter | undefined;
  archived?: Archived | undefined;
};

const Scope = createContext<ListScope | null>(null);

/** Puts every list of an entity under it beneath a cut of its own (`ListScope`); `null`, none. */
export function ListScopeProvider({
  value,
  children,
}: {
  value: ListScope | null;
  children: ReactNode;
}) {
  return <Scope.Provider value={value}>{children}</Scope.Provider>;
}

/**
 * The cut the screen gave for the lists of `key` as the criteria it ANDs — its `selection`, and
 * its `archived` when a chooser over a trash or an «every record» list asked for it —, or none.
 */
export function useListScope<T extends object = AnyRecord>(
  key: string,
): Criteria<T> | undefined {
  const scope = useContext(Scope);
  if (scope === null || scope.key !== key) return undefined;
  return {
    selection: scope.selection && readFilter<T>(scope.selection as Filter<T>),
    archived: scope.archived,
  };
}
