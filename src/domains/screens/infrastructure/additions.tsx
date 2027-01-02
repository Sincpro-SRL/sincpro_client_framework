"use client";

import {
  addedTo,
  type Addition,
  type ExtensionPoint,
  extensionPoint,
  joinedAdditions,
  type Piece,
} from "@sincpro/client-framework/domains/composition/entrypoints";
import { useSameList } from "@sincpro/client-framework/domains/screens/infrastructure/use-same-list";
import { createContext, type ReactNode, useContext, useMemo } from "react";

const NONE: readonly Addition[] = [];
const AdditionsContext = createContext<readonly Addition[]>(NONE);

/**
 * What the bounded contexts add to one another's places, for the screens under it — over what a
 * provider above already gave. A workspace mounts it with its modules'; a face with a shell of its
 * own (a portal, a site) writes it.
 *
 *     <AdditionsProvider additions={[...billing.additions, ...courses.additions]}>
 *       <Portal />
 *     </AdditionsProvider>
 *
 * Another list adds and takes away while the application runs: a screen keeps what was typed.
 */
export function AdditionsProvider({
  additions,
  children,
}: {
  additions: readonly Addition[];
  children?: ReactNode;
}) {
  const above = useContext(AdditionsContext);
  const own = useSameList(additions);
  const all = useMemo(() => joinedAdditions(above, own), [above, own]);
  return <AdditionsContext.Provider value={all}>{children}</AdditionsContext.Provider>;
}

/**
 * What was added to a place, in its order: for whoever owns the place and draws it.
 *
 *     const pieces = useAdded(homePiece);
 *     return pieces.map(({ id, View }) => (
 *       <Isolated key={id} id={id}>
 *         <View />
 *       </Isolated>
 *     ));
 */
export function useAdded<T extends object>(point: ExtensionPoint<T>): readonly Piece<T>[] {
  const all = useContext(AdditionsContext);
  // A place is its key: one made while drawing is the same place, with the same pieces.
  const { key } = point;
  return useMemo(() => addedTo(extensionPoint<T>(key), all), [all, key]);
}
