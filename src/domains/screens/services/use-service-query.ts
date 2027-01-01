"use client";

import type { Records } from "@sincpro/client-framework/domains/entities/entrypoints";
import {
  type QueryBoundedContext,
  queryOf,
  type ResponseOf,
} from "@sincpro/client-framework/domains/queries/entrypoints";
import type { GivenTo } from "@sincpro/client-framework/domains/queries/entrypoints/internal";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useHydratedState } from "@sincpro/client-framework/domains/screens/infrastructure/hydration";
import { useReadings } from "@sincpro/client-framework/domains/screens/infrastructure/readings";
import { useLatest } from "@sincpro/client-framework/domains/screens/infrastructure/use-latest";
import type { Call } from "@sincpro/client-framework/domains/server/entrypoints";
import type { Query } from "@sincpro/client-framework/domains/use_cases/entrypoints";
import { useCallback, useEffect, useSyncExternalStore } from "react";

/** What a screen shows of a query: the Response to what it asks NOW. */
export type ServiceQuery<Answer> = {
  /** `loading` until the Response to this query arrives — never another query's. */
  status: "loading" | "ready" | "failed";
  response: Answer | undefined;
  error: unknown;
  /** Fetch it again; the Response stays on screen until the new one lands. */
  refetch: () => void;
};

/** What makes a query be asked again, and whether it is asked at all. */
export type ServiceQueryOptions = {
  /** Fetch again when a write touches any of these — whoever sent it. An operation follows the
   *  entities its contract says it reads, unless this says others. */
  follows?: readonly Records[];
  /** `false`: nothing to query yet (nobody signed in, a key still unknown) — it stays `loading`
   *  and fetches nothing, until it is enabled. `true` by default. */
  enabled?: boolean;
};

/**
 * A query to one of the application's use cases, run when the screen shows it — again when its
 * values change, when the process's context changes (another company) and when a write touches an
 * entity it follows. An operation is asked by its method on the client; what the application
 * wrote itself, by its bounded context and its `Query`. Asked that many times, it only reads: an
 * operation that writes, or a Command that does not say it reads, does not compile.
 *
 *     const due = useServiceQuery(paymentsClient.due.read, { due_id });
 *     const panel = useServiceQuery(paymentsBoundedContext, new QueryPanel(month), {
 *       enabled: month !== "",
 *       follows: [dues],
 *     });
 *     due.status === "ready" ? <Due of={due.response} /> : <Skeleton />
 *
 * Context: what is asked and with which values IS the query (`queryOf`), so a screen writes the
 * call as it would anywhere and nothing else: no function wrapped around it, no list of arguments
 * beside it. Other values are another query: it starts `loading`, never with the previous
 * Response. Two screens that run the same query share one request and one Response, the
 * provider's `QueryCache`; refetching keeps the Response on screen until the new one lands. The
 * trace and the report are the use case's, never this hook's: a client made over a bounded
 * context (`clientOf(boundedContextOperations(…))`) is its use cases, whoever answers them.
 *
 * A Response prefetched on the server that rendered the page (`prefetchQueries`,
 * `<HydrationBoundary>`) is this query's from the start: drawn there, kept in the browser instead
 * of fetched again.
 *
 * `enabled: false` is a query that cannot run yet. Never return a pending promise from the use
 * case to hold it back: the screen would wait on a request nobody sent.
 */
export function useServiceQuery<Input, Answer>(
  method: Call<Input, Answer, true>,
  ...given: [...GivenTo<Input>, options?: ServiceQueryOptions]
): ServiceQuery<Answer>;
export function useServiceQuery<QueryType extends Query<unknown>>(
  boundedContext: QueryBoundedContext,
  query: QueryType,
  options?: ServiceQueryOptions,
): ServiceQuery<ResponseOf<QueryType>>;
export function useServiceQuery(
  asked: unknown,
  given?: unknown,
  options: ServiceQueryOptions = {},
): ServiceQuery<unknown> {
  const { queries } = useGlobalContext();
  const query = queryOf(asked as QueryBoundedContext, given as Query<unknown>);
  const { key } = query;
  const enabled = options.enabled ?? true;
  // The query as the latest render wrote it.
  const latest = useLatest(query);

  // Prefetched on the server: this query's Response from the start, rendered there, kept here.
  const hydrated = useHydratedState();
  const prefetched = Object.hasOwn(hydrated, key) ? hydrated[key] : undefined;
  if (prefetched !== undefined) queries.hydrate(key, prefetched);
  useEffect(() => {
    if (prefetched !== undefined) queries.setResponse(key, prefetched);
  }, [queries, key, prefetched]);

  const subscribe = useCallback(
    (listener: () => void) => queries.subscribe(key, listener),
    [queries, key],
  );
  const getState = () => queries.getState(key);
  const state = useSyncExternalStore(subscribe, getState, getState);

  // Each change of where it stands fetches if it must: no Response yet, or a stale one.
  useEffect(() => {
    if (!enabled) return;
    queries.fetch(key, () => latest.current.run());
  }, [queries, key, enabled, state, latest]);

  // A write anyone sends — a save, another use case, a panel beside — to what it follows: the
  // cache keeps it with the Response, so a write while this screen is gone still marks it stale.
  const followed = (options.follows?.map((one) => one.model) ?? query.models).join("\n");
  useEffect(() => {
    if (followed !== "") queries.follow(key, followed.split("\n"));
  }, [queries, followed, key]);

  // Whoever reads this part of the screen again by itself reads this too (`useAutoReload`).
  const readings = useReadings();
  useEffect(() => {
    if (followed === "" || readings === null) return;
    const leave = followed.split("\n").map((model) => readings.add(model));
    return () => leave.forEach((left) => left());
  }, [readings, followed]);

  const refetch = useCallback(() => queries.invalidate(key), [queries, key]);
  if (state === undefined || state.status === "loading")
    return { status: "loading", response: undefined, error: null, refetch };
  return {
    status: state.status,
    response: state.response,
    error: state.error,
    refetch,
  };
}
