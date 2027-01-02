import type {
  OperationOptions,
  OperationTransport,
  RemoteOperation,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import {
  bindableOperations,
  type Change,
  changeOf,
  markedAs,
} from "@sincpro/client-framework/domains/server/entrypoints";
import { touchesOperation } from "@sincpro/client-framework/domains/server/entrypoints/internal";

/** What `cachedOperations` answers: the operations it wraps, and how to make them forget. */
export type CachedOperations = OperationTransport & {
  /** Forget every answer of an operation of these entities; every answer, with none. */
  invalidate: (entities?: readonly string[]) => void;
  /** A write made elsewhere: forget what it touched, as a write through here does. */
  changed: (change: Change) => void;
};

/** For how long answers are served from memory, and how many are held. */
export type CacheOptions = {
  /** How long an answer is served from memory, in milliseconds: 30 seconds. */
  ttl?: number;
  /** How many answers are kept at most, the last ones read: 500. */
  capacity?: number;
  /** The clock — for tests. */
  now?: () => number;
};

type Entry = { at: number; answer: unknown; operation: RemoteOperation };

/** One request every reader of the same question waits for. */
type Flight = {
  answer: Promise<unknown>;
  aborter: AbortController;
  /** Readers still waiting; at none, the request is cancelled. */
  waiting: number;
  /** A write landed while it flew: its answer is handed over, never kept. */
  stale: boolean;
  operation: RemoteOperation;
};

/**
 * Operations that remember what they read, for a while, and forget it when something writes.
 *
 * Context: in a workspace the same questions come back all the time — the list you go back to
 * through the breadcrumb, the record reopened from ⌘K, the select that points at the same
 * customers, two panels on the same entity. Each one was a request. This answers a repeated
 * Query from memory while it is fresh (`ttl`), and drops every answer of an entity the moment
 * a write touches it: a save, a Command, a draft. Stale data after a write is worse than a
 * request, so a write always wins.
 *
 * What it keys on is the question as it travels — the operation and its input — so two
 * different filters, orders or pages never share an answer. A read that fails is not kept; an
 * answer of bytes (`streamed`, an export) and a Query of no entity (the caller's own, which no
 * write would forget) are never kept: they pass through.
 *
 * A question asked again while its answer is on its way joins it: two panels opening one record,
 * a picker beside a column, are one request. Each reader may give up on its own (its `signal`);
 * the request is cancelled only when every one of them did. A write while it flies makes its
 * answer old: it is handed to who waited, never kept, and the next reader asks again.
 *
 * What is over is dropped as new answers come, and no more than `capacity` are ever held: a window
 * open all day asks thousands of questions, and each answer is a page of records.
 *
 * Who wrote does not matter. A write through here forgets at once; one made elsewhere — a use
 * case's generated client, another adapter — is told with `changed`, which is what the process's
 * change feed carries (`processChanges`, @sincpro/client-framework). A write touches every
 * reading of an entity it names (`touchesOperation`).
 *
 * A run binds it like any operation adapter of the framework (`bindableOperations`), and it keeps
 * the screens' mark of what it wraps (`markedAs`).
 *
 *     const operations = cachedOperations(restOperations(restTransport({ base: "/v1" })), { ttl: 30_000 });
 *     processChanges.follow((change) => operations.changed(change));
 *     operations.invalidate(["Factura"]);   // forget an entity by hand
 */
export function cachedOperations(
  transport: OperationTransport,
  { ttl = 30_000, capacity = 500, now = Date.now }: CacheOptions = {},
): CachedOperations {
  /** In the order they were read: the first is the oldest. */
  const entries = new Map<string, Entry>();
  const flights = new Map<string, Flight>();

  /** The answer to `key`: kept while fresh; else the request already flying for it; else a new one. */
  function remembered<Answer>(
    key: string,
    operation: RemoteOperation,
    read: (signal: AbortSignal) => Promise<Answer>,
    signal?: AbortSignal,
  ): Promise<Answer> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    const kept = entries.get(key);
    if (kept !== undefined && now() - kept.at < ttl)
      return Promise.resolve(kept.answer as Answer);
    return awaited(
      key,
      flights.get(key) ?? fly(key, operation, read),
      signal,
    ) as Promise<Answer>;
  }

  /** Keeps an answer, and drops with it what is over and the oldest ones beyond the ceiling. */
  function keep(key: string, answer: unknown, operation: RemoteOperation) {
    entries.delete(key);
    entries.set(key, { at: now(), answer, operation });
    for (const [oldest, { at }] of entries) {
      if (entries.size <= capacity && now() - at < ttl) return;
      entries.delete(oldest);
    }
  }

  function fly(
    key: string,
    operation: RemoteOperation,
    read: (signal: AbortSignal) => Promise<unknown>,
  ): Flight {
    const aborter = new AbortController();
    const flight: Flight = {
      answer: Promise.resolve(),
      aborter,
      waiting: 0,
      stale: false,
      operation,
    };
    flight.answer = read(aborter.signal)
      .then((answer) => {
        if (!flight.stale) keep(key, answer, operation);
        return answer;
      })
      .finally(() => {
        if (flights.get(key) === flight) flights.delete(key);
      });
    // Every reader may have given up: the cancelled request then has nobody to tell.
    flight.answer.catch(() => undefined);
    flights.set(key, flight);
    return flight;
  }

  /** `flight`'s answer for one reader, who may give up alone; the last one to go cancels it. */
  function awaited(key: string, flight: Flight, signal?: AbortSignal): Promise<unknown> {
    flight.waiting += 1;
    if (signal === undefined) return flight.answer;
    return new Promise((resolve, reject) => {
      const leave = () => {
        flight.waiting -= 1;
        if (flight.waiting === 0) {
          if (flights.get(key) === flight) flights.delete(key);
          flight.aborter.abort(signal.reason);
        }
        reject(signal.reason);
      };
      signal.addEventListener("abort", leave, { once: true });
      flight.answer.then(
        (answer) => {
          signal.removeEventListener("abort", leave);
          resolve(answer);
        },
        (error: unknown) => {
          signal.removeEventListener("abort", leave);
          reject(error);
        },
      );
    });
  }

  /** Forget every answer `touched` says, and leave behind the ones still flying for it — one
   *  walk over each, whatever their number. */
  const forget = (touched: (operation: RemoteOperation) => boolean) => {
    for (const [key, entry] of entries) if (touched(entry.operation)) entries.delete(key);
    for (const [key, flight] of flights) {
      if (!touched(flight.operation)) continue;
      flight.stale = true;
      flights.delete(key);
    }
  };

  const changed = (change: Change) =>
    forget((operation) => touchesOperation(change, operation));

  const invalidate = (entities?: readonly string[]) => {
    if (entities !== undefined)
      return forget((operation) => operation.entities.some((one) => entities.includes(one)));
    entries.clear();
    for (const flight of flights.values()) flight.stale = true;
    flights.clear();
  };

  const cached: CachedOperations = {
    // A call's own headers (a use case's trace) never change the answer: they travel, and the
    // answer is kept by the question alone.
    async call<T>(operation: RemoteOperation, input: unknown, call: OperationOptions = {}) {
      // Only what a write can make old is kept: a Query of an entity. One of none — who the
      // caller is, the context's own — passes through, as an answer of bytes does.
      if (operation.query && !operation.streamed && operation.entities.length > 0) {
        const { signal, ...rest } = call;
        return remembered<T>(
          `${operation.identity} ${JSON.stringify(input ?? {})}`,
          operation,
          (flying) => transport.call<T>(operation, input, { ...rest, signal: flying }),
          signal,
        );
      }
      try {
        return await transport.call<T>(operation, input, call);
      } finally {
        // Even a refused write may have changed something (a 409 says someone else did); a
        // Query, a preview or a dry run changes nothing (`changeOf`).
        const change = changeOf(operation, input);
        if (change !== undefined) changed(change);
      }
    },
    invalidate,
    changed,
  };
  return bindableOperations(markedAs(cached, transport));
}
