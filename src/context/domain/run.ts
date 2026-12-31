/**
 * A run as whoever tells of it needs it: which use case, of which bounded context, in which chain and
 * with which values. An `Execution` is one, and adds what executing it takes.
 *
 * Context: a log line and a header say these and nothing else, so what writes them knows no use case:
 * the context and observability stand below the application layer, never beside it.
 */
export type Run = {
  /** UUID v7, as 32 hex: this run. */
  readonly id: string;
  /** `<bounded context>.<Service>` — the use case's identity, as the backend names its own. */
  readonly useCase: string;
  /** The bounded context the use case belongs to. */
  readonly boundedContext: string;
  /** The chain it belongs to: the id of what started it all. */
  readonly correlationId: string;
  /** What it runs with, read once where the gesture started and inherited by every child. */
  readonly context: Readonly<Record<string, unknown>>;
};

/**
 * A dependency that has something to say about the execution it is used in: given that
 * execution, it answers itself bound to it. The transport, every generated client and the
 * predefined loggers are; any other dependency of a bounded context is handed as it is.
 */
export const BIND: unique symbol = Symbol.for("sincpro.client-framework.bind");
