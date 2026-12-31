"use client";

import type { QueryCache } from "@sincpro/client-framework/domains/queries/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";

/**
 * The provider's `QueryCache` — for what only the application knows: another person signed in.
 *
 *     const queryCache = useQueryCache();
 *     function signOut() { endSession(); queryCache.clear(); }
 *
 * Context: a company the process's context names invalidates every query by itself; who is
 * signed in is the application's (its session is not the process's context), so it clears the
 * cache when that changes — a query that names nobody («my orders») must never show the last
 * person's Response to the next.
 */
export function useQueryCache(): QueryCache {
  return useGlobalContext().queries;
}
