import {
  type RemoteOperation,
  writes,
} from "@sincpro/client-framework/client/domain/operation";
import type { Span } from "@sincpro/client-framework/observability/domain/tracing";

/**
 * One run of a use case: its span, what it runs with, and who ran it.
 *
 * Context: sincpro_framework keeps the running use case in a context variable; a browser has
 * nothing like it that survives an `await` (AsyncContext is a proposal, Zone.js patches the
 * world), and a global stack mixes the parents of two use cases running at once — which a
 * screen with several windows does all the time. So an execution is a value, handed to what
 * the use case calls: the Features its `featureBus` runs, and its dependencies (`BIND`).
 */
export type Execution = {
  /** UUID v7, as 32 hex: this run. */
  readonly id: string;
  /** `<bounded context>.<Service>` — the use case's identity, as the backend names its own. */
  readonly useCase: string;
  /** The bounded context the use case belongs to. */
  readonly boundedContext: string;
  /** The run that executed this one: an ApplicationService, for its Features. */
  readonly parent: Execution | undefined;
  /**
   * The chain it belongs to: the id of what started it all — the root run, or the first event
   * of a flow it continues. Every run and event of one flow share it.
   */
  readonly correlationId: string;
  /** What directly caused it: its parent run, or the event it executes; none for a root. */
  readonly causationId: string | undefined;
  /**
   * What cancels it: the signal it was executed with, inherited by its Features — and by every
   * request its bound transport sends.
   */
  readonly signal: AbortSignal | undefined;
  /**
   * The operation of a server it executes, when its service is registered for a generated
   * Command (`operations.CommandSendIssue`): what the contract says of it — its role, whether it
   * writes nothing (`query`), its entities, how each wire reaches it. None for a Command or an
   * event of the application's own.
   */
  readonly operation: RemoteOperation | undefined;
  /**
   * It writes nothing, and neither does anything it begins: its operation is a query, a preview or
   * a dry run, its Command a `Query`, or the run above it only reads. A write asked of a server
   * inside it is refused. It follows what an interceptor passes on.
   */
  readonly onlyReads: boolean;
  /**
   * What makes its write harmless to repeat, sent as the `Idempotency-Key`: the key it was
   * executed with — a gesture's, the same while a person retries it —, the id of the delivered
   * message it executes (each consumer of an event adds which one it is), or its own id. A run
   * that another one began has that one's, followed by its operation and what it was asked: a use
   * case of several writes is repeated whole, and each step asks with the key it had.
   */
  readonly idempotencyKey: string;
  /**
   * What its requests carry besides its trace and its context, when it was executed with some;
   * inherited by its Features, never by another bounded context it calls.
   */
  readonly headers: Readonly<Record<string, string>> | undefined;
  readonly span: Span;
  /** What it runs with, read once where the gesture started and inherited by every child. */
  readonly context: Readonly<Record<string, unknown>>;
};

/**
 * Why `operation` is refused inside `execution`, when that run only reads and the operation, asked
 * with `input`, writes; `undefined` when it goes on.
 *
 * Context: what only reads is repeated by whoever asks it — a screen, a cache, a retry — without
 * asking a person again, and a dry run says what would happen: a write inside either is a charge
 * nobody made. It is refused where the write is asked, by the use case's name and the
 * operation's, whatever is between the two.
 */
export function writeInside(
  execution: Pick<Execution, "onlyReads" | "useCase">,
  operation: RemoteOperation,
  input: unknown,
): TypeError | undefined {
  if (!execution.onlyReads || !writes(operation, input)) return undefined;
  return new TypeError(
    `${execution.useCase} only reads, and it asked ${operation.identity}, which writes: what only reads is repeated without asking anyone. Execute the write on a gesture, as a Command of its own`,
  );
}

/**
 * A dependency that has something to say about the execution it is used in: given that
 * execution, it answers itself bound to it. The transport, every generated client and the
 * predefined loggers are; any other dependency of a bounded context is handed as it is.
 */
export const BIND: unique symbol = Symbol.for("sincpro.client-framework.bind");

export type Bindable<T> = { [BIND]: (execution: Execution) => T };

export function isBindable<T>(value: T): value is T & Bindable<T> {
  return (
    value !== null &&
    (typeof value === "object" || typeof value === "function") &&
    typeof (value as Partial<Bindable<T>>)[BIND] === "function"
  );
}
