import { touches } from "@sincpro/client-framework/domains/queries/domain/changes";
import { markRepeatable } from "@sincpro/client-framework/domains/queries/domain/repeatable";
import type { Call, Change } from "@sincpro/client-framework/domains/server/entrypoints";
import {
  type BoundedContext,
  type Command,
  isQuery,
  type Query,
} from "@sincpro/client-framework/domains/use_cases/entrypoints";

/** What a screen queries: a bounded context, which executes a Command and returns its Response. */
export type QueryBoundedContext = Pick<BoundedContext, "name" | "execute">;

/** The Response a Command returns: `QueryShowcase extends Query<ResponseShowcase>` →
 *  `ResponseShowcase`. */
export type ResponseOf<CommandType> =
  CommandType extends Command<infer Answer> ? Answer : never;

/** Responses prefetched on the server that renders a page, by query key — plain JSON, what
 *  crosses to the browser (`prefetchQueries`, `<HydrationBoundary>`). */
export type DehydratedState = Readonly<Record<string, unknown>>;

/** What a method of a client is given: its input — left out when nothing of it is required. */
export type GivenTo<Input> = undefined extends Input ? [input?: Input] : [input: Input];

/** A query as a screen runs it, whichever way it was written. */
export type ScreenQuery<Answer = unknown> = {
  /** What its Response is kept under: who answers, what is asked, and with which values. */
  readonly key: string;
  readonly run: () => Promise<Answer>;
  /** The models whose writes make its Response old: the entities of its operation, as its
   *  contract says them; none for a Command of the application's own. */
  readonly models: readonly string[];
};

/**
 * The query a screen runs, as a value: an operation asked through a method of its client, or a
 * `Query` of the application's own executed by its bounded context.
 *
 *     queryOf(paymentsClient.due.read, { due_id })               // an operation
 *     queryOf(paymentsBoundedContext, new QueryPanel(month))     // the application's own
 *
 * It is asked by itself — when the screen opens, and again after any write to what it reads —, so
 * it only reads: one that writes does not compile, and is refused where nobody checks the types.
 *
 * Context: its key is who answers — the bounded context —, the identity of what is asked and its
 * values. Two screens that ask the same with the same values run the same query, so they share
 * its Response; other values are another query, never shown its Response. The identity is the
 * operation's, or the one its bounded context gave the Command when it registered it
 * (`commandName`, `<context>.<Command>`): the same on the server and in the browser, so a
 * prefetched Response is found by it. The values are written as JSON, in the order they were
 * given: a query carries ids, a page, a text, never a file.
 */
export function queryOf<Input, Answer>(
  method: Call<Input, Answer, true>,
  ...given: GivenTo<Input>
): ScreenQuery<Answer>;
export function queryOf<QueryType extends Query<unknown>>(
  boundedContext: QueryBoundedContext,
  query: QueryType,
): ScreenQuery<ResponseOf<QueryType>>;
export function queryOf(asked: unknown, given?: unknown): ScreenQuery {
  if (isMethod(asked)) {
    const { operation, answeredBy = "" } = asked;
    if (operation === undefined) {
      throw new TypeError(
        "A screen asks a method of a client (clientOf(…)), or a bounded context and its Query: this function says no operation",
      );
    }
    if (!operation.query)
      throw writesByItself(operation.identity, "its server says so (ReadOnly)");
    return {
      key: `${answeredBy}|${operation.identity}|${JSON.stringify(given ?? {})}`,
      run: () => asked(given),
      models: operation.entities,
    };
  }
  const boundedContext = asked as QueryBoundedContext;
  const command = given as Command<unknown>;
  const type = command.constructor as { commandName?: unknown; name: string };
  const identity = typeof type.commandName === "string" ? type.commandName : type.name;
  if (!isQuery(command))
    throw writesByItself(identity, `it says so (class ${type.name} extends Query)`);
  return {
    key: `${boundedContext.name}|${identity}|${JSON.stringify(command)}`,
    run: () => boundedContext.execute(command),
    models: [],
  };
}

/** Why what does not say that it only reads is no query: asked by itself, its own write would
 *  ask it again. */
const writesByItself = (identity: string, otherwise: string): TypeError =>
  new TypeError(
    `${identity} may write, and a query is asked by itself, as often as the screen needs: run it on a gesture (useServiceCommand). If it only reads, ${otherwise}`,
  );

