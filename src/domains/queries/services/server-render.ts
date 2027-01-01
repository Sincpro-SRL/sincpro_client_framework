import {
  describeFailure,
  logger,
  outcomeOf,
} from "@sincpro/client-framework/domains/observability/entrypoints";
import {
  type DehydratedState,
  type QueryBoundedContext,
  queryOf,
  type ScreenQuery,
} from "@sincpro/client-framework/domains/queries/services/queries";
import type { Query } from "@sincpro/client-framework/domains/use_cases/entrypoints";

/**
 * Prefetches, on the server that renders a page, the queries its screens will run — the very
 * ones they run with `useServiceQuery` —, so the page arrives with its data in the HTML (what
 * a search engine, a crawler and a shared link read) and the browser does not fetch them again.
 *
 *     // the server: a route, a Server Component
 *     const state = await prefetchQueries([
 *       queryOf(coursesClient.course.read, { id }),
 *       [shopBoundedContext, new QueryShowcase()],
 *     ]);
 *     return <HydrationBoundary state={state}><Showcase /></HydrationBoundary>;
 *
 *     // the screen, rendered there and hydrated in the browser: the same query, no props
 *     const showcase = useServiceQuery(shopBoundedContext, new QueryShowcase());
 *
 * Context: what crosses from the server to the browser is plain JSON — a Client Component is
 * handed data, never instances, and a `Date` arrives as its text —, so each Response is written
 * and read back as JSON here, keyed by its query (`queryOf`): a screen finds it by asking the
 * same with the same values.
 *
 * A query that fails never refuses the page: it is left out, the page is drawn without it, and the
 * browser fetches it on mount, as a single-page application does. The failure is one line on the
 * process's log (`logger`, WARN: it always speaks) naming what was asked. A use
 * case run through its bounded context already traced and reported its failure, so nothing is
 * reported twice here; and, as there, a refusal (a 404, a permission) says its type and kind,
 * never its message. A query that returns nothing is left out, without a line.
 *
 * Plain logic, with no React: a route's loader, a Server Component and a script import it from
 * `@sincpro/client-framework/records` without loading any screen.
 */
export async function prefetchQueries(
  queries: readonly (ScreenQuery | readonly [QueryBoundedContext, Query<unknown>])[],
): Promise<DehydratedState> {
  const fetched = await Promise.all(
    queries.map(async (one) => {
      const { key, run } = "run" in one ? one : queryOf(...one);
      try {
        const response = await run();
        if (response === undefined) return undefined;
        return [key, JSON.parse(JSON.stringify(response)) as unknown] as const;
      } catch (error) {
        notRead(key.split("|")[1] ?? "a query", error);
        return undefined;
      }
    }),
  );
  return Object.fromEntries(fetched.filter((one) => one !== undefined));
}

/** The one line a read on the server that failed leaves on the process's log (WARN: it always
 *  speaks): what was not read, and the failure's type and kind — a refusal never its message. */
export function notRead(what: string, error: unknown): void {
  const failure = describeFailure(error, outcomeOf(error));
  logger.warn("read on the server failed: the page is drawn without it", {
    what,
    "error.type": failure.type,
    "error.kind": failure.kind,
    // eslint-disable-next-line sincpro/undefined-is-absent -- a log writes every key it is given
    ...(failure.message === undefined ? {} : { "error.message": failure.message }),
  });
}
