import type {
  Draft,
  Entity,
  OperationTransport,
  ResourceRef,
} from "@sincpro/client-framework/domains/entities/entrypoints";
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
import {
  readRecord,
  screensOperations,
} from "@sincpro/client-framework/domains/server/entrypoints";
import type { Query } from "@sincpro/client-framework/domains/use_cases/entrypoints";
import type { AnyRecord, Meta } from "@sincpro/criteria";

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
 * process's log (client-framework's `logger`, WARN: it always speaks) naming what was asked. A use
 * case run through its bounded context already traced and reported its failure, so nothing is
 * reported twice here; and, as there, a refusal (a 404, a permission) says its type and kind,
 * never its message. A query that returns nothing is left out, without a line.
 *
 * Plain logic, without React or the DOM (`core/`): a route's loader, a Server Component and a
 * script import it from `@sincpro/web-framework/core` without loading any screen.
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
function notRead(what: string, error: unknown): void {
  const failure = describeFailure(error, outcomeOf(error));
  logger.warn("read on the server failed: the page is drawn without it", {
    what,
    "error.type": failure.type,
    "error.kind": failure.kind,
    // eslint-disable-next-line sincpro/undefined-is-absent -- a log writes every key it is given
    ...(failure.message === undefined ? {} : { "error.message": failure.message }),
  });
}

/**
 * One record of an entity and its model, as the server that renders a page read it: what
 * `useRecord(entity, opened, { initial })` starts from — `readRecordOnServer`'s answer.
 *
 * Context: plain JSON, as everything that crosses from the server to the browser. It says what
 * it was read FOR — the entity's key and the record's id — because a screen must never show it
 * under another: `useRecord` takes it only when it opens that same record.
 */
export type RecordRead<T> = {
  /** The entity's key (`entity.key`) it was read for. */
  entity: string;
  /** The record's key it was read for — `""` for a record that does not exist yet. */
  id: string;
  /** The record as the server answered it — `null` for a new one: the screen starts it from
   *  its model's defaults (and what its reference carries), as in the browser. */
  record: T | null;
  /** Its model's definition, when the server published one. */
  meta: Meta | null;
  /** What the caller kept of an edit between requests (sincpro_framework's `Drafts`). */
  draft: Draft | null;
};

/**
 * One record and its model, read on the server that renders the page — the same question
 * `useRecord` asks in the browser, through the same operations the `GlobalContext` is given —,
 * so its screen arrives FILLED in the HTML, not as a skeleton, and the browser does not ask
 * again on mount.
 *
 *     // a route's loader or a Server Component — plain logic, no screen loaded
 *     const invoice = await readRecordOnServer(operations, invoices, params.id, { meta });
 *     return <InvoicePage id={params.id} initial={invoice} />;
 *
 *     // the page, rendered there and hydrated in the browser
 *     const invoice = useRecord(invoices, id, { initial });
 *
 * `opened` is what the screen opens: a record's id, `""` for a new one — nothing is read: it
 * starts from its model's definition (`meta`, the contract's) — or the reference the screen
 * receives.
 *
 * Context: it asks through the screens' use case (`screensOperations`), as `useRecord` and
 * `readListing` do — traced like the browser's reads, with the process's context — and answers
 * plain JSON (`RecordRead`): a Client Component is handed data, never instances. A read that
 * fails never refuses the page, as `prefetchQueries`: it answers `undefined` and one WARN line on
 * the process's log — `what` (the entity's key when not given), the failure's type and kind, and
 * never a refusal's message (a 404, a permission) —, the page is drawn without it and the
 * browser reads the record on mount, as a single-page application does. A read the caller
 * aborted (`signal`: nobody waits for the page any more) answers `undefined` without a line.
 *
 * Plain logic, without React or the DOM (`core/`): a route's loader, a Server Component and a
 * script import it from `@sincpro/web-framework/core` without loading any screen.
 */
export async function readRecordOnServer<T extends AnyRecord>(
  transport: OperationTransport,
  entity: Entity<T>,
  opened: string | ResourceRef,
  options: { what?: string; signal?: AbortSignal; meta?: Meta | null } = {},
): Promise<RecordRead<T> | undefined> {
  const id = typeof opened === "string" ? opened : (opened.id ?? "");
  const meta = options.meta ?? null;
  // Nothing to read but the model: the screen starts a new record from its definition.
  if (id === "") return plain<T>({ entity: entity.key, id, record: null, meta, draft: null });
  try {
    const answer = await readRecord<T>(screensOperations(transport), entity, id, {
      meta,
      signal: options.signal,
    });
    return plain({
      entity: entity.key,
      id,
      record: answer.record,
      meta: answer.meta,
      draft: answer.draft,
    });
  } catch (error) {
    if (options.signal?.aborted !== true) notRead(options.what ?? entity.key, error);
    return undefined;
  }
}

/** Written and read back as JSON: what a server hands a page crosses that way. */
function plain<T>(read: RecordRead<T>): RecordRead<T> {
  return JSON.parse(JSON.stringify(read)) as RecordRead<T>;
}