/** Whether what a screen asks is a method of a client, not a bounded context. */
export function isMethod(asked: unknown): asked is Call<unknown, unknown> {
  return typeof asked === "function";
}

/** What a query's Response is kept under (`queryOf`). */
export function queryKeyOf<Input, Answer>(
  method: Call<Input, Answer, true>,
  ...given: GivenTo<Input>
): string;
export function queryKeyOf(
  boundedContext: QueryBoundedContext,
  query: Query<unknown>,
): string;
export function queryKeyOf(asked: unknown, given?: unknown): string {
  return queryOf(asked as QueryBoundedContext, given as Query<unknown>).key;
}

/** Where a query stands — `loading` until its first Response or failure. */
export type QueryState = {
  status: "loading" | "ready" | "failed";
  response: unknown;
  error: unknown;
  /** Invalidated (a write touched it, another company, `refetch`): it is fetched again. */
  stale: boolean;
};

type Entry = {
  state: QueryState;
  fetching: boolean;
  /** Invalidated while it was fetched: what arrives may predate the write. */
  invalidated: boolean;
  /** Moves on `clear()`: a Response fetched before it belongs to another session, dropped. */
  generation: number;
  listeners: Set<() => void>;
  /** The entities whose writes make its Response old (`follows`) — kept with the Response, so a
   *  write while no screen shows it still marks it stale. */
  follows: Set<string>;
};

const LOADING: QueryState = {
  status: "loading",
  response: undefined,
  error: null,
  stale: false,
};

/** How many Responses nobody shows are kept: going back to one of the last screens draws it at
 *  once, and a browser open for days does not hold every page it ever showed. */
const UNSHOWN_KEPT = 100;

/**
 * The cache of a provider's queries: one request for every screen that runs the same query at
 * once (deduplicated), its Response shared until it is invalidated.
 *
 * Context: an invalidated query keeps its Response on screen while it is fetched again — a
 * write, another company, `refetch()` invalidate it and the screens that show it fetch once
 * more —; a failure leaves no Response. A Response nobody shows stays cached, so coming back to
 * a screen draws it at once and fetches it again only when it is stale; of those, the last
 * `UNSHOWN_KEPT` left. What a query follows is
 * the cache's, not the screen's: a write to it while no screen shows it (the panel left for the
 * list where the order was approved) marks it stale all the same (`changed`).
 */
export class QueryCache {
  /** The ones nobody shows, in the order the last screen left them. */
  private readonly entries = new Map<string, Entry>();

  /** Where `key` stands, or nothing when no screen ran it yet. The same object until it changes,
   *  as `useSyncExternalStore` reads it. */
  getState(key: string): QueryState | undefined {
    return this.entries.get(key)?.state;
  }

  /** `key`'s Response prefetched on the server, when the cache has nothing of it yet. */
  hydrate(key: string, response: unknown): void {
    if (this.entries.has(key)) return;
    this.entries.set(key, {
      state: { status: "ready", response, error: null, stale: false },
      fetching: false,
      invalidated: false,
      generation: 0,
      listeners: new Set(),
      follows: new Set(),
    });
  }

  /** A newer Response of `key` (prefetched again): it replaces the cached one, unless one is
   *  being fetched. */
  setResponse(key: string, response: unknown): void {
    const entry = this.entries.get(key);
    if (entry === undefined) return this.hydrate(key, response);
    if (entry.fetching || entry.state.response === response) return;
    this.settle(entry, { status: "ready", response, error: null, stale: false });
  }

  subscribe(key: string, listener: () => void): () => void {
    const entry = this.entryOf(key);
    entry.listeners.add(listener);
    return () => {
      entry.listeners.delete(listener);
      if (entry.listeners.size === 0) this.leave(key, entry);
    };
  }

  /** Fetches `key` when it has no Response yet or it is stale — once, whoever else asks. */
  fetch(key: string, run: () => Promise<unknown>): void {
    const entry = this.entryOf(key);
    if (entry.fetching) return;
    if (entry.state.status !== "loading" && !entry.state.stale) return;
    entry.fetching = true;
    entry.invalidated = false;
    const generation = entry.generation;
    // Through the promise: a use case that throws before it returns is a failure like any other.
    Promise.resolve()
      .then(run)
      .then(
        (response) =>
          this.done(entry, generation, {
            status: "ready",
            response,
            error: null,
            stale: false,
          }),
        (error: unknown) => {
          // A query reads, whatever its Command is called: asking again is safe.
          markRepeatable(error);
          this.done(entry, generation, {
            status: "failed",
            response: undefined,
            error,
            stale: false,
          });
        },
      );
  }

