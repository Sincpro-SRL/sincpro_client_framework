import type { RemoteOperation } from "@sincpro/client-framework/domains/contracts/entrypoints";
import { writes } from "@sincpro/client-framework/domains/contracts/entrypoints/internal";

/**
 * A write that may have changed what was read: the operation that ran, the entities it concerns
 * and the records it named.
 *
 * Context: a client keeps what it read — a cache, a list on screen, a record, a name in a cell —
 * and every one of them goes stale the moment a write lands, whoever wrote: a screen's save, a use
 * case's Command, a second panel. A change is the fact every reader can hear (`ChangeFeed`). It
 * is said in the contract's words, never a route's: the same over REST, JSON-RPC or gRPC, so a
 * reader keyed by entity forgets exactly what the write touched — the records it named (`keys`),
 * or every reading of the entity when it named none (a Command that creates). What that touches
 * is each reader's to decide, as a cache and a screen decide differently.
 *
 *     { operation: "shop.CommandPayOrder", entities: ["Order"], keys: { Order: ["O-7"] } }
 */
export type Change = {
  /** The operation's identity: `<bounded context>.<Command>`. */
  readonly operation: string;
  /** The entities it concerns, as the contract names them. */
  readonly entities: readonly string[];
  /** The keys of the records it named, by entity (`targets`); an entity it names none of is
   *  absent. */
  readonly keys: Readonly<Record<string, readonly string[]>>;
};

/**
 * Who hears what was written: one feed the writers announce to and the readers follow, so neither
 * knows the other.
 *
 *     const stop = processChanges.follow((change) => cache.forget(change.entities));
 *     processChanges.announce({ operation: "shop.CommandPayOrder", entities: ["Order"], keys: {} });
 *     stop();
 *
 * Context: a listener that fails is ignored — hearing a write never changes its answer, as
 * tracing and listening never do.
 */
export type ChangeFeed = {
  /** Tells everyone who follows now: this was written. */
  announce(change: Change): void;
  /** `listener` hears every change announced from now on; answers the way to stop. */
  follow(listener: (change: Change) => void): () => void;
};

/** The keys a field of the input holds: one, a list of them, or none. */
function keysIn(value: unknown): string[] {
  const all = Array.isArray(value) ? value : [value];
  return all.filter((one) => one !== undefined && one !== null && one !== "").map(String);
}

/**
 * The change running `operation` with `input` makes, or `undefined` when it writes nothing: a
 * Query, a preview (`role: "preview"`) and a dry run (`dry_run: true`, sincpro_framework's
 * `DryRunnable`) only read, or say what a write WOULD do.
 *
 *     changeOf(payOrder, { order_id: "O-7" })                  ->  { operation, entities: ["Order"], keys: { Order: ["O-7"] } }
 *     changeOf(payOrder, { order_id: "O-7", dry_run: true })   ->  undefined
 */
export function changeOf(operation: RemoteOperation, input: unknown): Change | undefined {
  if (!writes(operation, input)) return undefined;
  const fields = (input ?? {}) as Readonly<Record<string, unknown>>;
  const keys = Object.fromEntries(
    Object.entries(operation.targets)
      .map(([entity, field]) => [entity, keysIn(fields[field])] as const)
      .filter(([, named]) => named.length > 0),
  );
  return { operation: operation.identity, entities: operation.entities, keys };
}
