"use client";

import type { DehydratedState } from "@sincpro/client-framework/domains/queries/entrypoints";
import { createContext, type ReactNode, useContext, useMemo } from "react";

const HydrationContext = createContext<DehydratedState>({});

/**
 * Hydrates the queries prefetched on the server that rendered the page (`prefetchQueries`): a
 * screen under it that runs the same query (`useServiceQuery`) starts with its Response — drawn
 * there, kept in the browser — instead of fetching it again.
 *
 *     const state = await prefetchQueries([[shopBoundedContext, new QueryShowcase()]]);
 *     return <HydrationBoundary state={state}><Showcase /></HydrationBoundary>;
 *
 * Context: a page hands its screens no `initial` prop: what it prefetched travels by query key, so
 * the screen that shows it queries exactly as it would in the browser. One inside another adds its
 * Responses to the outer one's.
 */
export function HydrationBoundary({
  state,
  children,
}: {
  state: DehydratedState;
  children: ReactNode;
}) {
  const outer = useContext(HydrationContext);
  const merged = useMemo(() => ({ ...outer, ...state }), [outer, state]);
  return <HydrationContext.Provider value={merged}>{children}</HydrationContext.Provider>;
}

/** @internal — the Responses prefetched on the server for the screens under it. */
export const useHydratedState = (): DehydratedState => useContext(HydrationContext);