  /** `key`'s Response may be old: the screens that show it fetch it again. */
  invalidate(key: string): void {
    const entry = this.entries.get(key);
    if (entry !== undefined) this.invalidateEntry(entry);
  }

  /** `key`'s Response is old whenever a write touches one of `models` — from now on, whether a
   *  screen shows it or not. */
  follow(key: string, models: readonly string[]): void {
    const entry = this.entryOf(key);
    for (const model of models) entry.follows.add(model);
  }

  /** A write: every Response that follows what it touched is old, shown or not. */
  changed(change: Change): void {
    for (const entry of this.entries.values())
      for (const model of entry.follows)
        if (touches(change, { model })) {
          this.invalidateEntry(entry);
          break;
        }
  }

  /** Every Response may be old — another company: each stays on screen until its new one. */
  invalidateAll(): void {
    for (const entry of this.entries.values()) this.invalidateEntry(entry);
  }

  /**
   * Forgets every Response — another person signed in, or nobody: what the last one read is never
   * shown to the next, not even while it is fetched again. The screens on view start `loading`
   * and fetch; a Response on its way is dropped.
   */
  clear(): void {
    for (const [key, entry] of this.entries) {
      entry.generation += 1;
      if (entry.listeners.size === 0 && !entry.fetching) this.entries.delete(key);
      else this.settle(entry, { ...LOADING });
    }
  }

  /** No screen shows `key` any more: it is the last one left, and the first ones left long ago are
   *  forgotten. */
  private leave(key: string, entry: Entry): void {
    this.entries.delete(key);
    this.entries.set(key, entry);
    const unshown = [...this.entries].filter(
      ([, one]) => one.listeners.size === 0 && !one.fetching,
    );
    for (const [first] of unshown.slice(0, -UNSHOWN_KEPT)) this.entries.delete(first);
  }

  private invalidateEntry(entry: Entry): void {
    if (entry.fetching) entry.invalidated = true;
    else if (!entry.state.stale) this.settle(entry, { ...entry.state, stale: true });
  }

  private done(entry: Entry, generation: number, state: QueryState): void {
    entry.fetching = false;
    // Cleared while it was fetched: another session's Response; the screens fetch again.
    if (generation !== entry.generation) return this.settle(entry, { ...LOADING });
    // Invalidated while it was fetched: what arrived may predate the write; fetched again.
    this.settle(entry, entry.invalidated ? { ...state, stale: true } : state);
  }

  private entryOf(key: string): Entry {
    let entry = this.entries.get(key);
    if (entry === undefined) {
      entry = {
        state: LOADING,
        fetching: false,
        invalidated: false,
        generation: 0,
        listeners: new Set(),
        follows: new Set(),
      };
      this.entries.set(key, entry);
    }
    return entry;
  }

  private settle(entry: Entry, state: QueryState): void {
    entry.state = state;
    for (const listener of [...entry.listeners]) listener();
  }
}

/**
 * A query's Response in a prefetched state — what a page reads of it beside its screens: its
 * title, its description.
 *
 *     const state = await prefetchQueries([queryOf(coursesClient.course.read, { id })]);
 *     const course = getQueryData(state, coursesClient.course.read, { id });
 */
export function getQueryData<Input, Answer>(
  state: DehydratedState,
  method: Call<Input, Answer, true>,
  ...given: GivenTo<Input>
): Answer | undefined;
export function getQueryData<QueryType extends Query<unknown>>(
  state: DehydratedState,
  boundedContext: QueryBoundedContext,
  query: QueryType,
): ResponseOf<QueryType> | undefined;
export function getQueryData(
  state: DehydratedState,
  asked: unknown,
  given?: unknown,
): unknown {
  const key = queryKeyOf(asked as QueryBoundedContext, given as Query<unknown>);
  return Object.hasOwn(state, key) ? state[key] : undefined;
}
